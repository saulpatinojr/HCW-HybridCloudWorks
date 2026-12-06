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
# - a stopped node comes up again without the key;
# - a working 22 forward is never removed and `serve reset` never runs:
#   other entries are turned off one by one with their own `off`, a forward
#   of 22 elsewhere is turned off before 22 is set, and a funnel or an `off`
#   that fails stops the run with the forward in place;
# - check mode changes nothing and reports what it would change, and on a
#   host without the package, through main.yml, reports "would install"
#   instead of failing;
# - taking the node out (../tasks/absent_guard.yml) is refused unless the
#   hardening role's Arc gate leaves another way in on the same run.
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
    # lose-tag-after N: from the (N+1)th status read on, the node has lost
    # its tag, as one changed in the admin console mid-run would.
    n=$(( $(cat "${d}/statuscount" 2>/dev/null || echo 0) + 1 ))
    echo "${n}" > "${d}/statuscount"
    if [ -s "${d}/lose-tag-after" ] && [ "${n}" -gt "$(cat "${d}/lose-tag-after")" ]; then : > "${d}/tags"; fi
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
    # The serve configuration as Tailscale's `serve status --json` prints it,
    # changed the way the CLI changes it: --tcp, --tls-terminated-tcp and a
    # web handler's --https/--http with --set-path, each turned off by the
    # same flags plus `off`. Setting a port that already serves something is
    # refused, as the CLI refuses a port in use, so a test sees what was
    # turned off first.
    exec python3 -I - "${d}" "$@" <<'PY'
import json, os, sys
d, args = sys.argv[1], sys.argv[2:]
path = os.path.join(d, 'serve.json')
try:
    with open(path) as f:
        cfg = json.load(f)
except (OSError, ValueError):
    cfg = {}
def save():
    for key in ('TCP', 'Web'):
        if key in cfg and not cfg[key]:
            del cfg[key]
    with open(path, 'w') as f:
        f.write(json.dumps(cfg) + '\n')
if args[:1] == ['status']:
    print(json.dumps(cfg))
    sys.exit(0)
if args[:1] == ['reset']:
    cfg = {}
    save()
    sys.exit(0)
off = args[-1:] == ['off']
flags = dict(a[2:].split('=', 1) for a in args if a.startswith('--') and '=' in a)
target = next((a for a in args if not a.startswith('-') and a != 'off'), '')
if off and os.path.exists(os.path.join(d, 'off-fail')):
    print('error: could not turn it off')
    sys.exit(1)
if not off and os.path.exists(os.path.join(d, 'serve-fail')):
    print('Serve is not enabled on your tailnet.')
    sys.exit(1)
if not off and os.path.exists(os.path.join(d, 'serve-fail-cert')):
    print('error: HTTPS certificates are not enabled for this tailnet')
    sys.exit(1)
host = 'hcw-lab.tailnet-0000.ts.net'
tcp = cfg.setdefault('TCP', {})
web = cfg.setdefault('Web', {})
for kind in ('tcp', 'tls-terminated-tcp'):
    port = flags.get(kind)
    if port is None:
        continue
    if off:
        if port not in tcp:
            print(f'error: nothing is served on {port}')
            sys.exit(1)
        del tcp[port]
    else:
        if port in tcp:
            print(f'error: port {port} is already serving')
            sys.exit(1)
        tcp[port] = {'TCPForward': target.removeprefix('tcp://')}
        if 'proxy-protocol' in flags:
            tcp[port]['ProxyProtocol'] = int(flags['proxy-protocol'])
        if kind == 'tls-terminated-tcp':
            tcp[port]['TerminateTLS'] = host
for kind in ('https', 'http'):
    port = flags.get(kind)
    if port is None:
        continue
    site = f'{host}:{port}'
    handlers = web.get(site, {}).get('Handlers', {})
    mount = flags.get('set-path', '/')
    if not off or mount not in handlers:
        print(f'error: no handler {mount} on {port}')
        sys.exit(1)
    del handlers[mount]
    if not handlers:
        del web[site]
        tcp.pop(port, None)
