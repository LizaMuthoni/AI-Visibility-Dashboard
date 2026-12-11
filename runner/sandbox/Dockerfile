# The J-09 install sandbox: a throwaway machine where a coding agent installs
# and builds for real (runner/run-install.ts). Node and Python, as most of the
# study's questions are answered with one of the two; no secrets, no tools of
# ours. Runs as the host user (--user) with HOME in /tmp, behind the egress
# proxy in proxy.mjs.
FROM node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-pip python3-venv git ca-certificates curl \
 && rm -rf /var/lib/apt/lists/* \
 && ln -s /usr/bin/python3 /usr/local/bin/python
ENV HOME=/tmp/home \
    PIP_BREAK_SYSTEM_PACKAGES=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false \
    PATH=/tmp/home/.local/bin:$PATH
WORKDIR /work
CMD ["sleep", "infinity"]
