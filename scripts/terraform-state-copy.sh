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
# serial, resource and output counts.
#
# How the azurerm backend behaves, read in Terraform 1.17.1's source
# (internal/backend/remote-state/azure/backend_state.go and
# internal/command/state_push.go), because the checks below depend on it:
# - when the blob does not exist yet, `init` writes an EMPTY state there,
#   with a new random lineage and serial 1. So "the account has no state"
#   means "no resources and no outputs", never "no lineage".
# - `state push` overwrites an empty state whatever its lineage, refuses
#   another lineage or a lower serial otherwise, and the backend then saves
#   the pushed state with its serial raised by one. So the read-back is
#   compared on lineage, resources and outputs, and its serial must be at
#   least the source's.
set -euo pipefail

root="${1:?usage: terraform-state-copy.sh <root> <dir>}"
dir="${2:?usage: terraform-state-copy.sh <root> <dir>}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

case "$root" in
  infra) workspace='hcw-azure' ;;
  infra-lab) workspace='hcw-lab' ;;
  *) echo "unknown root: $root" >&2; exit 2 ;;
esac
for name in TF_TOKEN_app_terraform_io TF_ARM_CLIENT_ID TF_ARM_TENANT_ID; do
  if [ -z "${!name:-}" ]; then
    echo "Missing: $name. docs/runbooks/terraform-github-cutover.md says where each comes from." >&2
    exit 1
  fi
done
# A value pasted into a secret's box can carry a line ending; the id must not.
TF_ARM_CLIENT_ID="${TF_ARM_CLIENT_ID//[$'\r\n']/}"
TF_ARM_TENANT_ID="${TF_ARM_TENANT_ID//[$'\r\n']/}"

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
  jq -r '"lineage \(.lineage // "none"), serial \(.serial // "none"), \((.resources // []) | length) resources, \((.outputs // {}) | length) outputs, written by Terraform \(.terraform_version // "unknown")"' "$1"
}
is_empty() {
  jq -e '((.resources // []) | length) == 0 and ((.outputs // {}) | length) == 0' "$1" > /dev/null 2>&1
}
# The resources and outputs, as one stable digest.
content() {
  jq -S -c '{resources: (.resources // []), outputs: (.outputs // {})}' "$1" | sha256sum
}

quiet() {
  local log="$1"; shift
  if ! "$@" > "$log" 2>&1; then
    bash "$here/terraform-github.sh" errors "$log"
    return 1
  fi
}

echo "1. Checking that the HCP Terraform workspace ${workspace} is locked"
# Locked means no run can change the state behind the copy. The answer is
# the workspace's settings, not its state; only .locked is read from it.
# The token goes to curl in a file, so it never appears in the process list.
printf 'Authorization: Bearer %s\n' "$TF_TOKEN_app_terraform_io" > "$dir/auth-header"
if ! curl -fsS --max-time 30 -H @"$dir/auth-header" \
  -H 'Content-Type: application/vnd.api+json' \
  "https://app.terraform.io/api/v2/organizations/hcw/workspaces/${workspace}" > "$dir/workspace.json" 2> "$dir/curl.log"; then
  echo "Could not read the ${workspace} workspace from HCP Terraform (is it reachable, and can TFC_TOKEN read it?). Nothing was copied." >&2
  exit 1
fi
if ! jq -e '.data.attributes.locked == true' "$dir/workspace.json" > /dev/null 2>&1; then
  echo "The ${workspace} workspace is not locked. Lock it in HCP Terraform first (runbook, section 3), then run this again. Nothing was copied." >&2
  exit 1
fi
echo '   Locked.'

echo "2. Reading the ${root} state from HCP Terraform"
rm -f "${root}/backend_override.tf"
quiet "$dir/init-cloud.log" terraform -chdir="$root" init -input=false -no-color
bash "$here/terraform-github.sh" pull "$root" "$dir/source.tfstate" "$dir/pull-source.log"
if ! jq -e '.lineage and (.serial | type == "number")' "$dir/source.tfstate" > /dev/null 2>&1; then
  echo 'What HCP Terraform returned is not a state with a lineage and a serial. Nothing was written.' >&2
  exit 1