save()
PY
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
check "the key file was under /run, a tmpfs, not on a disk" '[ "$(dirname "$(cat "${work}/join.d/keyfile")")" = /run ]' "$(cat "${work}/join.d/keyfile")"
check "the key file is gone after the run" '[ ! -e "$(cat "${work}/join.d/keyfile")" ]'
check "the key is in no argument of any call" '! grep -qF -- "${key}" "${work}/join.d/log"'
check "the key is nowhere in the run's output" '! grep -qF -- "${key}" "${work}/join.out"'
for flag in '--advertise-tags=tag:hcw-lab' '--hostname=hcw-lab' '--accept-dns=false' '--accept-routes=false' '--netfilter-mode=off' '--ssh=false' '--advertise-exit-node=false' '--advertise-routes=' '--exit-node=' '--timeout=60s'; do
  check "up carries ${flag}" 'grep -E "^up " "${work}/join.d/log" | grep -qF -- "${flag}"'
done
check "nothing turns Tailscale SSH on, advertises a route or an exit node" \
  '! grep -qE -- "--ssh(=true)?( |$)|--advertise-routes=[^ ]|--advertise-exit-node(=true)?( |$)" "${work}/join.d/log"' "$(cat "${work}/join.d/log")"
check "set holds the same settings" 'grep -E "^set " "${work}/join.d/log" | grep -qF -- "--netfilter-mode=off --ssh=false"'
check "up and set both clear advertised routes, since set changes only what it is given (review of #2144)" \
  '[ "$(grep -cE "^(up|set) .*--advertise-routes=( |$)" "${work}/join.d/log")" -ge 2 ]' "$(cat "${work}/join.d/log")"
check "up and set both clear a selected exit node, for the same reason (review of #2144)" \
  '[ "$(grep -E "^up " "${work}/join.d/log" | grep -cE -- "--exit-node=( |$)")" -ge 1 ] && [ "$(grep -E "^set " "${work}/join.d/log" | grep -cE -- "--exit-node=( |$)")" -ge 1 ] && ! grep -qE -- "--exit-node=[^ ]" "${work}/join.d/log"' "$(cat "${work}/join.d/log")"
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

# The forward alone, as the stub writes it; read by the checks' eval below.
# shellcheck disable=SC2034
alone='{"TCP": {"22": {"TCPForward": "127.0.0.1:22"}}}'

# 11. Something else is served beside a working forward: each extra entry is
#     turned off with its own `off`, and the 22 forward, which this run's
#     hardening gate may have closed 22 to the internet on, is never touched.
node extra Running
printf '%s\n' '{"TCP": {"22": {"TCPForward": "127.0.0.1:22"}, "8080": {"TCPForward": "127.0.0.1:8080"}, "8443": {"TCPForward": "127.0.0.1:8443", "TerminateTLS": "hcw-lab.tailnet-0000.ts.net"}, "443": {"HTTPS": true}}, "Web": {"hcw-lab.tailnet-0000.ts.net:443": {"Handlers": {"/": {"Proxy": "http://127.0.0.1:3000"}, "/files": {"Path": "/srv"}}}}}' > "${work}/extra.d/serve.json"
run extra
check "extra entries beside a working forward are turned off and the run passes" \
  '[ "$(rc extra)" -eq 0 ] && [ "$(cat "${work}/extra.d/serve.json")" = "${alone}" ]' "$(cat "${work}/extra.d/log" "${work}/extra.d/serve.json"; tail -n 20 "${work}/extra.out")"
check "each with its own off command" \
  'grep -qxF -- "serve --tcp=8080 off" "${work}/extra.d/log" && grep -qxF -- "serve --tls-terminated-tcp=8443 off" "${work}/extra.d/log" && grep -qxF -- "serve --https=443 --set-path=/ off" "${work}/extra.d/log" && grep -qxF -- "serve --https=443 --set-path=/files off" "${work}/extra.d/log"' \
  "$(cat "${work}/extra.d/log")"
check "and neither serve reset nor any change to tailnet port 22" \
  '[ "$(called extra "serve reset")" -eq 0 ] && [ "$(called extra "--tcp=22")" -eq 0 ]' "$(cat "${work}/extra.d/log")"

# 12. A funnel beside a working forward: no `off` here removes it, so the run
#     stops and names it, and the forward stays.
node funnel Running
printf '%s\n' '{"TCP": {"22": {"TCPForward": "127.0.0.1:22"}}, "AllowFunnel": {"hcw-lab.tailnet-0000.ts.net:443": true}}' > "${work}/funnel.d/serve.json"
run funnel
check "a funnel beside the forward stops the run, naming it, and says the forward is in place" \
  '[ "$(rc funnel)" -ne 0 ] && says funnel "AllowFunnel" && says funnel "is in place and this run did not remove it"' "$(tail -n 20 "${work}/funnel.out")"
