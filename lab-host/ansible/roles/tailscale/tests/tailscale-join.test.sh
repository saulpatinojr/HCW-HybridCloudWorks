#!/usr/bin/env bash
# Runs ../tasks/join.yml (issue 2140) with ansible-core against a stub
# tailscale CLI that keeps the node's state in files, and checks:
#
# - a logged-out node joins once, with the auth key in a root-only file
#   passed as --auth-key=file:PATH, never as an argument, never in the run's
#   output, and the file deleted afterwards; with the tag, the name, no DNS,
#   no routes, netfilter off and Tailscale SSH off;
# - tailnet TCP 22 is forwarded to sshd on 127.0.0.1:22 and nothing else is
#   served; a second run changes nothing and never reads the key again;
# - a logged-out node without the key, a node waiting for device approval, a
#   daemon that does not answer, a failed join, a key without the tag, a name
#   another node already holds, and a forward the tailnet refuses (HTTPS
#   certificates off) each stop the run with what to do;
# - a stopped node comes up again without the key; a serve configuration this
#   role did not make is reset to the forward alone; check mode changes
#   nothing.
#
# No Docker and no tailscaled; ansible-core on PATH. As root, because the
# role writes the key file root:root. CI runs it in the `lab-host role tests`
# job; on a Linux machine, bash:
#
#   sudo env "PATH=$PATH" bash lab-host/ansible/roles/tailscale/tests/tailscale-join.test.sh
#
# Each check's condition is a single-quoted string that check() evaluates
# when it runs, so its expansions are meant to wait.
# shellcheck disable=SC2016
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
role="$(cd "${here}/.." && pwd)"

passed=0
failed=0
# ok NAME: count and print a passing check, TAP style.
ok() { passed=$((passed + 1)); echo "ok ${passed} - $1"; }
# not_ok NAME [DETAIL]: count and print a failing check, with its detail indented.
not_ok() { failed=$((failed + 1)); echo "not ok - $1" >&2; [ -z "${2:-}" ] || printf '    %s\n' "$2" >&2; }
# check NAME CONDITION [DETAIL]: evaluate CONDITION and report it as ok or not ok.
check() { if eval "$2"; then ok "$1"; else not_ok "$1" "${3:-}"; fi; }

command -v ansible-playbook > /dev/null || { echo "ansible-playbook is not on PATH; install ansible-core" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || { echo "run as root: the role writes the key file root:root" >&2; exit 1; }

work="$(mktemp -d)"
trap 'rm -rf "${work}"' EXIT

# A made-up key in the shape Tailscale issues. Never a real one.
key='tskey-auth-kTESTONLY0000CNTRL-0000000000000000000000000000000000'

# The stub keeps the node in ${TS_STUB}: state, tags (one per line), dnsname,
# serve.json, and a log of every call's arguments. Flags in the same folder
# make it fail: status-bad, up-fail, serve-fail. A key file's content is
# copied to keyseen with its mode, so the test can read what was passed.
cat > "${work}/tailscale" <<'STUB'
#!/usr/bin/env bash
set -u
d="${TS_STUB:?}"
printf '%s\n' "$*" >> "${d}/log"
state() { cat "${d}/state"; }
case "${1:-}" in
  status)
    if [ -e "${d}/status-bad" ]; then echo "failed to connect to local tailscaled"; exit 1; fi
    tags="$(sed 's/.*/"&"/' "${d}/tags" 2>/dev/null | paste -sd, -)"
    printf '{"BackendState": "%s", "Self": {"DNSName": "%s", "Tags": [%s]}}\n' "$(state)" "$(cat "${d}/dnsname" 2>/dev/null)" "${tags}"
    ;;
  up)
    shift
    tag=""; name=""
    for a in "$@"; do
      case "${a}" in
        --auth-key=file:*)
          f="${a#--auth-key=file:}"
          stat -c '%a %U' "${f}" > "${d}/keymode"
          tr -d '\n' < "${f}" > "${d}/keyseen"
          echo "${f}" > "${d}/keyfile" ;;
        --advertise-tags=*) tag="${a#--advertise-tags=}" ;;
        --hostname=*) name="${a#--hostname=}" ;;
      esac
    done
    if [ -e "${d}/up-fail" ]; then echo "backend error: invalid key: unable to validate API key"; exit 1; fi
    echo Running > "${d}/state"
    # A key made without the tag joins untagged.
    if [ -e "${d}/key-untagged" ]; then : > "${d}/tags"; else echo "${tag}" > "${d}/tags"; fi
    if [ -e "${d}/name-taken" ]; then echo "${name}-1.tailnet-0000.ts.net." > "${d}/dnsname"; else echo "${name}.tailnet-0000.ts.net." > "${d}/dnsname"; fi
    ;;
  set) ;;
  serve)
    shift
    case "${1:-}" in
      status) cat "${d}/serve.json" 2>/dev/null || echo '{}' ;;
      reset) echo '{}' > "${d}/serve.json" ;;
      *)
        if [ -e "${d}/serve-fail" ]; then echo "Serve is not enabled on your tailnet."; exit 1; fi
        for a in "$@"; do
          case "${a}" in
            --tcp=*) port="${a#--tcp=}" ;;
            tcp://*) target="${a#tcp://}" ;;
          esac
        done
        printf '{"TCP": {"%s": {"TCPForward": "%s"}}}\n' "${port}" "${target}" > "${d}/serve.json"
        ;;
    esac
    ;;
  *) echo "stub: unexpected $*" >&2; exit 2 ;;
