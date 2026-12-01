#!/bin/bash
set -euo pipefail

# Cgroup-v2 / cgroup-v1 runtime delegation + explicit fail-fast Isolate preflight.
# Prevents Judge0 from advertising /about HTTP 200 on hosts where Isolate cgroup
# sandboxing cannot initialize (CR3-14, CR4-docker).

CG_ROOT="${ISOLATE_CGROUP_ROOT:-/sys/fs/cgroup}"
RUNTIME_ROOT="/run/isolate"

delegate_cgroup_v2() {
    local subtree_file="${CG_ROOT}/cgroup.subtree_control"
    local procs_file="${CG_ROOT}/cgroup.procs"
    local init_cgroup="${CG_ROOT}/init"

    if [[ ! -f "${CG_ROOT}/cgroup.controllers" || ! -f "${subtree_file}" || ! -f "${procs_file}" ]]; then
        return 0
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
    echo "[judge0-preflight] ERROR: Missing cgroup root directory ${CG_ROOT}" >&2
    exit 1
fi

if [[ -f "${CG_ROOT}/cgroup.controllers" ]]; then
    delegate_cgroup_v2
fi

sudo mkdir -p "${RUNTIME_ROOT}" "${RUNTIME_ROOT}/locks"
sudo chown root:root "${RUNTIME_ROOT}" "${RUNTIME_ROOT}/locks"
printf "%s\n" "${CG_ROOT}" | sudo tee "${RUNTIME_ROOT}/cgroup" >/dev/null

# Fail-fast sandbox verification before starting Judge0 server/workers.
if [[ "${ENABLE_PER_PROCESS_AND_THREAD_MEMORY_LIMIT:-false}" == "false" ]]; then
    if ! init_err="$(isolate --cg --box-id=99 --init 2>&1)"; then
        echo "[judge0-preflight] FATAL: 'isolate --cg --init' failed on this host: ${init_err}" >&2
        exit 1
    fi
    isolate --cg --box-id=99 --cleanup >/dev/null 2>&1 || true
fi

exec /api/docker-entrypoint.sh "$@"
