#!/usr/bin/env bash
# Tests ../files/hcw-tailscale-forward-guard, which the tailscale role installs
# as /usr/local/libexec/hcw-tailscale-forward-guard to keep the host daemon's
# containers out of the tailnet: a DOCKER-USER rule refusing every flow out
# through tailscale0 (review of #2144). It runs against real iptables, in a
# network namespace of its own (`unshare --net`), so the DOCKER-USER chain it
# changes is a fresh one, never the machine's. It checks:
#
# - apply creates DOCKER-USER when it is missing, puts the rule first, and a
#   second apply changes nothing and prints nothing;
# - check says what apply would do and changes nothing;
# - the rule stays first above rules already in the chain, and refuses only
#   traffic out through tailscale0;
# - remove takes out only its own rule: the addons role's egress rules, with
#   their own comment, stay, and the addons role's clear script, run the way
#   that role runs it, leaves this rule in place;
# - ufw's after.rules flushing the chain (a reload) and apply putting the rule
#   back, which is what ufw's after.init hook does;
# - the hook itself (ufw-after-init): applies on `start` only, and a failed
#   apply fails it with a message rather than passing quietly;
# - IPv6 the same way where the kernel has it (skipped, and said, where not).
#
# Needs root, iptables and unshare. CI runs it in the `lab-host role tests`
# job; on a Linux workstation, bash:
#   sudo bash lab-host/ansible/roles/tailscale/tests/hcw-tailscale-forward-guard.test.sh
#
# Each check's condition is a single-quoted string that check() evaluates when
# it runs, so its expansions are meant to wait, and the variables it reads
# (usage_rc) are read there.
# shellcheck disable=SC2016,SC2034
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
guard="${here}/../files/hcw-tailscale-forward-guard"
clear_script="${here}/../../addons/files/hcw-addons-egress-clear"

[ "$(id -u)" -eq 0 ] || { echo "run as root: the test changes iptables in a namespace of its own" >&2; exit 1; }
if [ -z "${HCW_FORWARD_GUARD_NS:-}" ]; then
  exec env HCW_FORWARD_GUARD_NS=1 unshare --net bash "${BASH_SOURCE[0]}" "$@"
fi

passed=0
failed=0
ok() { passed=$((passed + 1)); echo "ok ${passed} - $1"; }
not_ok() { failed=$((failed + 1)); echo "not ok - $1" >&2; [ -z "${2:-}" ] || printf '    %s\n' "$2" >&2; }
check() { if eval "$2"; then ok "$1"; else not_ok "$1" "${3:-}"; fi; }

comment='hcw-tailscale no forwarding into the tailnet (roles/tailscale)'
addons_comment='hcw-addons egress (roles/addons)'
out=""
run() { out="$(bash "${guard}" "$@" 2>&1)"; }
first_rule() { "$1" -w -S DOCKER-USER | sed -n '2p'; }
count_ours() { "$1" -w -S DOCKER-USER | grep -cF -- "--comment \"${comment}\"" || true; }

# 1. A missing chain is created, and the rule put in.
check "the namespace starts without DOCKER-USER" '! iptables -w -n -L DOCKER-USER > /dev/null 2>&1'
run check
check "check on a missing chain says it would create it and insert the rule" \
  '[[ "${out}" == *"would create iptables DOCKER-USER"* && "${out}" == *"would insert iptables DOCKER-USER"* ]]' "${out}"
check "check changed nothing" '! iptables -w -n -L DOCKER-USER > /dev/null 2>&1'
run apply
check "apply creates the chain and inserts the rule" \
  '[[ "${out}" == *"created iptables DOCKER-USER"* && "${out}" == *"inserted iptables DOCKER-USER"* ]] && [ "$(count_ours iptables)" = 1 ]' "${out}"
check "the rule refuses traffic out through tailscale0 only" \
  '[[ "$(first_rule iptables)" == "-A DOCKER-USER -o tailscale0 -m comment --comment \"${comment}\" -j REJECT --reject-with icmp-port-unreachable" ]]' \
  "$(first_rule iptables)"

# 2. Idempotent.
run apply
check "a second apply prints nothing and adds nothing" '[ -z "${out}" ] && [ "$(count_ours iptables)" = 1 ]' "${out}"
run check
check "check on an applied chain prints nothing" '[ -z "${out}" ]' "${out}"

# 3. Beside the addons role's rules: written the way that role writes them,
#    above ours (it inserts at the top), then cleared by its own script.
iptables -w -I DOCKER-USER 1 -s 172.30.0.0/24 -m comment --comment "${addons_comment}" -j REJECT --reject-with icmp-port-unreachable
iptables -w -I DOCKER-USER 1 -s 172.30.0.0/24 -d 192.0.2.10 -p tcp --dport 443 -m comment --comment "${addons_comment}" -j ACCEPT
iptables -w -A DOCKER-USER -j RETURN
run apply
check "apply with other rules present changes nothing" '[ -z "${out}" ] && [ "$(count_ours iptables)" = 1 ]' "${out}"
clear_out="$(bash "${clear_script}" guard DOCKER-USER "${addons_comment}" 172.30.0.0/24 2>&1)"
check "the addons clear script removes its own rules and leaves this one" \
  '[[ "${clear_out}" == *"removed DOCKER-USER"* ]] && [ "$(count_ours iptables)" = 1 ]' "${clear_out}"