esac
STUB
chmod 0755 "${work}/tailscale"

cat > "${work}/play.yml" <<EOF
- name: Run the join against a stub tailscale
  hosts: localhost
  connection: local
  gather_facts: false
  vars_files:
    - ${role}/defaults/main.yml
    - ${role}/vars/main.yml
    # After the defaults: a later vars file wins over an earlier one, and
    # play vars lose to both.
    - ${work}/stub-vars.yml
  tasks:
    - name: The join
      ansible.builtin.import_tasks: ${role}/tasks/join.yml
EOF

cat > "${work}/stub-vars.yml" <<EOF
tailscale_cli_path: ${work}/tailscale
tailscale_serve_timeout: 20
EOF

cat > "${work}/ansible.cfg" <<'EOF'
[defaults]
stdout_callback = ansible.builtin.default
interpreter_python = auto_silent
retry_files_enabled = False
EOF
export ANSIBLE_CONFIG="${work}/ansible.cfg"

# node NAME STATE [FLAG...]: a fresh stub folder for run NAME, in STATE, with
# each FLAG file present. A node that is in starts tagged and named.
node() {
  local name="$1" state="$2"
  shift 2
  local d="${work}/${name}.d"
  rm -rf "${d}"
  mkdir -p "${d}"
  echo "${state}" > "${d}/state"
  : > "${d}/log"
  if [ "${state}" = Running ] || [ "${state}" = Stopped ]; then
    echo 'tag:hcw-lab' > "${d}/tags"
    echo 'hcw-lab.tailnet-0000.ts.net.' > "${d}/dnsname"
  fi
  for flag in "$@"; do : > "${d}/${flag}"; done
}

# run NAME [EXTRA_ARGS...]: run the join against NAME's stub folder; the
# output goes to ${work}/NAME.out and the exit code to NAME.rc. -v, so a
# module's arguments would show if no_log let them.
run() {
  local name="$1"
  shift
  set +e
  TS_STUB="${work}/${name}.d" ANSIBLE_NOCOLOR=1 ANSIBLE_LOCALHOST_WARNING=0 ANSIBLE_INVENTORY_UNPARSED_WARNING=0 \
    ansible-playbook -v -i localhost, "${work}/play.yml" "$@" > "${work}/${name}.out" 2>&1
  echo $? > "${work}/${name}.rc"
  set -e
}
rc() { cat "${work}/$1.rc"; }
says() { grep -qF -- "$2" "${work}/$1.out"; }
# called NAME TEXT: how many stub calls of run NAME's folder contain TEXT.
called() { grep -cF -- "$2" "${work}/$1.d/log" || true; }
# changed NAME: the play recap's changed= count.
changed() { sed -n 's/.*changed=\([0-9]*\).*/\1/p' "${work}/$1.out" | tail -n 1; }
withkey() { printf '{"tailscale_auth_key": "%s"}' "${key}"; }

