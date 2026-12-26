# hcw-lab: the image the lab pages, the Coder template, the vps-agent runner
# and the sandbox recipe all pull (issue #658, Phase 1 in #674).
#
# Two final targets:
#
#   runner  terraform, kubeconform, helm, ansible-core, a Terraform provider
#           filesystem mirror at /opt/terraform/mirror, and every Azure
#           Verified Module the Landing Zone Builder emits plus every
#           registry module those call, at /opt/avm/<name>@<version>. Runs as
#           uid 65534 with /workspace mounted read-only, and `terraform init`
#           needs no network for any provider in the mirror or any vendored
#           module.
#   full    runner plus Azure CLI, kubectl, git, curl, jq and the three
#           packages code-server needs. git and curl are built from their
#           makers' source in the toolbuild stage, not Debian's packages.
#           CMD is bash.
#
# Every version and checksum comes from versions.env, sourced at the top of
# each RUN; nothing is downloaded without a SHA256 check. The base image is
# the official python slim-trixie image versions.env names in BASE_IMAGE
# (CPython BASE_PYTHON_VERSION on Debian 13 trixie), pinned by index digest
# on every FROM below; versions.env says why
# every stage uses it. The tag beside the digest is documentation (Docker
# resolves the digest and ignores the tag); the publish workflow checks that
# every FROM that is not an earlier stage is exactly BASE_IMAGE@BASE_DIGEST
# from versions.env, so the two cannot drift and no FROM can be unpinned.
#
# Build:   docker build --target runner -t hcw-lab-runner:dev lab-image
#          docker build --target full   -t hcw-lab:dev        lab-image
# Verify:  see smoke.sh (mount lab-image at /workspace read-only, no network).

# ---------------------------------------------------------------------------
# fetch: download and verify every artefact. Nothing from this stage ships
# except what later stages COPY out of /out. The base already carries
# ca-certificates and python3 with pip.
# ---------------------------------------------------------------------------
FROM python:3.15.3-slim-trixie@sha256:0f67aa500f18586fe4e9bb124c4431661e28e5254fddab76027fc8b8fc751b8a AS fetch

# Every RUN below is bash with pipefail (hadolint DL4006, #1575): a failing
# command on the left of a pipe fails the step instead of being hidden by
# the command on the right. Every pipe in this file ends in a command that
# reads all of its input, so pipefail cannot fail a step that worked.
SHELL ["/bin/bash", "-o", "pipefail", "-c"]

# curl, unzip and git fetch the artefacts below; nothing is compiled in this
# stage, so it carries no compiler.
# Not version-pinned (DL3008): the base image is pinned by digest, and a
# Debian package pin breaks on every point release (#1575).
# hadolint ignore=DL3008
RUN apt-get update \
 && apt-get install -y --no-install-recommends curl git unzip \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /build
COPY versions.env /build/versions.env

# One RUN per artefact below, on purpose (radarlint-iac S7031 asks for them
# to be merged). Nothing in this stage ships: later stages COPY only what is
# under /out, so its layer count does not reach any image. Kept apart, a
# change to one pin in versions.env downloads that artefact again and takes
# the others from the build cache, and a failed check names its own step.

# Kubernetes JSON schemas for kubeconform (#675): one directory of
# yannh/kubernetes-json-schema at a pinned commit, fetched as a sparse,
# blobless checkout (the repository holds every Kubernetes release and is
# far too large to take whole), then hashed with the same pipeline
# versions.env documents for the vendored modules and compared with the pin.
# cd inside this one script (DL3003): a WORKDIR would carry into every
# later step of the stage (#1575).
# hadolint ignore=DL3003
RUN set -eu; . /build/versions.env; \
    mkdir -p /build/schemas /out/kubeconform/schemas; \
    cd /build/schemas; \
    git init -q; \
    git remote add origin https://github.com/yannh/kubernetes-json-schema.git; \
    git config core.sparseCheckout true; \
    git sparse-checkout set --no-cone "/${KUBERNETES_JSON_SCHEMA_DIR}/"; \
    git fetch -q --depth 1 --filter=blob:none origin "${KUBERNETES_JSON_SCHEMA_COMMIT}"; \
    git checkout -q FETCH_HEAD; \
    actual="$(cd "${KUBERNETES_JSON_SCHEMA_DIR}" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum | cut -d' ' -f1)"; \
    echo "kubernetes-json-schema ${KUBERNETES_JSON_SCHEMA_DIR}: ${actual}"; \
    test "${actual}" = "${KUBERNETES_JSON_SCHEMA_SHA256}"; \
    mv "${KUBERNETES_JSON_SCHEMA_DIR}" "/out/kubeconform/schemas/${KUBERNETES_JSON_SCHEMA_DIR}"; \
    cd /build && rm -rf /build/schemas