bash "${clear_script}" unguard DOCKER-USER "${addons_comment}" > /dev/null
iptables -w -I DOCKER-USER 1 -s 172.30.0.0/24 -m comment --comment "${addons_comment}" -j REJECT --reject-with icmp-port-unreachable
run remove
check "remove takes out its own rule and says so" \
  '[[ "${out}" == *"removed iptables DOCKER-USER"* ]] && [ "$(count_ours iptables)" = 0 ]' "${out}"
check "remove leaves the addons rule and Docker's RETURN" \
  'iptables -w -S DOCKER-USER | grep -qF -- "--comment \"${addons_comment}\"" && iptables -w -S DOCKER-USER | grep -qx -- "-A DOCKER-USER -j RETURN"' \
  "$(iptables -w -S DOCKER-USER)"
run remove
check "a second remove prints nothing" '[ -z "${out}" ]' "${out}"

# 4. A ufw reload loads after.rules, whose add-ons block declares DOCKER-USER
#    and so flushes it; ufw's after.init then runs apply, which puts it back.
run apply
printf '*filter\n:DOCKER-USER - [0:0]\n-A DOCKER-USER -s 172.30.0.0/24 -m comment --comment "%s" -j REJECT --reject-with icmp-port-unreachable\nCOMMIT\n' \
  "${addons_comment}" | iptables-restore -w -n
check "an after.rules load flushes the rule (why the hook exists)" '[ "$(count_ours iptables)" = 0 ]' "$(iptables -w -S DOCKER-USER)"
run apply
check "apply after the load puts the rule back first, the addons rule kept" \
  '[[ "$(first_rule iptables)" == *"--comment \"${comment}\""* ]] && iptables -w -S DOCKER-USER | grep -qF -- "--comment \"${addons_comment}\""' \
  "$(iptables -w -S DOCKER-USER)"

# 4a. ufw's after.init hook: `start` applies; any other action changes
#     nothing; a failed apply is passed on, non-zero with a message, so ufw's
#     start or reload reports it (review of #2144). The hook is run the way
#     the role's after.init block runs it, under `set -e`.
hook() { out="$(bash -c 'set -e; if [ -x "$1" ]; then "$1" ufw-after-init "${2:-}"; fi' hook "${guard}" "$1" 2>&1)"; }
run remove > /dev/null
hook stop
check "the hook does nothing on stop" '[ -z "${out}" ] && [ "$(count_ours iptables)" = 0 ]' "${out}"
hook start
check "the hook puts the rule in on start" '[ "$(count_ours iptables)" = 1 ]' "${out}"
fakebin="$(mktemp -d)"
printf '#!/bin/sh\necho "iptables: simulated failure" >&2\nexit 4\n' > "${fakebin}/iptables"
cp "${fakebin}/iptables" "${fakebin}/ip6tables"
chmod 0755 "${fakebin}/iptables" "${fakebin}/ip6tables"
set +e
hook_out="$(PATH="${fakebin}:${PATH}" bash -c 'set -e; if [ -x "$1" ]; then "$1" ufw-after-init start; fi; echo after' hook "${guard}" 2>&1)"
hook_rc=$?
set -e
rm -rf "${fakebin}"
check "a failed apply fails the hook with a message, and stops after.init" \
  '[ "${hook_rc}" -ne 0 ] && [[ "${hook_out}" == *"could not refuse container traffic into the tailnet"* ]] && [[ "${hook_out}" != *after* ]]' "${hook_out}"

# 5. Usage.
set +e
bash "${guard}" > /dev/null 2>&1
usage_rc=$?
set -e
check "no mode is refused with the usage" '[ "${usage_rc}" -eq 2 ]'

# 6. IPv6, where the kernel has it.
if [ -e /proc/net/if_inet6 ] && command -v ip6tables > /dev/null; then
  check "IPv6: apply put the rule in DOCKER-USER" \
    '[[ "$(first_rule ip6tables)" == "-A DOCKER-USER -o tailscale0 -m comment --comment \"${comment}\" -j REJECT --reject-with icmp6-port-unreachable" ]]' \
    "$(ip6tables -w -S DOCKER-USER 2>&1)"
  run remove
  check "IPv6: remove takes it out" '[ "$(count_ours ip6tables)" = 0 ]' "$(ip6tables -w -S DOCKER-USER 2>&1)"
else
  echo "# skipped: this kernel has no IPv6, so the script skips ip6tables, as it does here"
fi

if [ "${failed}" -eq 0 ]; then
  echo "hcw-tailscale-forward-guard.test.sh: all ${passed} checks passed"
else
  echo "hcw-tailscale-forward-guard.test.sh: ${failed} failed, ${passed} passed" >&2
  exit 1
fi
