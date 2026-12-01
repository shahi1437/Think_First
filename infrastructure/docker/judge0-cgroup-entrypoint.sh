#!/bin/bash
set -euo pipefail

# Cgroup-v2 runtime delegation + explicit fail-fast Isolate v2.2.1 preflight.
# Isolate v2.2.1 requires a cgroup-v2 host (legacy cgroup-v1 hosts must use stock
# judge0/judge0:1.13.1). Prevents Judge0 from advertising /about HTTP 200 on hosts
# where cgroup-v2 execution sandboxing cannot initialize or execute (CR3-14, CR5-12/13).

CG_ROOT="${ISOLATE_CGROUP_ROOT:-/sys/fs/cgroup}"
RUNTIME_ROOT="/run/isolate"

delegate_cgroup_v2() {
    local subtree_file="${CG_ROOT}/cgroup.subtree_control"
    local procs_file="${CG_ROOT}/cgroup.procs"
    local init_cgroup="${CG_ROOT}/init"

    if [[ ! -f "${CG_ROOT}/cgroup.controllers" || ! -f "${subtree_file}" || ! -f "${procs_file}" ]]; then
        return 1
    fi

    if grep -qw "memory" "${subtree_file}" 2>/dev/null; then
        return 0
    fi

    sudo mkdir -p "${init_cgroup}"

    local attempts=0
    while [[ ${attempts} -lt 5 ]]; do
        while read -r pid; do
            [[ -z "${pid}" ]] && continue
            printf "%s" "${pid}" | sudo tee "${init_cgroup}/cgroup.procs" >/dev/null 2>&1 || true
        done < "${procs_file}"

        printf "%s" "$$" | sudo tee "${init_cgroup}/cgroup.procs" >/dev/null 2>&1 || true

        # Enable available controllers needed by Isolate (memory + cpu + pids, optional io)
        for spec in "+cpu +memory +io +pids" "+cpu +memory +pids" "+memory +pids" "+memory"; do
            if printf "%s\n" "${spec}" | sudo tee "${subtree_file}" >/dev/null 2>&1; then
                return 0
            fi
        done

        attempts=$((attempts + 1))
        sleep 0.1
    done

    echo "[judge0-preflight] ERROR: Failed to enable cgroup v2 memory controller at ${CG_ROOT}" >&2
    return 1
}

if [[ ! -d "${CG_ROOT}" ]]; then
    echo "[judge0-preflight] FATAL: Missing cgroup root directory ${CG_ROOT}" >&2
    exit 1
fi

if [[ ! -f "${CG_ROOT}/cgroup.controllers" ]]; then
    echo "[judge0-preflight] FATAL: Cgroup v2 not detected at ${CG_ROOT} (missing cgroup.controllers). This image bundles Isolate v2.2.1 (cgroup v2 only); legacy cgroup-v1 hosts must use stock judge0/judge0:1.13.1." >&2
    exit 1
fi

delegate_cgroup_v2

sudo mkdir -p "${RUNTIME_ROOT}" "${RUNTIME_ROOT}/locks"
sudo chown root:root "${RUNTIME_ROOT}" "${RUNTIME_ROOT}/locks"
printf "%s\n" "${CG_ROOT}" | sudo tee "${RUNTIME_ROOT}/cgroup" >/dev/null

# Fail-fast sandbox init + bounded cgroup execution probe before starting Judge0.
if [[ "${ENABLE_PER_PROCESS_AND_THREAD_MEMORY_LIMIT:-false}" == "false" ]]; then
    probe_meta="$(mktemp /tmp/isolate-preflight-meta.XXXXXX)"
    cleanup_preflight_box() {
        isolate --cg --box-id=99 --cleanup >/dev/null 2>&1 || true
        rm -f "${probe_meta}"
    }
    if ! init_err="$(isolate --cg --box-id=99 --init 2>&1)"; then
        cleanup_preflight_box
        echo "[judge0-preflight] FATAL: 'isolate --cg --init' failed on this host: ${init_err}" >&2
        exit 1
    fi
    if ! run_err="$(isolate --cg --box-id=99 --cg-mem=65536 --time=2 --wall-time=5 --meta="${probe_meta}" --run -- /bin/true 2>&1)"; then
        cleanup_preflight_box
        echo "[judge0-preflight] FATAL: 'isolate --cg --run' cgroup execution probe failed: ${run_err}" >&2
        exit 1
    fi
    if ! grep -qE '^(cg-mem|max-rss):' "${probe_meta}" 2>/dev/null; then
        cleanup_preflight_box
        echo "[judge0-preflight] FATAL: Isolate execution probe did not emit memory metadata (cg-mem/max-rss)." >&2
        exit 1
    fi
    cleanup_preflight_box
fi

exec /api/docker-entrypoint.sh "$@"