# Tool binaries. `sha256sum -c` exits non-zero on a mismatch, and `set -e`
# turns that into a failed build rather than an unverified binary.
RUN set -eu; . /build/versions.env; \
    mkdir -p /out/bin; \
    curl --proto '=https' --tlsv1.2 -fsSLo terraform.zip \
      "https://releases.hashicorp.com/terraform/${TERRAFORM_VERSION}/terraform_${TERRAFORM_VERSION}_linux_amd64.zip"; \
    echo "${TERRAFORM_SHA256}  terraform.zip" | sha256sum -c -; \
    unzip -q terraform.zip terraform -d /out/bin; \
    curl --proto '=https' --tlsv1.2 -fsSLo kubeconform.tgz \
      "https://github.com/yannh/kubeconform/releases/download/v${KUBECONFORM_VERSION}/kubeconform-linux-amd64.tar.gz"; \
    echo "${KUBECONFORM_SHA256}  kubeconform.tgz" | sha256sum -c -; \
    tar -xzf kubeconform.tgz -C /out/bin kubeconform; \
    curl --proto '=https' --tlsv1.2 -fsSLo helm.tgz \
      "https://get.helm.sh/helm-v${HELM_VERSION}-linux-amd64.tar.gz"; \
    echo "${HELM_SHA256}  helm.tgz" | sha256sum -c -; \
    tar -xzf helm.tgz -C /build linux-amd64/helm; \
    mv /build/linux-amd64/helm /out/bin/helm; \
    chmod 0755 /out/bin/*; \
    rm -rf /build/terraform.zip /build/kubeconform.tgz /build/helm.tgz /build/linux-amd64

# ansible-core and every wheel it depends on, in pip's hash-checking mode:
# the requirements file is ansible-core's line plus ANSIBLE_CORE_DEPS, each
# `name==version --hash=sha256:...`, all of them wheels from PyPI.
# --require-hashes fails on a sum that differs and refuses to resolve any
# dependency that is not in the file with a hash, so a new transitive
# dependency fails this stage instead of arriving unpinned, and
# --only-binary=:all: means nothing is built from source. PyYAML is one of
# those lines like any other since 6.0.4, the first release with a wheel for
# CPython 3.15 (#1778); until then this stage built it from source (#1505).
# The runner installs from exactly these files, with the same file, offline.
RUN set -eu; . /build/versions.env; \
    mkdir -p /out/wheels; \
    { \
      printf 'ansible-core==%s --hash=sha256:%s\n' "${ANSIBLE_CORE_VERSION}" "${ANSIBLE_CORE_SHA256}"; \
      printf '%s\n' "${ANSIBLE_CORE_DEPS}" | sed '/^[[:space:]]*$/d'; \
    } > /out/wheels/requirements.txt; \
    python3 -m pip download --disable-pip-version-check --no-cache-dir \
      --only-binary=:all: --require-hashes --dest /out/wheels -r /out/wheels/requirements.txt; \
    test "$(find /out/wheels -name '*.whl' | wc -l)" -eq "$(wc -l < /out/wheels/requirements.txt)"

# The Python packages the full target replaces inside the Azure CLI's own
# Python (AZURE_CLI_PYTHON_OVERRIDES; versions.env says which and why), the
# same way: hash-checked, wheels only. --no-deps because each of them depends
# on nothing the CLI does not already carry, and the install in the full
# target, which does resolve, proves it. An empty or deleted block leaves an
# empty requirements file, and the full target then installs nothing.
RUN set -eu; . /build/versions.env; \
    mkdir -p /out/az-wheels; \
    printf '%s\n' "${AZURE_CLI_PYTHON_OVERRIDES-}" | sed '/^[[:space:]]*$/d' > /out/az-wheels/requirements.txt; \
    if [ -s /out/az-wheels/requirements.txt ]; then \
      python3 -m pip download --disable-pip-version-check --no-cache-dir --no-deps \
        --only-binary=:all: --require-hashes --dest /out/az-wheels -r /out/az-wheels/requirements.txt; \
    fi; \
    test "$(find /out/az-wheels -name '*.whl' | wc -l)" -eq "$(wc -l < /out/az-wheels/requirements.txt)"

# The builder modules: every Azure Verified Module the Landing Zone Builder
# emits (ADR 0032 decision 5), vendored from the release source tarball of
# each repository into /opt/avm/<name>@<version>, where <name> is the
# registry module name (Azure/<name>/azurerm), so hcw-terraform-validate maps
# `source = "Azure/avm-ptn-alz/azurerm"` plus a version to that directory
# mechanically. The list is not written here: it is every `AVM_<KEY>_VERSION`
# line in versions.env, <KEY> being the name upper-cased with `-` as `_`,
# each with its `AVM_<KEY>_SHA256` beside it, and
# scripts/lab-image-avm-vendoring.test.mjs holds those lines equal to
# frontend/src/lib/landingZone/avmVersions.js. A version with no sum fails
# here, and a sum that does not match fails at `sha256sum -c`.
RUN set -eu; . /build/versions.env; \
    vendor() { \
      name="$1"; version="$2"; sum="$3"; \
      curl --proto '=https' --tlsv1.2 -fsSLo "${name}.tgz" \
        "https://github.com/Azure/terraform-azurerm-${name}/archive/refs/tags/v${version}.tar.gz"; \
      echo "${sum}  ${name}.tgz" | sha256sum -c -; \
      mkdir -p "/out/avm/${name}@${version}"; \
      tar -xzf "${name}.tgz" -C "/out/avm/${name}@${version}" --strip-components=1; \
      rm -f "${name}.tgz"; \
    }; \
    keys="$(sed -n 's/^AVM_\([A-Z0-9_]*\)_VERSION=.*$/\1/p' /build/versions.env)"; \
    test -n "${keys}"; \
    for key in ${keys}; do \
      eval "version=\${AVM_${key}_VERSION}; sum=\${AVM_${key}_SHA256:-}"; \
      if [ -z "${sum}" ]; then \
        echo "versions.env: AVM_${key}_VERSION has no AVM_${key}_SHA256 beside it" >&2; \
        exit 1; \
      fi; \
      vendor "avm-$(printf '%s' "${key}" | tr 'A-Z_' 'a-z-')" "${version}" "${sum}"; \
    done; \
    ls /out/avm

# ---------------------------------------------------------------------------
# vendor: the builder modules' registry children, vendored beside them and
# their `source` lines rewritten to relative local paths, so every builder
# module inits with no network (#675). vendor-avm.sh explains the mechanism;
# the short version is that Terraform has no module mirror, so the only way a
# module that calls registry modules inits offline is for the vendored copy
# to call local copies instead. Every child is pinned by tree hash in
# versions.env (AVM_CHILD_MODULES), what each builder module calls is recorded
# there too (AVM_CHILD_CALLS), and the script fails the build on a mismatch,
# an unpinned child, an unused pin or a call the record does not match. git
# (installed in fetch) is what Terraform uses to fetch registry modules; the
# base image's python3 does the JSON and the rewrite. The runner copies
# /out/avm out of this stage and nothing else.
#
# AVM_PRINT_PINS=1 prints both blocks instead of checking them, for a bump:
#   docker build --target vendor --build-arg AVM_PRINT_PINS=1 --progress=plain lab-image
# ---------------------------------------------------------------------------
FROM fetch AS vendor
# The same SHELL as the stage this builds on. Docker already inherits it;
# it is repeated because hadolint starts every stage afresh (DL4006, #1575).
SHELL ["/bin/bash", "-o", "pipefail", "-c"]

COPY vendor-avm.sh /build/vendor-avm.sh
ARG AVM_PRINT_PINS=
RUN set -eu; . /build/versions.env; \
    export AVM_CHILD_MODULES AVM_CHILD_CALLS; \
    AVM_PRINT_PINS="${AVM_PRINT_PINS}" AVM_ROOT=/out/avm TERRAFORM=/out/bin/terraform SCRATCH=/build/get \
      bash /build/vendor-avm.sh

# ---------------------------------------------------------------------------
# mirror: build the provider filesystem mirror with the terraform binary
# verified above. `terraform providers mirror` writes the packed layout
# (registry.terraform.io/<namespace>/<name>/<version>.json plus the zip); the
# zips are checked against the sums in versions.env, so the mirror is pinned
# by content and not only by version, and are then UNPACKED into the
# directory layout (<namespace>/<name>/<version>/linux_amd64/<binary>) and
# deleted.
#
# Unpacked, because of how `terraform init` consumes each layout (#675).
# From a packed mirror it extracts the provider into .terraform/providers,
# a 225 MB copy of azurerm per job; from an unpacked mirror it symlinks
# .terraform/providers/<...>/linux_amd64 to the mirror directory and copies
# nothing (measured: a 40 KB .terraform). The job sandbox is a read-only root
# with a 64 MB tmpfs, so the packed layout could not init any azurerm
# configuration there at all. The cost is on-disk size, not pull size: the
# binaries are 931 MB unpacked against 191 MB zipped, but the image layer is
# compressed in transit either way.
#
# Two mirror roots because a required_providers block holds one constraint
# per provider and azurerm is mirrored at both 4.x and 5.x; the second run
# merges into the same index.json.
# ---------------------------------------------------------------------------
FROM fetch AS mirror
# The same SHELL as the stage this builds on. Docker already inherits it;
# it is repeated because hadolint starts every stage afresh (DL4006, #1575).
SHELL ["/bin/bash", "-o", "pipefail", "-c"]

RUN set -eu; . /build/versions.env; \
    mkdir -p /build/mirror-current /build/mirror-v4 /out/mirror; \
    { \
      echo 'terraform {'; \
      echo '  required_providers {'; \
      echo "    azurerm = { source = \"hashicorp/azurerm\", version = \"= ${PROVIDER_AZURERM_VERSION}\" }"; \
      echo "    azapi   = { source = \"azure/azapi\",       version = \"= ${PROVIDER_AZAPI_VERSION}\" }"; \
      echo "    alz     = { source = \"azure/alz\",         version = \"= ${PROVIDER_ALZ_VERSION}\" }"; \
      echo "    random  = { source = \"hashicorp/random\",  version = \"= ${PROVIDER_RANDOM_VERSION}\" }"; \
      echo "    modtm   = { source = \"azure/modtm\",       version = \"= ${PROVIDER_MODTM_VERSION}\" }"; \
      echo "    time    = { source = \"hashicorp/time\",    version = \"= ${PROVIDER_TIME_VERSION}\" }"; \
      echo '  }'; \
      echo '}'; \
    } > /build/mirror-current/main.tf; \
    { \
      echo 'terraform {'; \
      echo '  required_providers {'; \
      echo "    azurerm = { source = \"hashicorp/azurerm\", version = \"= ${PROVIDER_AZURERM_V4_VERSION}\" }"; \
      echo '  }'; \
      echo '}'; \
    } > /build/mirror-v4/main.tf; \
    /out/bin/terraform -chdir=/build/mirror-current providers mirror -platform=linux_amd64 /out/mirror; \
    /out/bin/terraform -chdir=/build/mirror-v4 providers mirror -platform=linux_amd64 /out/mirror; \
    check() { echo "$2  /out/mirror/registry.terraform.io/$1" | sha256sum -c -; }; \
    check "hashicorp/azurerm/terraform-provider-azurerm_${PROVIDER_AZURERM_VERSION}_linux_amd64.zip" "${PROVIDER_AZURERM_SHA256}"; \
    check "hashicorp/azurerm/terraform-provider-azurerm_${PROVIDER_AZURERM_V4_VERSION}_linux_amd64.zip" "${PROVIDER_AZURERM_V4_SHA256}"; \
    check "azure/azapi/terraform-provider-azapi_${PROVIDER_AZAPI_VERSION}_linux_amd64.zip" "${PROVIDER_AZAPI_SHA256}"; \
    check "azure/alz/terraform-provider-alz_${PROVIDER_ALZ_VERSION}_linux_amd64.zip" "${PROVIDER_ALZ_SHA256}"; \
    check "hashicorp/random/terraform-provider-random_${PROVIDER_RANDOM_VERSION}_linux_amd64.zip" "${PROVIDER_RANDOM_SHA256}"; \
    check "azure/modtm/terraform-provider-modtm_${PROVIDER_MODTM_VERSION}_linux_amd64.zip" "${PROVIDER_MODTM_SHA256}"; \
    check "hashicorp/time/terraform-provider-time_${PROVIDER_TIME_VERSION}_linux_amd64.zip" "${PROVIDER_TIME_SHA256}"; \
    unpack() { \
      zip="/out/mirror/registry.terraform.io/$1/terraform-provider-${1#*/}_${2}_linux_amd64.zip"; \
      dir="/out/mirror/registry.terraform.io/$1/$2/linux_amd64"; \
      mkdir -p "$dir"; unzip -q "$zip" -d "$dir"; chmod 0755 "$dir"/*; rm -f "$zip"; \
    }; \
    unpack hashicorp/azurerm "${PROVIDER_AZURERM_VERSION}"; \
    unpack hashicorp/azurerm "${PROVIDER_AZURERM_V4_VERSION}"; \
    unpack azure/azapi "${PROVIDER_AZAPI_VERSION}"; \
    unpack azure/alz "${PROVIDER_ALZ_VERSION}"; \
    unpack hashicorp/random "${PROVIDER_RANDOM_VERSION}"; \
    unpack azure/modtm "${PROVIDER_MODTM_VERSION}"; \
    unpack hashicorp/time "${PROVIDER_TIME_VERSION}"; \
    find /out/mirror -name '*.json' -delete; \
    test "$(find /out/mirror -name '*.zip' | wc -l)" -eq 0

