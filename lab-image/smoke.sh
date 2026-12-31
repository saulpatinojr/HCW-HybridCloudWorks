#!/usr/bin/env bash
# Smoke test for the hcw-lab image. Runs INSIDE the image, with this directory
# mounted read-only at /workspace and no network:
#
#   bash:
#   docker run --rm --network none -v "$PWD/lab-image:/workspace:ro" hcw-lab-runner:dev bash /workspace/smoke.sh runner
#   docker run --rm --network none -v "$PWD/lab-image:/workspace:ro" hcw-lab:dev        bash /workspace/smoke.sh full
#
# It checks the conditions the image is built for before it checks the tools:
# that there is no network (an init that passed with network proves nothing
# about the mirror), that /workspace is read-only, and that it runs as uid
# 65534. Then each tool's version is compared with versions.env, the provider
# mirror is checked for every pinned provider in the unpacked layout, every
# builder module (each AVM_<KEY>_VERSION in versions.env: every module the
# Landing Zone Builder emits) and every child AVM_CHILD_CALLS records for it
# is present, every vendored child module is re-hashed against its pin, and
# `terraform init -backend=false` plus `terraform validate` run with no
# network against smoke/providers-only (azurerm and random) and one generated
# root per builder module, calling it by relative path with the inputs its
# block in smoke/terraform-validate-payload passes. Each init must symlink
# its providers to the mirror and download no module: the job sandbox is a
# read-only root with a 64 MB tmpfs, so a copy of either would fail there
# (#675). Every check runs even after one fails, and the exit code is
# non-zero if any did.
set -euo pipefail

target="${1:-runner}"
case "$target" in
  runner|full) ;;
  *) echo "usage: smoke.sh [runner|full]" >&2; exit 2 ;;
esac

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=versions.env
. "$here/versions.env"

fail=0
ok()   { printf 'ok:   %s\n' "$*"; }
bad()  { printf 'FAIL: %s\n' "$*"; fail=1; }
step() { printf '\n== %s\n' "$*"; }
indent() { sed 's/^/      /'; }

# expect_version <label> <needle> <command...>: the command's output must
# contain the version versions.env names, so a binary that ran but is the
# wrong build fails here rather than passing a bare "it printed something".
expect_version() {
  local label="$1" needle="$2"; shift 2
  local out
  if out="$("$@" 2>&1)"; then
    if grep -qF -- "$needle" <<<"$out"; then
      ok "$label $(head -n1 <<<"$out")"
    else
      bad "$label ran but did not report $needle:"; printf '%s\n' "$out" | indent
    fi
  else
    bad "$label failed to run:"; printf '%s\n' "$out" | indent
  fi
}

step "sandbox conditions"
if python3 -c 'import socket,sys
try:
    socket.create_connection(("registry.terraform.io", 443), timeout=3)
except OSError:
    sys.exit(1)' 2>/dev/null; then
  bad "the network is reachable; run with --network none, or the offline init below proves nothing"
else
  ok "no network"
fi
if (: > /workspace/.smoke-write-probe) 2>/dev/null; then
  rm -f /workspace/.smoke-write-probe
  bad "/workspace is writable; mount it read-only (:ro)"
else
  ok "/workspace is read-only"
fi
if [ "$(id -u)" = 65534 ]; then ok "running as uid 65534"; else bad "running as uid $(id -u), expected 65534"; fi