check "and the forward is still there, with no reset" \
  'grep -qF -- "\"22\": {\"TCPForward\": \"127.0.0.1:22\"}" "${work}/funnel.d/serve.json" && [ "$(called funnel "serve reset")" -eq 0 ] && [ "$(called funnel "--tcp=22")" -eq 0 ]' \
  "$(cat "${work}/funnel.d/log" "${work}/funnel.d/serve.json")"

# 13. Turning an extra entry off fails: the run stops, saying the forward is
#     in place, and the forward is.
node offfail Running off-fail
printf '%s\n' '{"TCP": {"22": {"TCPForward": "127.0.0.1:22"}, "8080": {"TCPForward": "127.0.0.1:8080"}}}' > "${work}/offfail.d/serve.json"
run offfail
check "an extra entry that cannot be turned off stops the run, saying tailnet SSH still works" \
  '[ "$(rc offfail)" -ne 0 ] && says offfail "works as before"' "$(tail -n 20 "${work}/offfail.out")"
check "and the forward is still there" \
  'grep -qF -- "\"22\": {\"TCPForward\": \"127.0.0.1:22\"}" "${work}/offfail.d/serve.json" && [ "$(called offfail "--tcp=22")" -eq 0 ]' "$(cat "${work}/offfail.d/log")"

# 14. Port 22 forwarded somewhere else: that forward is turned off, then 22 is
#     set to the loopback, then the rest is turned off, in that order.
node elsewhere Running
printf '%s\n' '{"TCP": {"22": {"TCPForward": "192.0.2.9:22"}, "8080": {"TCPForward": "127.0.0.1:8080"}}}' > "${work}/elsewhere.d/serve.json"
run elsewhere
check "a forward of 22 elsewhere is replaced by the loopback forward, and the rest turned off" \
  '[ "$(rc elsewhere)" -eq 0 ] && [ "$(cat "${work}/elsewhere.d/serve.json")" = "${alone}" ] && [ "$(called elsewhere "serve reset")" -eq 0 ]' \
  "$(cat "${work}/elsewhere.d/log"; tail -n 20 "${work}/elsewhere.out")"
check "22 first (off, then set), the other entry after" \
  '[ "$(grep -E "^serve --" "${work}/elsewhere.d/log" | paste -sd"|" -)" = "serve --tcp=22 off|serve --bg --yes --tcp=22 tcp://127.0.0.1:22|serve --tcp=8080 off" ]' \
  "$(cat "${work}/elsewhere.d/log")"

# 15. A forward kept as localhost:22 is the same forward.
node localhost Running
printf '{"TCP": {"22": {"TCPForward": "localhost:22"}}}\n' > "${work}/localhost.d/serve.json"
run localhost
check "a forward written back as localhost:22 is left as it is" \
  '[ "$(rc localhost)" -eq 0 ] && [ "$(called localhost "serve --")" -eq 0 ]' "$(cat "${work}/localhost.d/log")"

# 16. The tailnet refuses the forward. No forward was in place, so the
#     message says the host is reachable as before. It reports the command's
#     own error and code and where to read more, and names HTTPS certificates
#     only when the error does (review of #2144).
node servefail Running serve-fail
run servefail
check "a forward the tailnet refuses stops the run with the command's own error and code" \
  '[ "$(rc servefail)" -ne 0 ] && says servefail "(exit code 1): Serve is not enabled on your tailnet." && says servefail "tailscale serve status" && says servefail "journalctl -u tailscaled" && says servefail "reachable the way it was before the run"' \
  "$(tail -n 20 "${work}/servefail.out")"
check "and does not blame HTTPS certificates the error does not name" \
  '! says servefail "HTTPS certificates are off"' "$(tail -n 20 "${work}/servefail.out")"
node servecert Running serve-fail-cert
run servecert
check "an error that names HTTPS certificates gets the certificates advice" \
  '[ "$(rc servecert)" -ne 0 ] && says servecert "HTTPS certificates are not enabled" && says servecert "HTTPS certificates are off in the"' \
  "$(tail -n 20 "${work}/servecert.out")"