# ---------------------------------------------------------------------------
# toolpins: the four git and curl lines of versions.env, and nothing else.
# versions.env stays the one place they are set. This stage re-runs whenever
# any line of versions.env changes, but it writes the same file unless one of
# those four lines changed, and BuildKit decides whether to reuse a COPY by
# what the copied file holds. So toolbuild below copies only this file, and a
# pin change for any other tool does not make it download or compile again.
# ---------------------------------------------------------------------------
FROM python:3.15.3-slim-trixie@sha256:0f67aa500f18586fe4e9bb124c4431661e28e5254fddab76027fc8b8fc751b8a AS toolpins
SHELL ["/bin/bash", "-o", "pipefail", "-c"]
COPY versions.env /tmp/versions.env
RUN --network=none set -eu; \
    grep -E '^(GIT|CURL)_(VERSION|SHA256)=' /tmp/versions.env > /toolpins.env; \
    test "$(wc -l < /toolpins.env)" -eq 4 \
      || { echo "versions.env must set GIT_VERSION, GIT_SHA256, CURL_VERSION and CURL_SHA256 once each" >&2; exit 1; }

# ---------------------------------------------------------------------------
# toolbuild: git and curl for the full target, compiled from their makers'
# source instead of installed from Debian. Debian 13 ships git 2.47 and curl
# 8.14, and the image scan reported security flaws in both (and in
# libexpat1, which only Debian's git pulled in) that Debian had not fixed;
# the makers fixed them in newer releases. Nothing in this stage ships except
# /out/tools, which `full` copies into /usr/local.
#
# What this means for scanning: the image scan finds programs mostly through
# the Debian package list, and these two have no Debian package record, so
# it most likely no longer sees git or curl at all and will not report their
# flaws. What keeps them current is the weekly pin bump (lab-supply-chain.yml),
# which proposes each new git and curl release with its checksum, and fails
# loudly if it cannot read either maker's release page. The same weekly job
# also checks the pinned versions against each maker's own list of security
# flaws (git's release notes, curl's vuln.json) and puts any flaw that affects
# the pin, or a list it could not read, in the weekly issue.
#
# What is built, and what is left out on purpose:
# - curl: the curl program and its library, libcurl, with OpenSSL (Debian's
#   libssl3t64, already in the base and kept up to date by the runner stage)
#   and zlib. Only the web protocols are kept (http, https, file, and the
#   WebSocket ones that come with http); FTP, LDAP, mail, telnet and the rest
#   are switched off, as are the optional helper libraries (HTTP/2, IDN,
#   brotli, zstd, the public suffix list), so the library needs nothing the
#   base does not already carry. Its certificate list is Debian's
#   ca-certificates bundle, the same one Debian's curl reads.
# - git: linked to that libcurl, so `git fetch` and `git clone` over https
#   work (git-remote-https). Left out: the parts written in Perl
#   (send-email, svn, cvsimport, cvsserver, archimport), the expat-based
#   `http-push`, the Tcl/Tk GUIs (gitk, git gui), the Python git-p4,
#   translations, and the optional Rust code. git's own Makefile always
#   builds `imap-send`, so it is there, but it cannot reach a mail server:
#   curl has no IMAP and git has no OpenSSL of its own. The ftp and ftps
#   helpers are removed, because curl has no FTP. Commands that are part of
#   git itself are installed as links to the one git program, not copies.
#   The system config file stays /etc/gitconfig, where Debian's git reads it.
# Both are installed for /usr/local with a run path (the place the program
# looks for its libraries first) of /usr/local/lib, so git and curl load this
# libcurl and never a Debian one. Each program is stripped of debug symbols.
#
# The source tarballs are downloaded here rather than in fetch, and this
# stage reads its pins from toolpins, so a pin change for another tool does
# not make it download or compile again. Each tarball is checked against its
# SHA256 before it is unpacked. The two compile steps run with no network.
# ---------------------------------------------------------------------------
FROM python:3.15.3-slim-trixie@sha256:0f67aa500f18586fe4e9bb124c4431661e28e5254fddab76027fc8b8fc751b8a AS toolbuild
SHELL ["/bin/bash", "-o", "pipefail", "-c"]