# Three HIGH findings in the Debian 13 base that Debian will not fix there
# (marked no-dsa), so the weekly scan, which reports only findings with a
# fix (--ignore-unfixed), never shows them. Each is reachable only through
# something this image must not carry, so the image is held to not carrying
# it. Both targets, because `full` adds Debian packages on top of `runner`.
# - CVE-2026-119586 (libsqlite3-0): the flaw is in the sqlite3 command-line
#   program (its .recover command), not in the library.
# - CVE-2026-91094 (dpkg): the flaw is in dpkg-source, from dpkg-dev.
# - CVE-2026-146838 (glibc): needs a yi_US, CP1255 or CP1258 locale.
# cp125x_locale_reachable exits 0 when such a locale is installed or set,
# and also when `locale -a` cannot run, so a broken check never passes.
# The here-string, not a pipe into grep -q: under pipefail an early exit
# from grep could fail the pipe on a match.
step "unfixed base findings stay out of reach"
cp125x_locale_reachable() { local l; l="$(locale -a 2> /dev/null)" || return 0; grep -qiE 'yi_us|cp125[58]' <<<"$l" && return 0; case "${LANG:-}${LC_ALL:-}${LC_CTYPE:-}" in *[Yy][Ii]_[Uu][Ss]*|*[Cc][Pp]125[58]*) return 0 ;; esac; return 1; }
if command -v sqlite3 > /dev/null 2>&1; then bad "the sqlite3 program is in the image, so CVE-2026-119586 (libsqlite3-0) can be reached"; else ok "no sqlite3 program (CVE-2026-119586)"; fi
if command -v dpkg-source > /dev/null 2>&1; then bad "dpkg-source is in the image, so CVE-2026-91094 (dpkg) can be reached"; else ok "no dpkg-source (CVE-2026-91094)"; fi
# The packages too, by name, so a program installed outside PATH is not missed.
# dpkg-query exits non-zero for a package that is not installed, so first prove
# it can read the package database at all (dpkg is always installed); if it
# cannot, that is a failure, never an empty answer.
if [ "$(dpkg-query -W -f='${db:Status-Status}' dpkg 2> /dev/null || true)" != installed ]; then bad "dpkg-query cannot read the package database, so the package check below proves nothing"; fi
for pkg in sqlite3 dpkg-dev locales-all; do if [ "$(dpkg-query -W -f='${db:Status-Status}' "$pkg" 2> /dev/null || true)" = installed ]; then bad "the $pkg package is installed; see the three findings above"; else ok "no $pkg package"; fi; done
if cp125x_locale_reachable; then bad "a yi_US, CP1255 or CP1258 locale is installed or set, or locale -a cannot run, so CVE-2026-146838 (glibc) may be reachable"; else ok "no yi_US, CP1255 or CP1258 locale (CVE-2026-146838)"; fi

step "runner tools"
expect_version python3     "Python ${BASE_PYTHON_VERSION}"   python3 --version
expect_version terraform   "Terraform v${TERRAFORM_VERSION}" terraform version
expect_version kubeconform "v${KUBECONFORM_VERSION}"         kubeconform -v
expect_version helm        "Version:\"v${HELM_VERSION}\""     helm version
expect_version ansible     "core ${ANSIBLE_CORE_VERSION}"     ansible --version
# PyYAML in the ansible venv is PyPI's wheel (#1778). This is the only place
# that proves the wheel carries the libyaml C loader (the fast YAML parser):
# pip checks the file's SHA256, not what is in it. The image has no libyaml
# shared library, so a true __with_libyaml__ here also proves libyaml is
# compiled into the wheel. The version comes from the pyyaml line of
# ANSIBLE_CORE_DEPS, the same line the image was built from.
pyyaml_pin="$(printf '%s\n' "${ANSIBLE_CORE_DEPS}" | sed -n 's/^pyyaml==\([^ ]*\) .*$/\1/p')"
if [ -z "${pyyaml_pin}" ]; then
  bad "versions.env: ANSIBLE_CORE_DEPS has no pyyaml line to check the image against"
elif out="$(/opt/ansible/bin/python -c 'import yaml; print(yaml.__version__, yaml.__with_libyaml__, yaml.CSafeLoader.__name__)' 2>&1)"; then
  if [ "$out" = "${pyyaml_pin} True CSafeLoader" ]; then
    ok "PyYAML ${pyyaml_pin} with the libyaml C loader (PyPI's wheel)"
  else
    bad "PyYAML in /opt/ansible is not ${pyyaml_pin} with the libyaml C loader: ${out}"
  fi
