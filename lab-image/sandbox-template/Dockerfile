# hcw-lz-sandbox: the Docker Sandboxes template for "Run an agent against
# your landing zone" on /education/labs (issue #676, Phase 3 of #658).
#
# Docker's Claude Code sandbox template plus the two tools a Landing Zone
# Builder download needs — terraform and the Azure CLI — at the versions
# lab-image/versions.env pins, and an AGENTS.md that tells the agent what the
# folder is and what never to run. Nothing else changes: the agent user, the
# workspace, the entrypoint and the network policy are the base image's.
#
# Verified against the Docker documentation on 2026-09-25:
#   https://docs.docker.com/ai/sandboxes/                          (sbx CLI; local free, cloud pay-as-you-go)
#   https://docs.docker.com/ai/sandboxes/agents/claude-code/       (base image docker/sandbox-templates:claude-code)
#   https://docs.docker.com/ai/sandboxes/customize/kits-v2/        (custom template: FROM the agent image, USER root for
#                                                                   apt, USER agent after; run with `sbx run claude
#                                                                   --template <image>`; include the registry domain)
#   https://docs.docker.com/ai/sandboxes/customize/author/base-images/  (agent uid 1000, /home/agent, WORKDIR)
#   https://docs.docker.com/ai/sandboxes/usage/                    (load a local image: docker image save, sbx template load)
#   https://docs.docker.com/reference/cli/sbx/create/              (`sbx create [flags] AGENT [PATH...]`, -t/--template)
#   https://docs.docker.com/ai/sandboxes/cloud/                    (cloud: subscription, no host mount, expires after 1 h)
#
# The base is pinned to the image index digest the registry's
# Docker-Content-Digest header and `docker buildx imagetools inspect
# docker/sandbox-templates:claude-code` both reported on 2026-09-25, and
# recorded as SANDBOX_BASE_IMAGE / SANDBOX_BASE_DIGEST in versions.env; the
# publish workflow fails if this FROM and those two lines disagree. The tag
# beside it is documentation; Docker resolves the digest. On that date the
# image was Ubuntu 26.04.1 LTS (resolute). The index
# carries linux/amd64 and linux/arm64, but this recipe is linux/amd64 only:
# versions.env carries the amd64 checksum for terraform and the Azure CLI
# apt source says `Architectures: amd64`, the same as lab-image/Dockerfile. The
# build command therefore passes --platform (a constant --platform on the
# FROM line is a BuildKit lint warning, FromPlatformFlagConstDisallowed).
#
# The build context is lab-image/, not this directory, so that versions.env
# is read from its one home rather than copied here:
#
#   docker build --platform linux/amd64 -f lab-image/sandbox-template/Dockerfile -t hcw-lz-sandbox:v1 lab-image
#
# See README.md beside this file for the load-and-run commands.

FROM docker/sandbox-templates:claude-code@sha256:30ec2b1bb76e3993aff912c553a5c249ad95b595249a32fde7158eafb71bda25

# Every RUN is bash with pipefail (hadolint DL4006, #1575), so a failing
# command on the left of a pipe fails the step.
SHELL ["/bin/bash", "-o", "pipefail", "-c"]