# 16a. A forward with a PROXY protocol header on 22 is not a forward sshd
#      can answer: it is turned off with its own flag and set again plain
#      (review of #2144).
node proxy Running
printf '%s\n' '{"TCP": {"22": {"TCPForward": "127.0.0.1:22", "ProxyProtocol": 2}}}' > "${work}/proxy.d/serve.json"
run proxy
check "a PROXY protocol forward on 22 is replaced by the plain forward and the run passes" \
  '[ "$(rc proxy)" -eq 0 ] && [ "$(cat "${work}/proxy.d/serve.json")" = "${alone}" ]' \
  "$(cat "${work}/proxy.d/log" "${work}/proxy.d/serve.json"; tail -n 20 "${work}/proxy.out")"
check "turned off with its own flag first, then set" \
  '[ "$(grep -E "^serve --" "${work}/proxy.d/log" | paste -sd"|" -)" = "serve --tcp=22 --proxy-protocol=2 off|serve --bg --yes --tcp=22 tcp://127.0.0.1:22" ]' \
  "$(cat "${work}/proxy.d/log")"

# 16b. Drift with the forward already in place and nothing else served: a
#      node that has lost its tag since the join's assertion still stops the
#      run, with the reason, rather than passing because nothing changed
#      (review of #2144). Status reads: the first, after the join, then
#      ssh_path.yml's, which sees no tag.
node drift Running
printf '%s\n' "${alone}" > "${work}/drift.d/serve.json"
echo 2 > "${work}/drift.d/lose-tag-after"
run drift
check "a node that loses its tag with the forward in place stops the run, saying why" \
  '[ "$(rc drift)" -ne 0 ] && says drift "The node is not ready for tailnet SSH" && says drift "lacks the tag tag:hcw-lab" && says drift "is in place and this run did not remove it"' \
  "$(tail -n 20 "${work}/drift.out")"
check "and touches no serve entry" '[ "$(called drift "serve --")" -eq 0 ]' "$(cat "${work}/drift.d/log")"

# 17. Check mode changes nothing on a logged-out node, and counts the forward
#     it would make as a change for the drift check.
node checkmode NeedsLogin
run checkmode -e "$(withkey)" --check
check "check mode joins nothing and forwards nothing" \
  '[ "$(rc checkmode)" -eq 0 ] && [ "$(called checkmode "up ")" -eq 0 ] && [ "$(called checkmode "serve --")" -eq 0 ] && [ "$(called checkmode "set ")" -eq 0 ]' \
  "$(cat "${work}/checkmode.d/log"; tail -n 20 "${work}/checkmode.out")"
check "and says what a real run would forward, as a change" \
  'says checkmode "A real run would forward tailnet TCP 22 to 127.0.0.1:22" && [ "$(changed checkmode)" -ge 1 ]' "$(tail -n 20 "${work}/checkmode.out")"

# 18. Check mode through the role's main.yml on a host that has never had the
#     package (the scheduled drift check right after tailscale_enabled is
#     turned on): it reports "would install" as one change instead of failing.
cat > "${work}/main-play.yml" <<EOF
- name: Run the role's main tasks with no Tailscale installed
  hosts: localhost
  connection: local
  gather_facts: false
  vars_files:
    - ${role}/defaults/main.yml
    - ${role}/vars/main.yml
    - ${work}/stub-vars.yml
    - ${work}/missing-vars.yml
  tasks:
    - name: The role
      ansible.builtin.import_tasks: ${role}/tasks/main.yml
EOF
cat > "${work}/missing-vars.yml" <<EOF
tailscale_enabled: true
tailscale_version: "1.0.0"
tailscale_apt_key_checksum: "sha256:0000000000000000000000000000000000000000000000000000000000000000"
tailscale_cli_path: ${work}/no-tailscale
EOF
set +e
ANSIBLE_NOCOLOR=1 ANSIBLE_LOCALHOST_WARNING=0 ANSIBLE_INVENTORY_UNPARSED_WARNING=0 \
  ansible-playbook -i localhost, "${work}/main-play.yml" --check > "${work}/notinstalled.out" 2>&1
echo $? > "${work}/notinstalled.rc"
set -e
check "check mode on a host without the package says it would install, as one change, and passes" \
  '[ "$(rc notinstalled)" -eq 0 ] && says notinstalled "A real run would install tailscale 1.0.0" && [ "$(changed notinstalled)" = 1 ]' \
  "$(tail -n 30 "${work}/notinstalled.out")"