# The compiler and the headers of the two libraries the build links to. Debian's
# curl here only downloads the two tarballs; this stage never ships.
# Not version-pinned (DL3008), as in the fetch stage (#1575).
# hadolint ignore=DL3008
RUN apt-get update \
 && apt-get install -y --no-install-recommends curl gcc libc6-dev libssl-dev make zlib1g-dev \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /build
COPY --from=toolpins /toolpins.env /build/toolpins.env

RUN set -eu; . /build/toolpins.env; \
    mkdir -p /build/src; \
    curl --proto '=https' --tlsv1.2 -fsSLo "/build/src/curl-${CURL_VERSION}.tar.gz" \
      "https://curl.se/download/curl-${CURL_VERSION}.tar.gz"; \
    echo "${CURL_SHA256}  /build/src/curl-${CURL_VERSION}.tar.gz" | sha256sum -c -; \
    curl --proto '=https' --tlsv1.2 -fsSLo "/build/src/git-${GIT_VERSION}.tar.gz" \
      "https://www.kernel.org/pub/software/scm/git/git-${GIT_VERSION}.tar.gz"; \
    echo "${GIT_SHA256}  /build/src/git-${GIT_VERSION}.tar.gz" | sha256sum -c -

# curl first, installed twice: into this stage's /usr/local, so git can be
# built against it, and into /out/tools, which is what ships.
# cd inside this one script (DL3003): a WORKDIR would carry into every later
# step of the stage (#1575).
# hadolint ignore=DL3003
RUN --network=none set -eu; . /build/toolpins.env; \
    tar -xzf "/build/src/curl-${CURL_VERSION}.tar.gz" -C /build; \
    cd "/build/curl-${CURL_VERSION}"; \
    ./configure --prefix=/usr/local --disable-static --enable-shared \
      --with-openssl --with-zlib \
      --with-ca-bundle=/etc/ssl/certs/ca-certificates.crt --with-ca-path=/etc/ssl/certs \
      --without-libpsl --without-libidn2 --without-nghttp2 --without-nghttp3 --without-ngtcp2 \
      --without-brotli --without-zstd --without-libgsasl \
      --disable-ldap --disable-ldaps --disable-rtsp --disable-dict --disable-telnet --disable-tftp \
      --disable-pop3 --disable-imap --disable-smtp --disable-gopher --disable-mqtt --disable-ftp --disable-ipfs \
      --disable-manual --disable-docs --disable-libcurl-option \
      LDFLAGS='-Wl,-rpath,/usr/local/lib' > /build/curl-configure.log; \
    make -j"$(nproc)"; \
    make install; \
    make install DESTDIR=/out/tools; \
    cd /build && rm -rf "/build/curl-${CURL_VERSION}"