# System packages as root (base-images guidance). The base image, Ubuntu,
# already carries curl, unzip and ca-certificates; terraform is one verified
# binary, the Azure CLI is Microsoft's apt package.
#
# The Azure CLI comes from the base's own Ubuntu suite, resolute, which
# packages.microsoft.com publishes (on 2026-09-25 dists/resolute carried
# 2.90.0-1~resolute, the newest release that day) and Microsoft's install
# page lists as tested (Ubuntu 26.04). That is not
# the lab image's line: lab-image/Dockerfile is Debian 13 and installs the
# bookworm build (AZURE_CLI_SUITE), which on Ubuntu 26.04 would be a Debian
# package on the wrong distribution. So the suite here is the base image's
# VERSION_CODENAME from /etc/os-release, the version is AZURE_CLI_VERSION,
# the same release as the lab image, and the package is
# azure-cli=<version>-1~<codename> as Microsoft documents. Should a digest
# bump move the base to a suite Microsoft does not publish, apt-get fails
# the build on the missing version rather than installing another. The
# signing key is verified by SHA256 before apt trusts it, as in
# lab-image/Dockerfile.
#
# No Python is added. Nothing this recipe installs runs on the base's Python:
# terraform is a Go binary, the Azure CLI package runs on the interpreter it
# bundles under /opt/az, and the agent is Claude Code on Node. The python3
# and uv the base image ships (Ubuntu's 3.14.4 and uv 0.9.26 on 2026-09-25)
# are Docker's, used by nothing here, and a 3.14.7 beside them would change
# no command the recipe or AGENTS.md runs.
#
# The same RUN also replaces the Azure CLI's outdated Python packages inside
# its own Python under /opt/az (AZURE_CLI_PYTHON_OVERRIDES in versions.env
# lists them and says why), the way lab-image/Dockerfile's full target does
# (#1473). That file has a separate fetch stage to download the wheels; this
# one-stage recipe downloads them here instead, with the CLI's own pip in
# hash-checking mode (--require-hashes refuses a wheel whose SHA256 differs
# from the line, and --no-deps with it refuses to resolve anything the
# block does not list), so nothing but the CLI's Python is used. pip runs
# --isolated, so no PIP_* variable or pip.conf in the base image or the
# CLI package can point it at another index. Doing it in the RUN that
# installs the CLI means the old files are deleted before this layer is
# saved, so no image layer keeps a copy of them for a scanner to find (the
# COPY of versions.env above is its own layer, but holds versions and
# public checksums only). The order is the full target's: first a guard
# that stops the build if the CLI already ships a package at or above the
# version listed (a downgrade that `pip check` would accept), or no longer
# ships it at all, naming the line to remove; then the download, checked
# to have produced one wheel per line; then an offline install (`--no-index
# --find-links`) from those wheels only; then `pip check`, which fails the
# build if a new version breaks a range another package in the CLI
# declares. An empty or absent block downloads and installs nothing. The
# downloaded wheels are removed with the apt lists. One thing to know for
# a derived image: dpkg's file list for azure-cli still names the replaced
# files, so reinstalling the CLI with apt would put the old packages back;
# nothing after this RUN runs apt again, and the agent user cannot.
#
# Fourteen packages that come with the base are upgraded in the same RUN
# (#1650, #1749): Docker's template, at the digest pinned in versions.env,
# was built on 2026-10-21 and still carries older builds with HIGH and
# CRITICAL fixes published since. Six of the first eight are Ubuntu's, fixed in
# resolute-security: linux-libc-dev, apt, libapt-pkg7.0, libbrotli1 and
# OpenJDK 25 (openjdk-25-jdk-headless and openjdk-25-jre-headless, which the
# base's default-jdk-headless installs). Two are Docker's own, from the apt
# source for download.docker.com that the base already has: the
# docker-buildx-plugin and docker-compose-plugin programs were built with
# containerd 2.4.1, and Docker's 0.39.1 and 5.8.0 packages for Ubuntu 26.04
# are built with the fixed 2.4.2 (read from the two programs' Go build
# information on 2026-11-24). linux-libc-dev stays (libc6-dev and
# build-essential need it; the template is meant to compile).
# Six more were added on 2026-12-17 (#2196), after that day's scan of the
# published template still found HIGH fixes the base lacks: docker-ce-cli,
# also from Docker's source above, because /usr/bin/docker 5:29.9.2 is built
# with a Go that has CVE-2026-97044, -97047, -97048, -97049 and -97053, and
# Docker's 5:29.10.2 is built with the fixed one; and Ubuntu's C library,
# libc6, libc-bin, libc-dev-bin, libc6-dev and libc-gconv-modules-extra
# (CVE-2026-136270, fixed in 2.43-2ubuntu2.8; the base has 2.43-2ubuntu2.4).
# The five libc names come from one source package and must move together.
# Unlike the first eight, these six are checked after the upgrade: the build
# fails if docker-ce-cli is older than 5:29.10.2 or a libc package older than
# 2.43-2ubuntu2.8, so a stale package index cannot leave the old builds in
# place without a word. Remove a check with its name.
# Two more were added on 2026-12-19 (#2246): login.defs and passwd, Ubuntu's
# shadow password tools (CVE-2026-150246, HIGH, fixed in 1:4.17.4-2ubuntu3.2;
# the base has 1:4.17.4-2ubuntu3). They come from one source package, move
# together, and are checked after the upgrade the same way, so the build
# fails if either is still older than Ubuntu's fix.
# Remove a name once the pinned base carries the fixed version; the weekly
# scan says when.
# The loop before it fails the build if a name is not installed (dpkg status
# `installed`, not merely known to dpkg), because --only-upgrade would skip
# a misspelt, renamed or removed package without a word. The two lists name
# the same packages; scripts/lab-image-azure-cli-overrides.test.mjs holds that.
# Not version-pinned (DL3008), as in the lab image (#1575): Ubuntu's index
# lists only the newest build, so a pin breaks at the next security update.
USER root
COPY versions.env /tmp/versions.env
# hadolint ignore=DL3008
RUN set -eu; . /tmp/versions.env; . /etc/os-release; \
    curl --proto '=https' --tlsv1.2 -fsSLo /tmp/terraform.zip \
      "https://releases.hashicorp.com/terraform/${TERRAFORM_VERSION}/terraform_${TERRAFORM_VERSION}_linux_amd64.zip"; \
    echo "${TERRAFORM_SHA256}  /tmp/terraform.zip" | sha256sum -c -; \
    unzip -q /tmp/terraform.zip terraform -d /usr/local/bin; \
    chmod 0755 /usr/local/bin/terraform; \
    mkdir -p /etc/apt/keyrings; \
    curl --proto '=https' --tlsv1.2 -fsSLo /etc/apt/keyrings/microsoft.asc https://packages.microsoft.com/keys/microsoft.asc; \
    echo "${MICROSOFT_APT_KEY_SHA256}  /etc/apt/keyrings/microsoft.asc" | sha256sum -c -; \
    printf '%s\n' \
      'Types: deb' \
      'URIs: https://packages.microsoft.com/repos/azure-cli/' \
      "Suites: ${VERSION_CODENAME}" \
      'Components: main' \
      'Architectures: amd64' \
      'Signed-By: /etc/apt/keyrings/microsoft.asc' > /etc/apt/sources.list.d/azure-cli.sources; \
    apt-get update; \
    apt-get install -y --no-install-recommends "azure-cli=${AZURE_CLI_VERSION}-1~${VERSION_CODENAME}"; \
    for pkg in apt docker-buildx-plugin docker-ce-cli docker-compose-plugin libapt-pkg7.0 libbrotli1 \
      libc-bin libc-dev-bin libc-gconv-modules-extra libc6 libc6-dev \
      linux-libc-dev login.defs openjdk-25-jdk-headless openjdk-25-jre-headless passwd; do \
      [ "$(dpkg-query -W -f='${db:Status-Status}' "${pkg}" 2> /dev/null)" = installed ] \
        || { echo "${pkg} is not installed in the base; edit the --only-upgrade line" >&2; exit 1; }; \
    done; \
    apt-get install -y --no-install-recommends --only-upgrade \
      apt docker-buildx-plugin docker-ce-cli docker-compose-plugin libapt-pkg7.0 libbrotli1 \
      libc-bin libc-dev-bin libc-gconv-modules-extra libc6 libc6-dev \
      linux-libc-dev login.defs openjdk-25-jdk-headless openjdk-25-jre-headless passwd; \
    dpkg --compare-versions "$(dpkg-query -W -f='${Version}' docker-ce-cli)" ge '5:29.10.2' \
      || { echo "docker-ce-cli is still older than Docker's fixed 5:29.10.2; is download.docker.com reachable?" >&2; exit 1; }; \
    for pkg in libc-bin libc-dev-bin libc-gconv-modules-extra libc6 libc6-dev; do \
      dpkg --compare-versions "$(dpkg-query -W -f='${Version}' "${pkg}")" ge '2.43-2ubuntu2.8' \
        || { echo "${pkg} is still older than Ubuntu's fix (2.43-2ubuntu2.8); is resolute-security reachable?" >&2; exit 1; }; \
    done; \
    for pkg in login.defs passwd; do \
      dpkg --compare-versions "$(dpkg-query -W -f='${Version}' "${pkg}")" ge '1:4.17.4-2ubuntu3.2' \
        || { echo "${pkg} is still older than Ubuntu's fix (1:4.17.4-2ubuntu3.2); is resolute-security reachable?" >&2; exit 1; }; \
    done; \
    mkdir -p /tmp/az-wheels; \
    printf '%s\n' "${AZURE_CLI_PYTHON_OVERRIDES-}" | sed '/^[[:space:]]*$/d' > /tmp/az-wheels/requirements.txt; \
    while read -r spec _; do \
      [ -n "${spec}" ] || continue; \
      /opt/az/bin/python3 -I -c 'import re, sys; from importlib.metadata import distributions; from pip._vendor.packaging.version import Version; norm = lambda n: re.sub("[-_.]+", "-", n).lower(); cli, (name, want) = sys.argv[1], sys.argv[2].split("=="); have = next((d.version for d in distributions() if norm(d.metadata["Name"] or "") == norm(name)), None); fix = "remove its AZURE_CLI_PYTHON_OVERRIDES line from lab-image/versions.env"; sys.exit(f"Azure CLI {cli} does not ship {name}; {fix}" if have is None else f"Azure CLI {cli} already ships {name} {have}, not older than the {want} listed; {fix}" if Version(have) >= Version(want) else 0)' "${AZURE_CLI_VERSION}" "${spec}"; \
    done < /tmp/az-wheels/requirements.txt; \
    if [ -s /tmp/az-wheels/requirements.txt ]; then \
      /opt/az/bin/python3 -Im pip download --isolated --disable-pip-version-check --no-cache-dir --no-deps \
        --only-binary=:all: --require-hashes --dest /tmp/az-wheels -r /tmp/az-wheels/requirements.txt; \
      test "$(find /tmp/az-wheels -name '*.whl' | wc -l)" -eq "$(wc -l < /tmp/az-wheels/requirements.txt)"; \
      /opt/az/bin/python3 -Im pip install --isolated --disable-pip-version-check --no-cache-dir \
        --root-user-action=ignore --no-index --find-links /tmp/az-wheels \
        --require-hashes -r /tmp/az-wheels/requirements.txt; \
    fi; \
    /opt/az/bin/python3 -Im pip check; \
    rm -rf /var/lib/apt/lists/* /tmp/terraform.zip /tmp/versions.env /tmp/az-wheels

# The agent's briefing. Claude Code reads ~/.claude/CLAUDE.md in every
# session, whichever host path the workspace is mounted at, so the same
# file is installed there; /home/agent/AGENTS.md is the copy a learner (or
# another agent) can open and read.
COPY --chown=agent:agent sandbox-template/AGENTS.md /home/agent/AGENTS.md
RUN install -o agent -g agent -m 0644 /home/agent/AGENTS.md /home/agent/.claude/CLAUDE.md

# A sandbox runs an agent session, not a service with an endpoint to probe,
# and the base image defines no healthcheck (its Config.Healthcheck was null
# on 2026-09-25), so NONE changes nothing at run time. It says so explicitly,
# as lab-image/Dockerfile does, rather than leaving the instruction absent
# for a scanner to report (checkov CKV_DOCKER_2, trivy DS-0026).
HEALTHCHECK NONE

USER agent
WORKDIR /home/agent/workspace