# 1. A fresh node joins with the key, and forwards SSH.
node join NeedsLogin
run join -e "$(withkey)"
check "a logged-out node with the key joins and the run passes" '[ "$(rc join)" -eq 0 ]' "$(tail -n 20 "${work}/join.out")"
check "tailscale up ran once" '[ "$(called join "up ")" -eq 1 ]' "$(cat "${work}/join.d/log")"
check "the key reached up as a file, whole" '[ "$(cat "${work}/join.d/keyseen")" = "${key}" ]'
check "the key file was root-only while up read it" '[ "$(cat "${work}/join.d/keymode")" = "600 root" ]' "$(cat "${work}/join.d/keymode")"
check "the key file is gone after the run" '[ ! -e "$(cat "${work}/join.d/keyfile")" ]'
check "the key is in no argument of any call" '! grep -qF -- "${key}" "${work}/join.d/log"'
check "the key is nowhere in the run's output" '! grep -qF -- "${key}" "${work}/join.out"'
for flag in '--advertise-tags=tag:hcw-lab' '--hostname=hcw-lab' '--accept-dns=false' '--accept-routes=false' '--netfilter-mode=off' '--ssh=false' '--timeout=60s'; do
  check "up carries ${flag}" 'grep -E "^up " "${work}/join.d/log" | grep -qF -- "${flag}"'
done
check "nothing turns Tailscale SSH on, advertises a route or an exit node" \
  '! grep -qE -- "--ssh(=true)?( |$)|--advertise-routes=[^ ]|--advertise-exit-node(=true)?( |$)" "${work}/join.d/log"' "$(cat "${work}/join.d/log")"
check "set holds the same settings" 'grep -E "^set " "${work}/join.d/log" | grep -qF -- "--netfilter-mode=off --ssh=false"'
check "the forward is tailnet TCP 22 to sshd on 127.0.0.1:22" \
  'grep -qxF -- "serve --bg --yes --tcp=22 tcp://127.0.0.1:22" "${work}/join.d/log"' "$(cat "${work}/join.d/log")"
check "and the node serves that alone" '[ "$(cat "${work}/join.d/serve.json")" = "{\"TCP\": {\"22\": {\"TCPForward\": \"127.0.0.1:22\"}}}" ]'
check "the run says the node is up, tagged" 'says join "Tailscale is up as hcw-lab, tagged tag:hcw-lab."'

# 2. The same node again: nothing changes, the key is not read, the forward is left.
: > "${work}/join.d/log"
rm -f "${work}/join.d/keyseen"
run join -e "$(withkey)"
check "a second run passes" '[ "$(rc join)" -eq 0 ]' "$(tail -n 20 "${work}/join.out")"
check "and changes nothing" '[ "$(changed join)" = 0 ]' "$(grep -E "changed=" "${work}/join.out")"
check "and neither runs up nor reads the key" '[ "$(called join "up ")" -eq 0 ] && [ ! -e "${work}/join.d/keyseen" ]'
check "and does not touch the forward" '[ "$(called join "serve reset")" -eq 0 ] && [ "$(called join "--tcp=")" -eq 0 ]'

# 3. A node that is in needs no key: a spent key never stops a run.
node inkey Running
printf '{"TCP": {"22": {"TCPForward": "127.0.0.1:22"}}}\n' > "${work}/inkey.d/serve.json"
run inkey
check "a node that is in passes without the key" '[ "$(rc inkey)" -eq 0 ] && [ "$(changed inkey)" = 0 ]' "$(tail -n 20 "${work}/inkey.out")"

# 4. Logged out without the key.
node nokey NeedsLogin
run nokey
check "a logged-out node without the key stops the run, naming the vault key" \
  '[ "$(rc nokey)" -ne 0 ] && says nokey "vault_tailscale_auth_key is unset"' "$(tail -n 20 "${work}/nokey.out")"
check "and up never ran" '[ "$(called nokey "up ")" -eq 0 ]'

# 5. Waiting for device approval.
node approval NeedsMachineAuth
run approval -e "$(withkey)"
check "a node waiting for device approval stops the run and says so" \
  '[ "$(rc approval)" -ne 0 ] && says approval "waits for device approval"' "$(tail -n 20 "${work}/approval.out")"

# 6. A daemon that does not answer.
node unreadable Running status-bad
run unreadable -e "$(withkey)"
check "a daemon that does not answer stops the run before anything changes" \
  '[ "$(rc unreadable)" -ne 0 ] && says unreadable "did not answer with the node" && [ "$(called unreadable "up ")" -eq 0 ]' "$(tail -n 20 "${work}/unreadable.out")"

