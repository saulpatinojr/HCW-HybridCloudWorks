#!/usr/bin/env bash
# Terraform from GitHub Actions, with its state in Azure Storage (ADR 0048,
# #2171). The steps the workflows share, kept in one place so the plan job,
# the apply job and the state copy cannot drift apart.
#
#   terraform-github.sh inputs <root>         hand <root>'s inputs to Terraform
#                                             through $GITHUB_ENV
#   terraform-github.sh backend <root>        point <root> at its state blob
#   terraform-github.sh plan <root> <dir>     init, plan to <dir>/tfplan and
#                                             <dir>/plan.json, print nothing of
#                                             the plan itself
#   terraform-github.sh apply <root> <dir>    apply <dir>/tfplan, quietly
#   terraform-github.sh errors <log>          print a Terraform log's Error:
#                                             lines, ids and addresses masked
#   terraform-github.sh pull <root> <file> <log>
#                                             read the state into <file>, or
#                                             stop with masked Error: lines
#
# <root> is `infra` or `infra-lab`; <dir> is an absolute path (the runner's
# temporary folder), because Terraform runs with -chdir=<root>. Run from the
# repository root.
#
# THIS REPOSITORY IS PUBLIC, AND SO ARE ITS RUN LOGS. Terraform's own plan and
# apply output prints every value that is not marked sensitive, which is how
# HCP Terraform showed it behind a sign-in. So the output goes to a file in
# the runner's temporary folder and only its `Error:` lines (and the location
# lines under them) are printed. The plan is published as addresses and
# actions only (terraform-plan-fingerprint.mjs), and, for `infra`, as the
# masked report of assert-expected-plan.mjs.
set -euo pipefail

STATE_ACCOUNT='stplattfstateprodcus01'
STATE_CONTAINER='tfstate'

state_key() {
  case "$1" in
    infra) echo 'hcw-azure.tfstate' ;;
    infra-lab) echo 'hcw-lab.tfstate' ;;
    *) echo "unknown root: $1 (expected infra or infra-lab)" >&2; return 2 ;;
  esac
}

# Terraform reads a file named *_override.tf after the others and, for the
# `terraform` block, takes its backend in place of the `cloud` block in
# backend.tf (checked with Terraform 1.17.1 on 2026-12-11). Until the cutover
# pull request changes backend.tf, this is how the GitHub runs reach the
# state account while HCP Terraform stays the default everywhere else.
# The file is written at run time and never committed.
write_backend() {
  local root="$1" key
  key="$(state_key "$root")"
  cat > "${root}/backend_override.tf" <<EOF
# Written by scripts/terraform-github.sh at run time. Not committed.
terraform {
  backend "azurerm" {
    storage_account_name = "${STATE_ACCOUNT}"
    container_name       = "${STATE_CONTAINER}"
    key                  = "${key}"
    use_oidc             = true
    use_azuread_auth     = true
  }
}
EOF
}

# Print only what is safe to print from a Terraform log: the Error: lines
# and the "on <file> line <n>" lines that place them. An Error: line can
# still quote a value (a resource id holds the subscription id, a for_each
# key can be an object id or an email address), so GUIDs and email
# addresses are masked the way scripts/lib/plan-report.mjs masks them.
print_errors() {
  local lines
  lines="$(grep -E '^(│ )?(Error: |  on [^ ]+ line [0-9]+)' "$1" | sed -E 's/^│ //')" || true
  if [ -z "$lines" ]; then
    echo "(no Error: line; the full log is not printed because it may hold values)"
    return 0
  fi
  printf '%s\n' "$lines" | sed -E \
    -e 's/[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}/<guid>/g' \
    -e 's/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/<email>/g'
}

# Read <root>'s state into <file>. A failed read (sign-in, network, a held
# lease) stops here with its Error: lines masked, rather than being taken
# for "no state".
pull_state() {
  local root="$1" file="$2" log="$3"
  if ! terraform -chdir="$root" state pull > "$file" 2> "$log"; then
    print_errors "$log"
    echo "Could not read the ${root} state; nothing was changed." >&2
    return 1
  fi
}