# git, linked to the libcurl above (CURLDIR adds its -L and run path).
# hadolint ignore=DL3003
RUN --network=none set -eu; . /build/toolpins.env; \
    tar -xzf "/build/src/git-${GIT_VERSION}.tar.gz" -C /build; \
    cd "/build/git-${GIT_VERSION}"; \
    flags=(prefix=/usr/local sysconfdir=/etc CURLDIR=/usr/local CURL_CONFIG=/usr/local/bin/curl-config \
      NO_EXPAT=1 NO_PERL=1 NO_PYTHON=1 NO_TCLTK=1 NO_GETTEXT=1 NO_GITWEB=1 NO_RUST=1 NO_OPENSSL=1 \
      INSTALL_SYMLINKS=1 SKIP_DASHED_BUILT_INS=1); \
    make -j"$(nproc)" "${flags[@]}" all; \
    make "${flags[@]}" DESTDIR=/out/tools install; \
    cd /build && rm -rf "/build/git-${GIT_VERSION}"

# Keep only what runs: no headers, no build helper files, no curl-config
# (nothing in the image compiles against libcurl), and no ftp or ftps helper
# for git (curl has no FTP, so they could only fail). Strip every program and
# library, then prove the result: both programs report the pinned versions,
# and curl and git's https helper look for libcurl in /usr/local/lib first.
RUN --network=none set -eu; . /build/toolpins.env; \
    t=/out/tools/usr/local; \
    rm -rf "${t}/include" "${t}/lib/pkgconfig" "${t}/lib/libcurl.la" "${t}/share/aclocal" "${t}/share/man" "${t}/bin/curl-config"; \
    find /out/tools -type f -exec sh -c 'for f do if readelf -h "$f" > /dev/null 2>&1; then strip --strip-unneeded "$f"; fi; done' sh {} +; \
    rm -f "${t}/libexec/git-core/git-remote-ftp" "${t}/libexec/git-core/git-remote-ftps"; \
    test -L "${t}/libexec/git-core/git-remote-https"; \
    for prog in "${t}/bin/curl" "${t}/libexec/git-core/git-remote-http"; do \
      readelf -d "${prog}" | grep -F 'Library runpath: [/usr/local/lib]' > /dev/null \
        || { echo "${prog} has no run path of /usr/local/lib" >&2; exit 1; }; \
    done; \
    first="$(LD_LIBRARY_PATH="${t}/lib" "${t}/bin/curl" --version)"; first="${first%%$'\n'*}"; \
    case "${first}" in "curl ${CURL_VERSION} ("*" libcurl/${CURL_VERSION} "*) echo "${first}" ;; \
      *) echo "curl reports '${first}', not curl and libcurl ${CURL_VERSION}" >&2; exit 1 ;; esac; \
    GIT_EXEC_PATH="${t}/libexec/git-core" "${t}/bin/git" --version | grep -Fx "git version ${GIT_VERSION}"; \
    du -sh /out/tools

# ---------------------------------------------------------------------------
# runner
# ---------------------------------------------------------------------------
FROM python:3.15.3-slim-trixie@sha256:0f67aa500f18586fe4e9bb124c4431661e28e5254fddab76027fc8b8fc751b8a AS runner

