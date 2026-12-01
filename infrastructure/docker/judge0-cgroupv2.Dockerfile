# Hardened Judge0 CE v1.13.1 with official IOI Isolate v2.2.1 (cgroup v2 hosts ONLY;
# legacy cgroup-v1 hosts should use stock judge0/judge0:1.13.1) and explicit fail-fast
# startup preflight. Preserves JVM-compatible cgroup-v2 RSS limits on Docker Desktop & Linux.

FROM judge0/judge0:1.13.1

USER root

ARG ISOLATE_VERSION=2.2.1
ARG ISOLATE_SHA256=2fa57deb5269f80ba794653a2dab77cd08771a15d1e57796767026d7eac5bd43

RUN set -eux; \
    curl -fsSL "https://github.com/ioi/isolate/archive/refs/tags/v${ISOLATE_VERSION}.tar.gz" -o /tmp/isolate.tar.gz; \
    echo "${ISOLATE_SHA256}  /tmp/isolate.tar.gz" | sha256sum -c -; \
    mkdir -p /tmp/isolate-src; \
    tar -xzf /tmp/isolate.tar.gz -C /tmp/isolate-src --strip-components=1; \
    sed -i '1i #include <sys/syscall.h>\n#ifndef SYS_quotactl_fd\n#define SYS_quotactl_fd 443\n#endif' /tmp/isolate-src/rules.c; \
    make -C /tmp/isolate-src isolate isolate-check-environment; \
    install -m 4755 /tmp/isolate-src/isolate /usr/local/bin/isolate; \
    install -m 0755 /tmp/isolate-src/isolate-check-environment /usr/local/bin/isolate-check-environment; \
    printf '%s\n' \
        'box_root = /var/local/lib/isolate' \
        'lock_root = /run/isolate/locks' \
        'cg_root = auto:/run/isolate/cgroup' \
        'first_uid = 60000' \
        'first_gid = 60000' \
        'num_boxes = 2147483647' \
        > /usr/local/etc/isolate; \
    chmod 0644 /usr/local/etc/isolate; \
    sed -i 's/"--no-cg-timing"/""/g; s/"--cg-timing"/""/g' /api/app/jobs/isolate_job.rb; \
    sed -i 's/metadata\[:"cg-mem"\]/(metadata[:"cg-mem"] || metadata[:"max-rss"])/g' /api/app/jobs/isolate_job.rb; \
    rm -rf /tmp/isolate.tar.gz /tmp/isolate-src

COPY judge0-cgroup-entrypoint.sh /usr/local/bin/judge0-cgroup-entrypoint.sh
RUN sed -i 's/\r$//' /usr/local/bin/judge0-cgroup-entrypoint.sh && chmod 0755 /usr/local/bin/judge0-cgroup-entrypoint.sh

USER judge0

ENTRYPOINT ["/usr/local/bin/judge0-cgroup-entrypoint.sh"]
CMD ["/api/scripts/server"]