# Hand this root's inputs to Terraform. The workflow passes every GitHub
# environment secret and variable the two roots use under the names below
# (never as TF_VAR_ names, so one root's token can never reach the other's
# variable of the same name), and this writes the ones for <root> into
# $GITHUB_ENV as TF_VAR_<name>. A secret written there stays masked in the
# log. An empty optional input is left out, so the variable's default in
# variables.tf applies, as it did in HCP Terraform. The non-secret inputs
# arrive as one JSON object per root (TF_AZURE_TFVARS_JSON,
# TF_LAB_TFVARS_JSON) and become <root>/github.auto.tfvars.json.
load_inputs() {
  local root="$1" missing=() pair name source value
  local -a required optional
  case "$root" in
    infra)
      required=(subscription_app=TF_AZURE_SUBSCRIPTION_APP subscription_mgmt=TF_AZURE_SUBSCRIPTION_MGMT
        subscription_conn=TF_AZURE_SUBSCRIPTION_CONN entra_tenant_id=TF_ARM_TENANT_ID
        cloudflare_api_token=TF_AZURE_CLOUDFLARE_API_TOKEN budget_alert_email=TF_AZURE_BUDGET_ALERT_EMAIL)
      optional=(cloudflare_origin_secret=TF_AZURE_CLOUDFLARE_ORIGIN_SECRET)
      tfvars="${TF_AZURE_TFVARS_JSON:-}"
      ;;
    infra-lab)
      required=(hostinger_api_token=TF_LAB_HOSTINGER_API_TOKEN cloudflare_api_token=TF_LAB_CLOUDFLARE_API_TOKEN)
      optional=()
      tfvars="${TF_LAB_TFVARS_JSON:-}"
      ;;
    *) state_key "$root"; return 2 ;;
  esac
  # A value pasted into a secret's box can carry a line ending; an id must not.
  TF_ARM_CLIENT_ID="${TF_ARM_CLIENT_ID:-}"; TF_ARM_CLIENT_ID="${TF_ARM_CLIENT_ID//[$'\r\n']/}"
  TF_ARM_TENANT_ID="${TF_ARM_TENANT_ID:-}"; TF_ARM_TENANT_ID="${TF_ARM_TENANT_ID//[$'\r\n']/}"
  for source in TF_ARM_CLIENT_ID TF_ARM_TENANT_ID; do
    [ -n "${!source:-}" ] || missing+=("$source")
  done
  for pair in "${required[@]}"; do
    source="${pair#*=}"
    [ -n "${!source:-}" ] || missing+=("$source")
  done
  if [ "${#missing[@]}" -gt 0 ]; then
    echo "Missing in this GitHub environment: ${missing[*]}. docs/runbooks/terraform-github-cutover.md lists each one and where it comes from." >&2
    return 1
  fi
  if [ -z "$tfvars" ] || ! printf '%s' "$tfvars" | jq -e 'type == "object"' > /dev/null 2>&1; then
    echo "The ${root} inputs variable is missing or is not a JSON object (TF_AZURE_TFVARS_JSON for infra, TF_LAB_TFVARS_JSON for infra-lab)." >&2
    return 1
  fi
  # A *.auto.tfvars.json file outranks TF_VAR_ values, so a key there that
  # names one of the secret inputs would quietly replace the secret. Refuse.
  local names clash
  names="$(for pair in "${required[@]}" "${optional[@]}"; do printf '%s\n' "${pair%%=*}"; done | jq -R . | jq -s .)"
  clash="$(printf '%s' "$tfvars" | jq -r --argjson names "$names" '[keys[] | select(. as $k | $names | index($k))] | join(" ")')"
  if [ -n "$clash" ]; then
    echo "The ${root} inputs variable sets ${clash}, which must come from its secret instead. Remove it from the JSON; nothing was loaded." >&2
    return 1
  fi
  printf '%s' "$tfvars" > "${root}/github.auto.tfvars.json"
  {
    echo "ARM_CLIENT_ID=${TF_ARM_CLIENT_ID}"
    echo "ARM_TENANT_ID=${TF_ARM_TENANT_ID}"
    echo 'ARM_USE_OIDC=true'
    echo 'ARM_USE_AZUREAD=true'
    # The default subscription for a provider block that names none, as
    # HCP Terraform's ARM_SUBSCRIPTION_ID was (set-tfc-variables.ps1).
    if [ "$root" = infra ]; then echo "ARM_SUBSCRIPTION_ID=${TF_AZURE_SUBSCRIPTION_APP}"; fi
    for pair in "${required[@]}" "${optional[@]}"; do
      name="${pair%%=*}"
      source="${pair#*=}"
      value="${!source:-}"
      [ -n "$value" ] || continue
      # A random delimiter, so no value can end the block early.
      local delimiter="EOF_$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')"
      printf 'TF_VAR_%s<<%s\n%s\n%s\n' "$name" "$delimiter" "$value" "$delimiter"
    done
  } >> "${GITHUB_ENV:?GITHUB_ENV is not set; this runs inside a workflow}"
  echo "Inputs for ${root}: loaded."
}