# Every RUN in this stage and `full` is bash with pipefail (hadolint DL4006, #1575): a failing
# command on the left of a pipe fails the step instead of being hidden by
# the command on the right. Every pipe in this file ends in a command that
# reads all of its input, so pipefail cannot fail a step that worked.
SHELL ["/bin/bash", "-o", "pipefail", "-c"]

# Packages from the base are upgraded from Debian's own trixie-security when
# Debian has fixed them and the pinned python slim base has not been
# republished with the fix. Done here, so `full` inherits them:
# - zlib1g (#1700): CVE-2026-76844 and CVE-2026-85091, fixed in
#   1:1.3.dfsg+really1.3.1-1+deb13u1 (DSA-6613-1, 2026-11-02).
# - libssl3t64, openssl and openssl-provider-legacy (#2009): CVE-2026-107494
#   and CVE-2026-124709, fixed in 3.5.10-1~deb13u1.
# - libzstd1 (#2009): CVE-2026-124851, fixed in 1.5.7+dfsg-1+deb13u1.
# - login.defs and passwd (#2196): CVE-2026-150246, fixed in
#   1:4.17.5-0+deb13u1 (the base has 1:4.17.4-2; checked 2026-12-17). Both
#   come from Debian's shadow source package, so they move together.
# The add-on images, on the same Debian 13, installed those builds when they
# were rebuilt on 2026-12-05 (#2112). The loop before the upgrade
# fails the build if a name is not installed (dpkg status `installed`),
# because --only-upgrade would skip a misspelt, renamed or removed package
# without a word, and the checks after it fail if a version installed is
# still older than Debian's fix. Remove a name (and its check) once the
# pinned base carries the fixed version: the weekly scan cannot say when,
# because it reads images this RUN has already upgraded, so check the base's
# packages at each `chore/lab-pins-image-base` pull request. Not
# version-pinned (DL3008), as in the fetch stage (#1575): Debian's index
# lists only the newest build.
# hadolint ignore=DL3008
RUN set -eu; \
    for pkg in libssl3t64 libzstd1 login.defs openssl openssl-provider-legacy passwd zlib1g; do \
      [ "$(dpkg-query -W -f='${db:Status-Status}' "${pkg}" 2> /dev/null)" = installed ] \
        || { echo "${pkg} is not installed in the base; edit the --only-upgrade line" >&2; exit 1; }; \
    done; \
    apt-get update; \
    apt-get install -y --no-install-recommends --only-upgrade libssl3t64 libzstd1 login.defs openssl openssl-provider-legacy passwd zlib1g; \
    dpkg --compare-versions "$(dpkg-query -W -f='${Version}' zlib1g)" ge '1:1.3.dfsg+really1.3.1-1+deb13u1' \
      || { echo "zlib1g is still older than Debian's fix (DSA-6613-1); is trixie-security reachable?" >&2; exit 1; }; \
    for pkg in libssl3t64 openssl openssl-provider-legacy; do \
      dpkg --compare-versions "$(dpkg-query -W -f='${Version}' "${pkg}")" ge '3.5.10-1~deb13u1' \
        || { echo "${pkg} is still older than Debian's fix (3.5.10-1~deb13u1); is trixie-security reachable?" >&2; exit 1; }; \
    done; \
    dpkg --compare-versions "$(dpkg-query -W -f='${Version}' libzstd1)" ge '1.5.7+dfsg-1+deb13u1' \
      || { echo "libzstd1 is still older than Debian's fix (1.5.7+dfsg-1+deb13u1); is trixie-security reachable?" >&2; exit 1; }; \
    for pkg in login.defs passwd; do \
      dpkg --compare-versions "$(dpkg-query -W -f='${Version}' "${pkg}")" ge '1:4.17.5-0+deb13u1' \
        || { echo "${pkg} is still older than Debian's fix (1:4.17.5-0+deb13u1); is trixie-security reachable?" >&2; exit 1; }; \
    done; \
    rm -rf /var/lib/apt/lists/*

# Otherwise no apt layer: the base already carries python3 (BASE_PYTHON_VERSION,
# at /usr/local/bin, with ensurepip for the venv below), ca-certificates, bash
# and coreutils, which is everything the runner needs. ansible-core's dependencies come from
# the hash-pinned wheels the fetch stage verified, not from Debian packages,
# because Debian's python3-* packages are built for trixie's own python3.13.
COPY --from=fetch /out/bin/ /usr/local/bin/
# The fixed commands behind the vps-agent capabilities that run in this image
# (hcw-terraform-validate, hcw-helm-template, hcw-kubeconform): each is one
# argv entry in vps-agent/lib/capabilities.js, and what it does lives here,
# where smoke.sh exercises it against a payload with no network.
COPY --chmod=0755 bin/ /usr/local/bin/
# hcw-terraform-validate's constraint and rewrite modules (lib/); the script
# puts this directory on sys.path itself, so no PYTHONPATH is set image-wide.
# Modes set explicitly and separately: COPY --chmod applies one mode to the
# directory as well as the files, and 0644 on the directory made it
# untraversable for uid 65534 (measured in #675: ModuleNotFoundError).
COPY lib/ /usr/local/lib/hcw/
RUN chmod 0755 /usr/local/lib/hcw && chmod 0644 /usr/local/lib/hcw/*.py \
 && test -z "$(find /usr/local/lib/hcw -mindepth 1 -maxdepth 1 ! -name '*.py' -print -quit)"
COPY --from=vendor /out/avm/ /opt/avm/
COPY --from=fetch /out/kubeconform/ /opt/kubeconform/
COPY --from=mirror /out/mirror/ /opt/terraform/mirror/

# ansible-core into its own venv from the verified wheels only: `--no-index
# --find-links` so pip cannot reach an index, and the fetch stage's
# requirements file with `--require-hashes`, so every wheel is checked a
# second time and the resolver cannot pull in anything unlisted. `pip check`
# proves the set is consistent. pip is then removed from the venv and from
# the base image's Python: the image carries no pip command, and what runs
# is exactly what versions.env names. The wheels are bind-mounted from the
# fetch stage for this one RUN rather than copied in, so they leave no layer
# behind (a COPY and a later rm kept 8.6 MB of them in the image). Nothing in
# it needs the network (venv seeds pip from the copy Python ships), so it
# runs with none, and a mistake that let pip reach an index fails here.
RUN --mount=type=bind,from=fetch,source=/out/wheels,target=/tmp/wheels --network=none \
    python3 -m venv /opt/ansible \
 && /opt/ansible/bin/pip install --disable-pip-version-check --no-cache-dir \
      --no-index --find-links /tmp/wheels --require-hashes -r /tmp/wheels/requirements.txt \
 && /opt/ansible/bin/pip check \
 && /opt/ansible/bin/pip uninstall -y pip \
 && python3 -m pip uninstall -y --root-user-action=ignore pip \
 && ln -s /opt/ansible/bin/ansible* /usr/local/bin/ \
 && test -z "$(command -v pip pip3 || true)"

# Provider installation is mirror-only, deliberately: `terraform init` under
# --network none must fail loudly on a provider that is not mirrored, never
# hang on a registry it cannot reach, and the same config online must not
# pick a newer version from the registry than the one the image carries.
# TF_CLI_CONFIG_FILE=/dev/null restores registry installation for a session.
RUN mkdir -p /etc/terraform /workspace /tmp/home /tmp/run \
 && chown 65534:65534 /tmp/home /tmp/run \
 && printf '%s\n' \
      'provider_installation {' \
      '  filesystem_mirror {' \
      '    path    = "/opt/terraform/mirror"' \
      '    include = ["registry.terraform.io/*/*"]' \
      '  }' \
      '}' > /etc/terraform/terraformrc