# 7. A failed join: the key file is still deleted, the key still unseen.
node upfail NeedsLogin up-fail
run upfail -e "$(withkey)"
check "a failed join stops the run with what to do" \
  '[ "$(rc upfail)" -ne 0 ] && says upfail "Joining the tailnet stopped"' "$(tail -n 20 "${work}/upfail.out")"
check "and the key file is deleted all the same" '[ ! -e "$(cat "${work}/upfail.d/keyfile")" ]'
check "and the key is nowhere in its output" '! grep -qF -- "${key}" "${work}/upfail.out"'

# 8. A key without the tag.
node untagged NeedsLogin key-untagged
run untagged -e "$(withkey)"
check "a node that joined without the tag stops the run and says so" \
  '[ "$(rc untagged)" -ne 0 ] && says untagged "does not carry the tag tag:hcw-lab"' "$(tail -n 20 "${work}/untagged.out")"

# 9. The name is taken by an older node.
node taken NeedsLogin name-taken
run taken -e "$(withkey)"
check "a node given another name stops the run, naming the older node" \
  '[ "$(rc taken)" -ne 0 ] && says taken "an older node" && says taken "Machines page"' "$(tail -n 20 "${work}/taken.out")"

# 10. A stopped node comes up again without the key.
node stopped Stopped
printf '{"TCP": {"22": {"TCPForward": "127.0.0.1:22"}}}\n' > "${work}/stopped.d/serve.json"
run stopped
check "a stopped node comes up again without the key" \
  '[ "$(rc stopped)" -eq 0 ] && [ "$(called stopped "up ")" -eq 1 ] && [ "$(called stopped "--auth-key")" -eq 0 ]' "$(cat "${work}/stopped.d/log")"

# 11. Something else is served: reset to the forward alone.
node extra Running
printf '{"TCP": {"22": {"TCPForward": "127.0.0.1:22"}, "443": {"HTTPS": true}}, "Web": {"hcw-lab.tailnet-0000.ts.net:443": {}}, "AllowFunnel": {"hcw-lab.tailnet-0000.ts.net:443": true}}\n' > "${work}/extra.d/serve.json"
run extra
check "a serve configuration with more than the forward is reset to the forward alone" \
  '[ "$(rc extra)" -eq 0 ] && [ "$(called extra "serve reset")" -eq 1 ] && [ "$(cat "${work}/extra.d/serve.json")" = "{\"TCP\": {\"22\": {\"TCPForward\": \"127.0.0.1:22\"}}}" ]' "$(cat "${work}/extra.d/log")"

# 12. A forward kept as localhost:22 is the same forward.
node localhost Running
printf '{"TCP": {"22": {"TCPForward": "localhost:22"}}}\n' > "${work}/localhost.d/serve.json"
run localhost
check "a forward written back as localhost:22 is left as it is" \
  '[ "$(rc localhost)" -eq 0 ] && [ "$(called localhost "serve reset")" -eq 0 ]' "$(cat "${work}/localhost.d/log")"

# 13. The tailnet refuses the forward (HTTPS certificates off).
node servefail Running serve-fail
run servefail
check "a forward the tailnet refuses stops the run, naming HTTPS certificates" \
  '[ "$(rc servefail)" -ne 0 ] && says servefail "HTTPS certificates are off"' "$(tail -n 20 "${work}/servefail.out")"

# 14. Check mode changes nothing on a logged-out node.
node checkmode NeedsLogin
run checkmode -e "$(withkey)" --check
check "check mode joins nothing and forwards nothing" \
  '[ "$(rc checkmode)" -eq 0 ] && [ "$(called checkmode "up ")" -eq 0 ] && [ "$(called checkmode "serve reset")" -eq 0 ] && [ "$(called checkmode "set ")" -eq 0 ]' \
  "$(cat "${work}/checkmode.d/log"; tail -n 20 "${work}/checkmode.out")"

if [ "${failed}" -eq 0 ]; then
  echo "tailscale-join.test.sh: all ${passed} checks passed"
else
  echo "tailscale-join.test.sh: ${failed} failed, ${passed} passed" >&2
  exit 1
fi