else
  bad "PyYAML failed to import in /opt/ansible:"; printf '%s\n' "$out" | indent
fi

step "provider mirror (unpacked layout)"
mirror=/opt/terraform/mirror/registry.terraform.io
for entry in \
  "hashicorp/azurerm ${PROVIDER_AZURERM_VERSION}" \
  "hashicorp/azurerm ${PROVIDER_AZURERM_V4_VERSION}" \
  "azure/azapi ${PROVIDER_AZAPI_VERSION}" \
  "azure/alz ${PROVIDER_ALZ_VERSION}" \
  "hashicorp/random ${PROVIDER_RANDOM_VERSION}" \
  "azure/modtm ${PROVIDER_MODTM_VERSION}" \
  "hashicorp/time ${PROVIDER_TIME_VERSION}"; do
  provider="${entry% *}"; version="${entry#* }"
  dir="$mirror/$provider/$version/linux_amd64"
  if [ -d "$dir" ] && [ -n "$(find "$dir" -maxdepth 1 -type f -name "terraform-provider-${provider#*/}_v${version}*" -perm -u+x | head -n1)" ]; then
    ok "$provider $version"
  else
    bad "$provider $version is missing from the mirror at $dir"
  fi
done
zips="$(find /opt/terraform/mirror -name '*.zip' | wc -l)"
if [ "$zips" -eq 0 ]; then ok "no packed archives left in the mirror"; else bad "$zips zip(s) still in the mirror; init would extract them onto the tmpfs"; fi

# init_validate <label> <root dir>: init without a backend, then validate,
# both with the root's own data dir. A passing init must have symlinked every
# provider to the mirror (no copy) and downloaded no module (every source
# resolved to a directory that already exists).
init_validate() {
  local label="$1" root="$2" out data
  data="$root/.terraform"
  if out="$(cd "$root" && TF_DATA_DIR="$data" terraform init -backend=false -input=false -no-color 2>&1)"; then
    ok "terraform init -backend=false ($label)"
    grep -E '^- (Installing|Using) ' <<<"$out" | indent || true
  else
    bad "terraform init -backend=false ($label):"; printf '%s\n' "$out" | indent
    return
  fi
  # .terraform/providers/registry.terraform.io/<ns>/<name>/<version>/linux_amd64
  # is the symlink; a real directory at that depth is an extracted copy.
  local copied linked
  copied="$( (find "$data/providers" -mindepth 5 -maxdepth 5 -type d 2>/dev/null || true) | wc -l)"
  linked="$( (find "$data/providers" -mindepth 5 -maxdepth 5 -type l 2>/dev/null || true) | wc -l)"
  if [ "$copied" -eq 0 ] && [ "$linked" -gt 0 ]; then
    ok "every provider is a symlink to the mirror ($label, $linked linked)"
  else
    bad "$copied provider director(y/ies) copied instead of symlinked, $linked linked ($label):"
    (find "$data/providers" -mindepth 5 -maxdepth 5 2>/dev/null || true) | indent
  fi
  local downloaded
  downloaded="$( (find "$data/modules" -mindepth 1 -maxdepth 1 -type d 2>/dev/null || true) | wc -l)"
  if [ "$downloaded" -eq 0 ]; then
    ok "no module was downloaded or copied ($label)"
  else
    bad "$downloaded module director(y/ies) under .terraform/modules ($label):"
    (find "$data/modules" -mindepth 1 -maxdepth 1 -type d 2>/dev/null || true) | indent
  fi
  if out="$(cd "$root" && TF_DATA_DIR="$data" terraform validate -no-color 2>&1)"; then
    ok "terraform validate ($label)"
  else
    bad "terraform validate ($label):"; printf '%s\n' "$out" | indent
  fi
}

step "terraform init and validate with no network"
work=/tmp/run/smoke
rm -rf "$work" && mkdir -p "$work/providers-only" && cp -R "$here/smoke/providers-only/." "$work/providers-only/"
init_validate providers-only "$work/providers-only"

step "vendored AVM modules"
# The builder modules, read the way the Dockerfile's fetch stage reads them:
# every AVM_<KEY>_VERSION line in versions.env, which
# scripts/lab-image-avm-vendoring.test.mjs holds equal to the modules the
# Landing Zone Builder emits (frontend/src/lib/landingZone/avmVersions.js).
builders=()
while read -r key; do
  [ -n "$key" ] || continue
  version_var="AVM_${key}_VERSION"
  builders+=("avm-$(tr 'A-Z_' 'a-z-' <<<"$key")@${!version_var}")
done < <(sed -n 's/^AVM_\([A-Z0-9_]*\)_VERSION=.*$/\1/p' "$here/versions.env")
for builder in "${builders[@]}"; do
  if [ -f "/opt/avm/${builder}/main.tf" ]; then
    ok "/opt/avm/${builder} (builder module)"
  else
    bad "/opt/avm/${builder}/main.tf is missing: the builder emits it and the image must carry it"
  fi
done
if [ "${#builders[@]}" -gt 0 ]; then ok "${#builders[@]} builder modules vendored"; else bad "versions.env names no AVM_<KEY>_VERSION builder module"; fi

# Every child each builder module's tree calls, as AVM_CHILD_CALLS records it,
# is present, and every builder module has a record: this is the offline
# half of the build's own check that the record matches what Terraform
# resolved, so an image that lost a directory fails here, not in a job.
declare -A recorded=()
calls=0 missing=0
while read -r builder child; do
  [ -n "$builder" ] || continue
  recorded["$builder"]=$(( ${recorded["$builder"]:-0} + ${child:+1} + 0 ))
  [ -n "${child:-}" ] || continue
  calls=$((calls + 1))
  if [ ! -d "/opt/avm/$child" ]; then
    missing=$((missing + 1))
    bad "$builder calls $child, which is not vendored at /opt/avm/$child"
  fi
done < <(printf '%s\n' "$AVM_CHILD_CALLS" | sed '/^[[:space:]]*$/d')
if [ "$missing" -eq 0 ]; then ok "all $calls recorded calls resolve to a vendored directory"; fi
for builder in "${builders[@]}"; do
  if [ -n "${recorded[$builder]:-}" ]; then
    ok "$builder: ${recorded[$builder]} registry module(s) in its tree, recorded in AVM_CHILD_CALLS"
  else
    bad "$builder has no line in AVM_CHILD_CALLS"
  fi
done

# Every child vendor-avm.sh pinned is present and still hashes to its pin
# (the same coreutils pipeline versions.env documents), and nothing in
# /opt/avm still names a registry module in a file Terraform would load.
children=0
while read -r child pin; do
  [ -n "$child" ] || continue
  children=$((children + 1))
  dir="/opt/avm/$child"
  if [ ! -d "$dir" ]; then
    bad "pinned child $child is not vendored"
    continue
  fi
  actual="$(cd "$dir" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum | cut -d' ' -f1)"
  if [ "$actual" = "$pin" ]; then ok "$child matches its pin"; else bad "$child hashes $actual, versions.env pins $pin"; fi
done < <(printf '%s\n' "$AVM_CHILD_MODULES" | sed '/^[[:space:]]*$/d')
if [ "$children" -gt 0 ]; then ok "$children vendored child modules pinned"; else bad "AVM_CHILD_MODULES is empty"; fi
# One generated root per builder module, calling it by a RELATIVE path (an
# absolute path is a file:// source Terraform copies onto the tmpfs) with the
# inputs it requires and nothing else. "no module was downloaded" on each is
# the proof that no registry source survived the rewrite: a grep for
# `source = "Azure/..."` would also match the worked example in avm-ptn-alz's
# variables.tf, which Terraform never loads as a module block.
#
# The inputs are not listed here. They are the lines of the module's block in
# smoke/terraform-validate-payload/main.tf, read by smoke/module-inputs.py,
# so the payload is the one list of what each vendored release requires. The
# weekly update adds a newly required input to that block
# (AVM_REQUIRED_INPUTS in frontend/src/lib/landingZone/avmVersions.js), and
# this root then passes it too. A second list here went stale: connectivity
# 0.18.2 made `location` required, the payload gained it, and this root
# failed the image build (#2005). A builder module with no block in the
# payload fails here by name, and scripts/lab-image-avm-vendoring.test.mjs
# fails on it before the image is built.
payload_tf="$here/smoke/terraform-validate-payload/main.tf"
avm_root() {
  local builder="$1" root="$work/$1" rel inputs
  mkdir -p "$root"
  rel="$(python3 -c 'import os,sys; print(os.path.relpath(sys.argv[1], sys.argv[2]))' "/opt/avm/${builder}" "$root")"
  if ! inputs="$(python3 "$here/smoke/module-inputs.py" "$payload_tf" "${builder%@*}" 2>&1)"; then
    bad "no inputs for ${builder%@*} from smoke/terraform-validate-payload/main.tf:"; printf '%s\n' "$inputs" | indent
    return 0
  fi
  {
    printf 'module "m" {\n  source = "%s"\n' "$rel"
    if [ -n "$inputs" ]; then printf '%s\n' "$inputs"; fi
    printf '}\n'
  } > "$root/main.tf"
  init_validate "${builder%@*}" "$root"
}
for builder in "${builders[@]}"; do
  avm_root "$builder"
done

# The three capability commands (bin/), each against the payload it would
# receive from the agent, with HCW_WORKSPACE pointing at the fixture instead
# of /workspace (which is this directory) and HCW_RUN_DIR under /tmp/run. The
# fixture calls each builder module once by registry source
# (scripts/lab-image-avm-vendoring.test.mjs holds it to that), so every block
# must be rewritten and none left for a registry the job cannot reach.
step "capability commands with no network"
tfv="$work/terraform-validate"
if out="$(HCW_WORKSPACE="$here/smoke/terraform-validate-payload" HCW_RUN_DIR="$tfv" hcw-terraform-validate 2>&1)"; then
  rewrote="$(grep -c '^  rewrote ' <<<"$out" || true)"
  left="$(grep -c '^  left ' <<<"$out" || true)"
  if grep -q 'Success! The configuration is valid.' <<<"$out" && [ "$rewrote" -eq "${#builders[@]}" ] && [ "$left" -eq 0 ]; then
    ok "hcw-terraform-validate rewrote ${rewrote} registry sources, one per builder module, and validated the builder-shaped payload"
    grep '^  rewrote ' <<<"$out" | indent
  else
    bad "hcw-terraform-validate exited 0 but did not report ${#builders[@]} rewrites, no module left and a valid configuration:"; printf '%s\n' "$out" | indent
  fi
else
  bad "hcw-terraform-validate (builder-shaped payload):"; printf '%s\n' "$out" | indent
fi
if out="$(HCW_WORKSPACE="$here/smoke/helm-payload" hcw-helm-template 2>&1)"; then
  if grep -q '^kind: Deployment' <<<"$out" && grep -q 'name: hcw-hcw-smoke' <<<"$out"; then
    ok "hcw-helm-template rendered smoke/helm-payload/hcw-smoke"
  else
    bad "hcw-helm-template exited 0 without the expected Deployment:"; printf '%s\n' "$out" | indent
  fi
else
  bad "hcw-helm-template:"; printf '%s\n' "$out" | indent
fi
if out="$(HCW_WORKSPACE="$here/smoke/kubeconform-payload/valid" hcw-kubeconform 2>&1)"; then
  if grep -q 'Valid: 2, Invalid: 0, Errors: 0' <<<"$out"; then ok "hcw-kubeconform accepts the valid manifests"; else bad "hcw-kubeconform summary unexpected:"; printf '%s\n' "$out" | indent; fi
else
  bad "hcw-kubeconform (valid):"; printf '%s\n' "$out" | indent
fi
if out="$(HCW_WORKSPACE="$here/smoke/kubeconform-payload/invalid" hcw-kubeconform 2>&1)"; then
  bad "hcw-kubeconform accepted an invalid manifest:"; printf '%s\n' "$out" | indent
else
  if grep -q "'replicaz' not allowed" <<<"$out"; then ok "hcw-kubeconform rejects the unknown field under -strict"; else bad "hcw-kubeconform failed for another reason:"; printf '%s\n' "$out" | indent; fi
fi
schemas="$(find /opt/kubeconform/schemas -mindepth 1 -maxdepth 1 -type d -name "${KUBERNETES_JSON_SCHEMA_DIR}" | wc -l)"
if [ "$schemas" -eq 1 ]; then ok "/opt/kubeconform/schemas/${KUBERNETES_JSON_SCHEMA_DIR}"; else bad "/opt/kubeconform/schemas/${KUBERNETES_JSON_SCHEMA_DIR} is missing"; fi

if [ "$target" = full ]; then
  step "full tools"
  expect_version az      "\"azure-cli\": \"${AZURE_CLI_VERSION}\""     az version --output json
  # The packages versions.env replaces inside the Azure CLI's own Python
  # (AZURE_CLI_PYTHON_OVERRIDES, which may be empty or absent): each must be
  # the version listed, and the libraries the CLI signs in and talks HTTP
  # with must still import and work on them.
  while read -r spec _; do
    [ -n "$spec" ] || continue
    name="${spec%%==*}"; want="${spec#*==}"
    have="$(/opt/az/bin/python3 -I -c 'import importlib.metadata,sys; print(importlib.metadata.version(sys.argv[1]))' "$name" 2>&1 || true)"
    if [ "$have" = "$want" ]; then ok "Azure CLI's Python has $name $have"; else bad "Azure CLI's Python has $name '$have', expected $want"; fi
  done <<<"${AZURE_CLI_PYTHON_OVERRIDES-}"
  if out="$(/opt/az/bin/python3 -I -c 'import certifi, jwt, msal, requests, urllib3, azure.core, azure.cli.core' 2>&1)"; then
    ok "Azure CLI's Python imports certifi, jwt, msal, requests, urllib3, azure.core and azure.cli.core"
  else
    bad "Azure CLI's Python failed an import:"; printf '%s\n' "$out" | indent
  fi
  # With no network: msal signs a certificate sign-in assertion the two ways
  # it does for a service principal (RS256 with an x5t header, PS256 with
  # x5t#S256) through PyJWT and cryptography, PyJWT reads a tenant id out of
  # a token the way the CLI does, and requests and urllib3 each fetch a page
  # from a server on 127.0.0.1. The key is made here and thrown away.
  if out="$(/opt/az/bin/python3 -I -c 'import hashlib, http.server, threading
import jwt, requests, urllib3
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from msal.oauth2cli.assertion import JwtAssertionCreator
tid = "00000000-0000-0000-0000-000000000001"
key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
der = key.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
for alg, thumb, header in (("RS256", {"sha1_thumbprint": hashlib.sha1(der).hexdigest()}, "x5t"), ("PS256", {"sha256_thumbprint": hashlib.sha256(der).hexdigest()}, "x5t#S256")):
    signed = JwtAssertionCreator(key, algorithm=alg, **thumb).create_normal_assertion(audience="https://login.invalid/token", issuer=tid)
    assert jwt.decode(signed, key.public_key(), algorithms=[alg], audience="https://login.invalid/token")["iss"] == tid, alg
    assert header in jwt.get_unverified_header(signed), alg
token = jwt.encode({"tid": tid}, key, algorithm="RS256")
assert jwt.decode(token, algorithms=["RS256"], options={"verify_signature": False})["tid"] == tid
class Page(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200); self.send_header("Content-Length", "2"); self.end_headers(); self.wfile.write(b"ok")
    def log_message(self, *args):
        pass
server = http.server.HTTPServer(("127.0.0.1", 0), Page)
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{server.server_port}/"
session = requests.Session(); session.trust_env = False
assert session.get(url, timeout=5).text == "ok"
assert urllib3.PoolManager().request("GET", url, timeout=5).data == b"ok"
server.shutdown()' 2>&1)"; then
    ok "Azure CLI's Python signs RS256 and PS256 sign-in assertions with msal, decodes a token's tid with PyJWT, and fetches over requests and urllib3 on 127.0.0.1"
  else
    bad "Azure CLI's Python failed a sign-in or HTTP check:"; printf '%s\n' "$out" | indent
  fi
  expect_version kubectl "Client Version: v${KUBECTL_VERSION}"          kubectl version --client
  expect_version jq      "jq-"                                           jq --version

  # git and curl are built from source in the Dockerfile's toolbuild stage,
  # not installed from Debian. Each must be exactly the version versions.env
  # pins, both must load the libcurl that stage built (in /usr/local/lib)
  # rather than any other, git's https helper must be there, and none of the
  # Debian packages they replace may be installed. The first lines are read
  # with a here-string, not a pipe into head, so pipefail cannot trip on them.
  step "git and curl (built from source)"
  if out="$(git --version 2>&1)"; then
    if [ "$out" = "git version ${GIT_VERSION}" ]; then ok "$out"; else bad "git reports '$out', versions.env pins ${GIT_VERSION}"; fi
  else
    bad "git failed to run:"; printf '%s\n' "$out" | indent
  fi
  if out="$(curl --version 2>&1)"; then
    first="$(head -n1 <<<"$out")"
    case "$first" in
      "curl ${CURL_VERSION} ("*" libcurl/${CURL_VERSION} "*) ok "$first" ;;
      *) bad "curl reports '$first', versions.env pins curl and libcurl ${CURL_VERSION}" ;;
    esac
    # Exactly the protocols the toolbuild stage keeps: a new one here means
    # a configure switch was lost, a missing one that https broke.
    protocols="$(sed -n 's/^Protocols: //p' <<<"$out")"
    if [ "$protocols" = "file http https ws wss" ]; then ok "curl speaks exactly: $protocols"; else bad "curl lists protocols '$protocols', not 'file http https ws wss'"; fi
  else
    bad "curl failed to run:"; printf '%s\n' "$out" | indent
  fi
  remote_https="$(git --exec-path 2>/dev/null || true)/git-remote-https"
  if [ -x "$remote_https" ]; then ok "git's https helper is at $remote_https"; else bad "git has no https helper at $remote_https"; fi
  # The helper must also run. With no network, an https address on a port
  # nothing listens on must fail inside the helper with a connection error;
  # a missing or broken helper fails earlier, with "not a git command" or
  # "remote helper". No proxy is used, and timeout stops a hang.
  rc=0; out="$(NO_PROXY='*' no_proxy='*' GIT_TERMINAL_PROMPT=0 timeout 20 git -c http.proxy= ls-remote https://127.0.0.1:1/x 2>&1)" || rc=$?
  if [ "$rc" -eq 128 ] && grep -qF "unable to access 'https://127.0.0.1:1/x/'" <<<"$out" && ! grep -qiE 'remote helper|not a git command' <<<"$out"; then
    ok "git's https helper runs (refused connection, as expected with nothing listening)"
  else
    bad "git ls-remote over https did not fail the expected way (exit $rc):"; printf '%s\n' "$out" | indent
  fi
  for prog in "$(command -v curl || echo curl)" "$remote_https"; do
    lib="$(ldd "$prog" 2>&1 | sed -n 's/^[[:space:]]*libcurl\.so\.4 => \([^ ]*\) .*$/\1/p')"
    if [ "$lib" = /usr/local/lib/libcurl.so.4 ]; then ok "$prog loads /usr/local/lib/libcurl.so.4"; else bad "$prog loads libcurl from '${lib:-nowhere}', not /usr/local/lib/libcurl.so.4"; fi
  done
  # The same guard as the package check near the top: dpkg-query exits
  # non-zero for a package that is not installed, so first prove it can read
  # the package database at all, or "not installed" would prove nothing.
  if [ "$(dpkg-query -W -f='${db:Status-Status}' dpkg 2> /dev/null || true)" != installed ]; then
    bad "dpkg-query cannot read the package database, so the Debian git and curl check below proves nothing"
  fi
  for pkg in curl git git-man libcurl3t64-gnutls libcurl4t64 libexpat1 liberror-perl perl; do
    if [ "$(dpkg-query -W -f='${db:Status-Status}' "$pkg" 2> /dev/null || true)" = installed ]; then bad "the Debian package $pkg is installed"; else ok "no Debian $pkg package"; fi
  done
  # A repository made and committed to with no network, as a learner's first
  # steps would be. HOME is /tmp/home (writable); the identity is set for
  # this one command only.
  gitwork=/tmp/run/smoke-git
  rm -rf "$gitwork"
  if out="$(git init -q "$gitwork" 2>&1 \
      && printf 'hello\n' > "$gitwork/README" \
      && git -C "$gitwork" add README 2>&1 \
      && git -C "$gitwork" -c user.name=smoke -c user.email=smoke@example.invalid commit -q -m smoke 2>&1 \
      && git -C "$gitwork" log --format=%s 2>&1)" && [ "$out" = smoke ]; then
    ok "git init, add and commit work with no network"
  else
    bad "git init, add or commit failed:"; printf '%s\n' "$out" | indent
  fi
  rm -rf "$gitwork"

  for pkg in ca-certificates libatomic1 procps; do
    if dpkg-query -W -f='${Status}' "$pkg" 2>/dev/null | grep -q 'install ok installed'; then
      ok "code-server prerequisite $pkg"
    else
      bad "code-server prerequisite $pkg is not installed"
    fi
  done
  # Coder runs the startup script, code-server and the terminal through the
  # user's passwd shell (#693); uid 65534 must therefore have one, and a home
  # it can write to. The runner target keeps nologin and is not checked here.
  entry="$(getent passwd 65534 || true)"
  case "$entry" in
    *:/bin/bash) ok "uid 65534 has /bin/bash as its shell ($entry)" ;;
    *) bad "uid 65534's passwd shell is not /bin/bash: ${entry:-no entry}" ;;
  esac
  case "$entry" in
    *:/tmp/home:*) ok "uid 65534's home is /tmp/home" ;;
    *) bad "uid 65534's home is not /tmp/home: ${entry:-no entry}" ;;
  esac
  if [ "$HOME" = /tmp/home ] && (: > /tmp/home/.smoke-write-probe) 2>/dev/null; then
    rm -f /tmp/home/.smoke-write-probe
    ok "HOME=/tmp/home exists and is writable"
  else
    bad "HOME is '$HOME' or /tmp/home is not writable"
  fi

  step "per-lab bootloaders"
  boot_root="/tmp/home/smoke-boot"
  rm -rf "$boot_root"
  for lab_id in \
    landing-zone-builder-output \
    terraform-validate-walkthrough \
    ansible-syntax-check-walkthrough \
    wsl-containers-walkthrough \
    defender-wsl-plugin-walkthrough \
    aws-transit-gateway-walkthrough \
    gcp-shared-vpc-walkthrough \
    vmware-hcx-migration-walkthrough \
    docker-sandbox-agent-walkthrough \
    kubernetes-manifest-check-walkthrough \
    migration-assessment \
    network-assessment \
    cloud-assessment; do
    if [ -x "/usr/local/libexec/hcw-boot/${lab_id}.sh" ] && HCW_BOOT_OFFLINE=1 /usr/local/libexec/hcw-boot/hcw-boot "$lab_id" "$boot_root"; then
      ok "hcw-boot $lab_id"
    else
      bad "hcw-boot $lab_id failed"
    fi
  done
  rm -rf "$boot_root"
fi

printf '\n'
if [ "$fail" -ne 0 ]; then
  echo "smoke: FAILED ($target)"
  exit 1
fi
echo "smoke: passed ($target)"

