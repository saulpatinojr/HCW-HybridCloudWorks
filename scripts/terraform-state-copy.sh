#!/usr/bin/env bash
# Copy one Terraform root's state from HCP Terraform to the Azure Storage
# account (ADR 0048, #2171). Run by .github/workflows/terraform-state-copy.yml;
# the header there says when and why.
#
#   terraform-state-copy.sh <root> <dir>
#
# <root> is infra or infra-lab; <dir> an absolute path in the runner's
# temporary folder. Needs TF_TOKEN_app_terraform_io (read access to the HCP
# Terraform workspace), TF_ARM_CLIENT_ID and TF_ARM_TENANT_ID (the Terraform
# identity, for the state account).
#
# The state holds secrets in plain text. It is kept in <dir> (mode 700), never
# printed and deleted on exit, whatever happens. What is printed: lineage,
# serial, resource count.
set -euo pipefail

root="${1:?usage: terraform-state-copy.sh <root> <dir>}"
dir="${2:?usage: terraform-state-copy.sh <root> <dir>}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

case "$root" in infra | infra-lab) ;; *) echo "unknown root: $root" >&2; exit 2 ;; esac
for name in TF_TOKEN_app_terraform_io TF_ARM_CLIENT_ID TF_ARM_TENANT_ID; do
  if [ -z "${!name:-}" ]; then
    echo "Missing: $name. docs/runbooks/terraform-github-cutover.md says where each comes from." >&2
    exit 1
  fi
done

umask 077
mkdir -p "$dir"
chmod 700 "$dir"
cleanup() {
  rm -rf "$dir"
  rm -f "${root}/backend_override.tf"
}
trap cleanup EXIT

# Only the parts of a state that say which state it is.
describe() {
  jq -r '"lineage \(.lineage // "none"), serial \(.serial // "none"), \((.resources // []) | length) resources, written by Terraform \(.terraform_version // "unknown")"' "$1"
}

quiet() {
  local log="$1"; shift
  if ! "$@" > "$log" 2>&1; then
    grep -E '^(│ )?(Error: |  on [^ ]+ line [0-9]+)' "$log" | sed -E 's/^│ //' || echo '(no Error: line; the log is not printed because it may hold state values)'
    return 1
  fi
}

echo "1. Reading the ${root} state from HCP Terraform"
rm -f "${root}/backend_override.tf"
quiet "$dir/init-cloud.log" terraform -chdir="$root" init -input=false -no-color
terraform -chdir="$root" state pull > "$dir/source.tfstate"
if ! jq -e '.lineage and (.serial | type == "number")' "$dir/source.tfstate" > /dev/null; then
  echo 'What HCP Terraform returned is not a state with a lineage and a serial. Nothing was written.' >&2
  exit 1
fi
echo "   HCP Terraform: $(describe "$dir/source.tfstate")"

echo "2. Pointing ${root} at the state account"
export ARM_CLIENT_ID="$TF_ARM_CLIENT_ID" ARM_TENANT_ID="$TF_ARM_TENANT_ID" ARM_USE_OIDC=true ARM_USE_AZUREAD=true
bash "$here/terraform-github.sh" backend "$root"
# -reconfigure: start from the override's backend without offering to move
# anything; the move is the explicit push below.
quiet "$dir/init-azure.log" terraform -chdir="$root" init -input=false -no-color -reconfigure

terraform -chdir="$root" state pull > "$dir/before.tfstate" || true
if jq -e '.lineage' "$dir/before.tfstate" > /dev/null 2>&1; then
  echo "   Already in the account: $(describe "$dir/before.tfstate")"
  if [ "$(jq -r .lineage "$dir/before.tfstate")" != "$(jq -r .lineage "$dir/source.tfstate")" ]; then
    echo 'The account holds a different state (another lineage). Nothing was written. Check the root and the blob before going on.' >&2
    exit 1
  fi
else
  echo '   The account has no state for this root yet.'
fi

echo '3. Writing it'
# No -force: push refuses a different lineage or a lower serial.
quiet "$dir/push.log" terraform -chdir="$root" state push "$dir/source.tfstate"

echo '4. Reading it back'
terraform -chdir="$root" state pull > "$dir/after.tfstate"
echo "   State account: $(describe "$dir/after.tfstate")"
for field in lineage serial; do
  if [ "$(jq -r ".$field" "$dir/after.tfstate")" != "$(jq -r ".$field" "$dir/source.tfstate")" ]; then
    echo "The copy's $field differs from HCP Terraform's. Do not switch over; tell the session." >&2
    exit 1
  fi
done
if [ "$(jq -S -c .resources "$dir/after.tfstate" | sha256sum)" != "$(jq -S -c .resources "$dir/source.tfstate" | sha256sum)" ]; then
  echo "The copy's resources differ from HCP Terraform's. Do not switch over; tell the session." >&2
  exit 1
fi
echo "Copied: the ${root} state in the account matches HCP Terraform's (same lineage, serial and resources)."