fi
echo "   HCP Terraform: $(describe "$dir/source.tfstate")"
if ! jq -e '[(.resources // [])[] | select(.mode == "managed") | (.instances // []) | length] | add // 0 | . > 0' "$dir/source.tfstate" > /dev/null; then
  echo 'The HCP Terraform state has no managed resources (data sources do not count). That is not the estate; check the workspace. Nothing was written.' >&2
  exit 1
fi

echo "3. Pointing ${root} at the state account"
export ARM_CLIENT_ID="$TF_ARM_CLIENT_ID" ARM_TENANT_ID="$TF_ARM_TENANT_ID" ARM_USE_OIDC=true ARM_USE_AZUREAD=true
bash "$here/terraform-github.sh" backend "$root"
# -reconfigure: start from the override's backend without offering to move
# anything; the move is the explicit push below.
quiet "$dir/init-azure.log" terraform -chdir="$root" init -input=false -no-color -reconfigure

bash "$here/terraform-github.sh" pull "$root" "$dir/before.tfstate" "$dir/pull-before.log"
if is_empty "$dir/before.tfstate"; then
  echo '   The account has no state for this root yet (only the empty one Terraform makes).'
else
  echo "   Already in the account: $(describe "$dir/before.tfstate")"
  if [ "$(jq -r .lineage "$dir/before.tfstate")" != "$(jq -r .lineage "$dir/source.tfstate")" ]; then
    echo 'The account holds a different state (another lineage). Nothing was written. Check the root and the blob before going on.' >&2
    exit 1
  fi
  if [ "$(jq -r .serial "$dir/before.tfstate")" -ge "$(jq -r .serial "$dir/source.tfstate")" ] \
    && [ "$(content "$dir/before.tfstate")" = "$(content "$dir/source.tfstate")" ]; then
    echo "Already copied: the ${root} state in the account holds the same resources and outputs as HCP Terraform's. Nothing was written."
    exit 0
  fi
  # Same lineage, a serial at least the source's, other content: the
  # account has moved on from HCP Terraform (a partial or manual copy, or a
  # run since). Push would refuse only a lower serial, so refuse here too.
  if [ "$(jq -r .serial "$dir/before.tfstate")" -ge "$(jq -r .serial "$dir/source.tfstate")" ]; then
    echo "The account holds this state at serial $(jq -r .serial "$dir/before.tfstate"), not older than HCP Terraform's, with other resources or outputs. Nothing was written; tell the session before going on." >&2
    exit 1
  fi
fi

echo '4. Writing it'
# No -force: push refuses another lineage or a lower serial over a state
# that is not empty.
quiet "$dir/push.log" terraform -chdir="$root" state push "$dir/source.tfstate"

echo '5. Reading it back'
bash "$here/terraform-github.sh" pull "$root" "$dir/after.tfstate" "$dir/pull-after.log"
echo "   State account: $(describe "$dir/after.tfstate")"
if [ "$(jq -r .lineage "$dir/after.tfstate")" != "$(jq -r .lineage "$dir/source.tfstate")" ] \
  || [ "$(jq -r .serial "$dir/after.tfstate")" -lt "$(jq -r .serial "$dir/source.tfstate")" ]; then
  echo "The copy's lineage or serial does not match HCP Terraform's. Do not switch over; tell the session." >&2
  exit 1
fi
if [ "$(content "$dir/after.tfstate")" != "$(content "$dir/source.tfstate")" ]; then
  echo "The copy's resources or outputs differ from HCP Terraform's. Do not switch over; tell the session." >&2
  exit 1
fi
echo "Copied: the ${root} state in the account matches HCP Terraform's (same lineage, resources and outputs)."