# 19. Taking the node out (tailscale_state absent) stops before `serve reset`
#     and the logout unless this run leaves another way in, as the hardening
#     role's Arc gate decided it (review of #2144). tasks/absent_guard.yml runs
#     on its own here, with the gate's facts given: absent.yml itself purges a
#     package, which a test cannot do.
cat > "${work}/guard-play.yml" <<EOF
- name: Run the removal guard with the Arc gate's facts given
  hosts: localhost
  connection: local
  gather_facts: false
  vars:
    tailscale_cli:
      stat:
        exists: true
    tailscale_state_dir: ${work}/guard-state
  tasks:
    - name: The guard
      ansible.builtin.import_tasks: ${role}/tasks/absent_guard.yml
EOF
guard() {
  local name="$1"
  shift
  set +e
  ANSIBLE_NOCOLOR=1 ANSIBLE_LOCALHOST_WARNING=0 ANSIBLE_INVENTORY_UNPARSED_WARNING=0 \
    ansible-playbook -i localhost, "${work}/guard-play.yml" "$@" > "${work}/${name}.out" 2>&1
  echo $? > "${work}/${name}.rc"
  set -e
}
guard guard-hold -e '{"hardening_ufw_ssh_gate": "hold", "hardening_ufw_allow_now": [443], "hardening_sshd_loopback_only": true}'
check "removal is refused while the Arc agent is Disconnected and 22 stays closed, saying what to do" \
  '[ "$(rc guard-hold)" -ne 0 ] && says guard-hold "this run leaves no other way into the host" && says guard-hold "When Arc SSH is down"' \
  "$(tail -n 20 "${work}/guard-hold.out")"
guard guard-none
check "removal is refused when the hardening role's gate did not run" \
  '[ "$(rc guard-none)" -ne 0 ] && says guard-none "the Arc gate reads '"'"'not run'"'"'"' \
  "$(tail -n 20 "${work}/guard-none.out")"
guard guard-open-loopback -e '{"hardening_ufw_ssh_gate": "open", "hardening_ufw_allow_now": [22, 443], "hardening_sshd_loopback_only": true}'
check "removal is refused when 22 is open at ufw but sshd listens on the loopback alone" \
  '[ "$(rc guard-open-loopback)" -ne 0 ]' "$(tail -n 20 "${work}/guard-open-loopback.out")"
guard guard-arc -e '{"hardening_ufw_ssh_gate": "close", "hardening_ufw_allow_now": [443], "hardening_sshd_loopback_only": true}'
check "removal goes ahead when Azure Arc SSH is ready" \
  '[ "$(rc guard-arc)" -eq 0 ]' "$(tail -n 20 "${work}/guard-arc.out")"
guard guard-open -e '{"hardening_ufw_ssh_gate": "open", "hardening_ufw_allow_now": [22, 443], "hardening_sshd_loopback_only": false}'
check "removal goes ahead when this run opens 22 and sshd listens on every address" \
  '[ "$(rc guard-open)" -eq 0 ]' "$(tail -n 20 "${work}/guard-open.out")"
guard guard-nocli -e '{"tailscale_cli": {"stat": {"exists": false}}}'
check "with no CLI and no saved node state there is no node to lose, and the guard passes" \
  '[ "$(rc guard-nocli)" -eq 0 ]' "$(tail -n 20 "${work}/guard-nocli.out")"
mkdir -p "${work}/guard-state"
guard guard-nocli-state -e '{"tailscale_cli": {"stat": {"exists": false}}, "hardening_ufw_ssh_gate": "hold"}'
check "a missing CLI with the node's state still on disk is refused all the same (review of #2144)" \
  '[ "$(rc guard-nocli-state)" -ne 0 ] && says guard-nocli-state "this run leaves no other way into the host"' \
  "$(tail -n 20 "${work}/guard-nocli-state.out")"
rmdir "${work}/guard-state"
absent_tasks="$(grep -n 'name:' "${role}/tasks/absent.yml")"
check "absent.yml runs the guard before serve reset and the logout" \
  '[ "$(grep -n "absent_guard.yml" "${role}/tasks/absent.yml" | cut -d: -f1)" -lt "$(grep -n "serve, reset" "${role}/tasks/absent.yml" | cut -d: -f1)" ]' \
  "${absent_tasks}"

if [ "${failed}" -eq 0 ]; then
  echo "tailscale-join.test.sh: all ${passed} checks passed"
else
  echo "tailscale-join.test.sh: ${failed} failed, ${passed} passed" >&2
  exit 1
fi