run_quiet() {
  local log="$1"; shift
  if ! "$@" > "$log" 2>&1; then
    print_errors "$log"
    return 1
  fi
}

main() {
  local command="${1:-}" root="${2:-}" dir="${3:-}"
  case "$command" in
    backend)
      [ -n "$root" ] || { echo 'usage: terraform-github.sh backend <root>' >&2; return 2; }
      write_backend "$root"
      ;;
    inputs)
      [ -n "$root" ] || { echo 'usage: terraform-github.sh inputs <root>' >&2; return 2; }
      load_inputs "$root"
      ;;
    plan)
      [ -n "$root" ] && [ -n "$dir" ] || { echo 'usage: terraform-github.sh plan <root> <dir>' >&2; return 2; }
      write_backend "$root"
      mkdir -p "$dir"
      chmod 700 "$dir"
      run_quiet "$dir/init.log" terraform -chdir="$root" init -input=false -no-color
      echo 'terraform init: done'
      # An empty state would plan the whole estate as new. Until a root's
      # state is copied in (terraform-state-copy.yml), refuse. "Empty" is
      # "no resources", not "no lineage": the azurerm backend writes an
      # empty state with a lineage of its own the first time it is reached.
      # Only managed resource instances count: a state of data sources alone
      # would still plan the estate as new.
      pull_state "$root" "$dir/current.tfstate" "$dir/pull.log"
      if ! jq -e '[(.resources // [])[] | select(.mode == "managed") | (.instances // []) | length] | add // 0 | . > 0' "$dir/current.tfstate" > /dev/null 2>&1; then
        rm -f "$dir/current.tfstate"
        echo "The state account holds no state for ${root}. Copy it first (terraform-state-copy.yml); nothing was planned." >&2
        return 1
      fi
      rm -f "$dir/current.tfstate"
      run_quiet "$dir/plan.log" terraform -chdir="$root" plan -input=false -no-color -lock-timeout=5m -out="$dir/tfplan"
      echo 'terraform plan: done'
      terraform -chdir="$root" show -json "$dir/tfplan" > "$dir/plan.json"
      ;;
    apply)
      [ -n "$root" ] && [ -n "$dir" ] || { echo 'usage: terraform-github.sh apply <root> <dir>' >&2; return 2; }
      run_quiet "$dir/apply.log" terraform -chdir="$root" apply -input=false -no-color -lock-timeout=5m "$dir/tfplan"
      grep -E '^Apply complete!' "$dir/apply.log" || true
      ;;
    errors)
      [ -n "$root" ] || { echo 'usage: terraform-github.sh errors <log>' >&2; return 2; }
      print_errors "$root"
      ;;
    pull)
      [ -n "$root" ] && [ -n "$dir" ] && [ -n "${4:-}" ] || { echo 'usage: terraform-github.sh pull <root> <file> <log>' >&2; return 2; }
      pull_state "$root" "$dir" "$4"
      ;;
    *)
      echo 'usage: terraform-github.sh inputs|backend|plan|apply <root> [dir] | errors <log> | pull <root> <file> <log>' >&2
      return 2
      ;;
  esac
}

main "$@"