# /workspace is mounted read-only, so everything the tools write goes under
# /tmp: Terraform's data dir, the tools' home directories, Ansible's temp.
# TF_PLUGIN_CACHE_DIR is intentionally unset (a cache under /tmp would only
# duplicate the mirror). CHECKPOINT_DISABLE stops Terraform's version check
# call, which is the one network request `terraform init` would otherwise
# still make.
#
# TMPDIR=/tmp/run, because in the job sandbox /tmp/run is the ONLY writable
# path (vps-agent mounts a tmpfs there on a read-only root). A Terraform
# provider is a go-plugin subprocess that listens on a Unix socket in TMPDIR
# before it says anything on stdout; with TMPDIR on the read-only root every
# provider died silently and `terraform validate` reported "Failed to read
# any lines from plugin's stdout" for all six (measured in #675, after init
# had succeeded). Outside the sandbox /tmp/run exists in the image, so the
# setting is harmless there.
ENV TF_CLI_CONFIG_FILE=/etc/terraform/terraformrc \
    TF_DATA_DIR=/tmp/run/.terraform \
    TF_IN_AUTOMATION=1 \
    CHECKPOINT_DISABLE=1 \
    TMPDIR=/tmp/run \
    HOME=/tmp/home \
    ANSIBLE_LOCAL_TEMP=/tmp/run/ansible \
    HELM_CACHE_HOME=/tmp/run/helm/cache \
    HELM_CONFIG_HOME=/tmp/run/helm/config \
    HELM_DATA_HOME=/tmp/run/helm/data

# A CLI image has no service to probe; NONE says so explicitly rather than
# leaving the instruction absent for a scanner to report.
HEALTHCHECK NONE

USER 65534:65534
WORKDIR /workspace
CMD ["terraform", "version"]

# ---------------------------------------------------------------------------
# full: runner plus the interactive tooling. Azure CLI from Microsoft's apt
# repository at a pinned package version. The suite is bookworm, on a trixie
# base, because packages.microsoft.com publishes no trixie suite and
# Microsoft's install page says to use the latest Debian suite when there is
# no package for the distribution (AZURE_CLI_SUITE in versions.env has the
# evidence). The signing key is verified by SHA256 before apt trusts it;
# trixie's apt 3.0 reads an ASCII-armoured key named in Signed-By directly,
# so no gnupg is installed. The source is written in the deb822 form
# Microsoft's page documents. kubectl by version and sum.
# ---------------------------------------------------------------------------
FROM runner AS full
# The same SHELL as the stage this builds on. Docker already inherits it;
# it is repeated because hadolint starts every stage afresh (DL4006, #1575).
SHELL ["/bin/bash", "-o", "pipefail", "-c"]

USER root
COPY versions.env /tmp/versions.env
# git and curl, built in the toolbuild stage. Copied before the RUN below,
# because that RUN downloads Microsoft's signing key and kubectl with this
# curl: Debian's curl and git are no longer installed at all.
COPY --from=toolbuild /out/tools/usr/local/ /usr/local/
# The same RUN also replaces the Azure CLI's outdated Python packages in its
# own Python under /opt/az (AZURE_CLI_PYTHON_OVERRIDES in versions.env lists
# them and says why). Doing it in the RUN that installs the CLI means the old
# files are deleted before this layer is saved, so no image layer keeps a
# copy of them for a scanner to find. First a guard: if the CLI already ships
# a package at or above the version listed, the build stops, because
# installing the listed version would be a downgrade that `pip check` and
# smoke.sh would both accept. Then pip runs offline (`--no-index
# --find-links`) on the fetch stage's hash-checked wheels only, and `pip
# check` fails the build if a new version breaks a range another package
# declares. The wheels are bind-mounted for this one RUN, as for ansible-core
# above. This RUN keeps the network because apt and curl need it; pip does
# not use it.
# ca-certificates, which curl and git read for https, comes with the base, and
# smoke.sh checks it is installed. At the end the RUN fails if any Debian
# package that the git and curl built above replace (or that only they pulled
# in: libexpat1, perl) has come back, for example as a new dependency of
# something installed here.
# Not version-pinned (DL3008), as in the fetch stage (#1575).
# hadolint ignore=DL3008
RUN --mount=type=bind,from=fetch,source=/out/az-wheels,target=/tmp/az-wheels \
    set -eu; . /tmp/versions.env; \
    apt-get update; \
    apt-get install -y --no-install-recommends jq libatomic1 procps; \
    mkdir -p /etc/apt/keyrings; \
    curl --proto '=https' --tlsv1.2 -fsSLo /etc/apt/keyrings/microsoft.asc https://packages.microsoft.com/keys/microsoft.asc; \
    echo "${MICROSOFT_APT_KEY_SHA256}  /etc/apt/keyrings/microsoft.asc" | sha256sum -c -; \
    printf '%s\n' \
      'Types: deb' \
      'URIs: https://packages.microsoft.com/repos/azure-cli/' \
      "Suites: ${AZURE_CLI_SUITE}" \
      'Components: main' \
      'Architectures: amd64' \
      'Signed-By: /etc/apt/keyrings/microsoft.asc' > /etc/apt/sources.list.d/azure-cli.sources; \
    apt-get update; \
    apt-get install -y --no-install-recommends "azure-cli=${AZURE_CLI_VERSION}-1~${AZURE_CLI_SUITE}"; \
    while read -r spec _; do \
      [ -n "${spec}" ] || continue; \
      /opt/az/bin/python3 -I -c 'import re, sys; from importlib.metadata import distributions; from pip._vendor.packaging.version import Version; norm = lambda n: re.sub("[-_.]+", "-", n).lower(); cli, (name, want) = sys.argv[1], sys.argv[2].split("=="); have = next((d.version for d in distributions() if norm(d.metadata["Name"] or "") == norm(name)), None); fix = "remove its AZURE_CLI_PYTHON_OVERRIDES line from lab-image/versions.env"; sys.exit(f"Azure CLI {cli} does not ship {name}; {fix}" if have is None else f"Azure CLI {cli} already ships {name} {have}, not older than the {want} listed; {fix}" if Version(have) >= Version(want) else 0)' "${AZURE_CLI_VERSION}" "${spec}"; \
    done < /tmp/az-wheels/requirements.txt; \
    if [ -s /tmp/az-wheels/requirements.txt ]; then \
      /opt/az/bin/python3 -Im pip install --disable-pip-version-check --no-cache-dir \
        --root-user-action=ignore --no-index --find-links /tmp/az-wheels \
        --require-hashes -r /tmp/az-wheels/requirements.txt; \
    fi; \
    /opt/az/bin/python3 -Im pip check; \
    curl --proto '=https' --tlsv1.2 -fsSLo /usr/local/bin/kubectl \
      "https://dl.k8s.io/release/v${KUBECTL_VERSION}/bin/linux/amd64/kubectl"; \
    echo "${KUBECTL_SHA256}  /usr/local/bin/kubectl" | sha256sum -c -; \
    chmod 0755 /usr/local/bin/kubectl; \
    [ "$(dpkg-query -W -f='${db:Status-Status}' dpkg 2> /dev/null)" = installed ] \
      || { echo "dpkg-query cannot read the package database" >&2; exit 1; }; \
    for pkg in curl git git-man libcurl3t64-gnutls libcurl4t64 libexpat1 liberror-perl perl; do \
      [ "$(dpkg-query -W -f='${db:Status-Status}' "${pkg}" 2> /dev/null || true)" != installed ] \
        || { echo "the Debian package ${pkg} is installed; git and curl come from the toolbuild stage" >&2; exit 1; }; \
    done; \
    rm -rf /var/lib/apt/lists/* /tmp/versions.env

# Per-lab bootloaders invoked by the Coder workspace startup script (or
# directly via `hcw-boot <lab-id>` in a local container).
COPY bootloaders/ /usr/local/libexec/hcw-boot/

# One RUN for the bootloaders and the user, so the full target gains one
# layer here rather than two.
#
# uid 65534 is Debian's `nobody`, whose passwd entry has /usr/sbin/nologin
# and a home of /nonexistent. That is right for the runner, where nothing
# ever opens a shell, and wrong for this target: Coder's agent runs the
# workspace startup script, code-server and the terminal through the user's
# passwd shell, so on the first published image all three failed (#693).
# The shell becomes bash and the home the /tmp/home the runner stage already
# creates for uid 65534 and that HOME already points at. The runner target
# is untouched: it keeps nologin.
RUN chmod 0755 /usr/local/libexec/hcw-boot /usr/local/libexec/hcw-boot/hcw-boot /usr/local/libexec/hcw-boot/*.sh \
 && ln -sf /usr/local/libexec/hcw-boot/hcw-boot /usr/local/bin/hcw-boot \
 && usermod -s /bin/bash -d /tmp/home nobody \
 && test "$(getent passwd 65534 | cut -d: -f6,7)" = "/tmp/home:/bin/bash" \
 && printf '%s\n' \
      '[automount]' \
      'enabled=false' \
      '' \
      '[user]' \
      'default=nobody' \
      > /etc/wsl.conf

USER 65534:65534
WORKDIR /workspace
CMD ["bash"]

