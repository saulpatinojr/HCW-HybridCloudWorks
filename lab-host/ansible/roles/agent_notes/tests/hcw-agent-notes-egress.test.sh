#!/usr/bin/env bash
# Tests ../files/hcw-agent-notes-egress, which limits where the agents' notes
# containers can connect to. It runs against real iptables and real TCP
# connections, in network namespaces of its own (`unshare --net`), so the
# machine's own rules are never touched: a "host" that forwards, two
# "containers" on one bridge, as Docker sets them up, and an "outside" that
# holds a public address, a private one and a tailnet one.
#
# Needs root, iptables, unshare, ip and python3. CI runs it in the `lab-host
# role tests` job; on a Linux workstation, bash:
#   sudo bash lab-host/ansible/roles/agent_notes/tests/hcw-agent-notes-egress.test.sh
#
# Each check's condition is a single-quoted string that check() evaluates when
# it runs, so its expansions are meant to wait.
# shellcheck disable=SC2016,SC2034
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
script="${here}/../files/hcw-agent-notes-egress"
addons_clear="${here}/../../addons/files/hcw-addons-egress-clear"
tailscale_guard="${here}/../../tailscale/files/hcw-tailscale-forward-guard"

[ "$(id -u)" -eq 0 ] || { echo "run as root: the test changes iptables in a namespace of its own" >&2; exit 1; }
if [ -z "${HCW_NOTES_EGRESS_NS:-}" ]; then
  exec env HCW_NOTES_EGRESS_NS=1 unshare --net --mount bash "${BASH_SOURCE[0]}" "$@"
fi

passed=0
failed=0
ok() { passed=$((passed + 1)); echo "ok ${passed} - $1"; }
not_ok() { failed=$((failed + 1)); echo "not ok - $1" >&2; [ -z "${2:-}" ] || printf '    %s\n' "$2" >&2; }
check() { if eval "$2"; then ok "$1"; else not_ok "$1" "${3:-}"; fi; }

subnet=172.29.1.0/24
pids=()
trap 'kill "${pids[@]}" 2> /dev/null || true' EXIT

# A namespace is a sleeping process's network; nsenter runs a command in it.
space() { unshare --net sleep 300 > /dev/null 2>&1 & pids+=("$!"); sleep 0.2; }
in_space() { local pid="$1"; shift; nsenter --net="/proc/${pid}/ns/net" "$@"; }

ip link set lo up
echo 1 > /proc/sys/net/ipv4/ip_forward
# Traffic between two containers on one bridge passes FORWARD on a Docker host.
echo 1 > /proc/sys/net/bridge/bridge-nf-call-iptables 2> /dev/null || true
space; server="${pids[0]}"
space; guard="${pids[1]}"
space; outside="${pids[2]}"
ip link add br-notes type bridge
ip addr add 172.29.1.1/24 dev br-notes
ip link set br-notes up
for pair in "${server} 172.29.1.2" "${guard} 172.29.1.3"; do
  read -r pid address <<< "${pair}"
  ip link add "h${pid}" type veth peer name eth0 netns "${pid}"
  ip link set "h${pid}" master br-notes up
  in_space "${pid}" ip addr add "${address}/24" dev eth0
  in_space "${pid}" ip link set eth0 up
  in_space "${pid}" ip route add default via 172.29.1.1
done
ip link add out0 type veth peer name eth0 netns "${outside}"
ip addr add 203.0.113.1/24 dev out0
ip link set out0 up
in_space "${outside}" ip link set lo up
in_space "${outside}" ip addr add 203.0.113.2/24 dev eth0
in_space "${outside}" ip link set eth0 up
in_space "${outside}" ip route add default via 203.0.113.1
for address in 192.168.77.7 100.64.0.9 169.254.169.254; do
  in_space "${outside}" ip addr add "${address}/32" dev lo
  ip route add "${address}/32" via 203.0.113.2
done

listen='
import socket, sys, threading, time
def serve(port):
    s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind(("0.0.0.0", port)); s.listen(16)
    while True:
        c, _ = s.accept(); c.sendall(b"hi"); c.close()
for p in map(int, sys.argv[1:]): threading.Thread(target=serve, args=(p,), daemon=True).start()
time.sleep(300)'
nsenter --net="/proc/${outside}/ns/net" python3 -c "${listen}" 443 80 22 > /dev/null 2>&1 & pids+=("$!")
nsenter --net="/proc/${server}/ns/net" python3 -c "${listen}" 8000 > /dev/null 2>&1 & pids+=("$!")
python3 -c "${listen}" 443 22 > /dev/null 2>&1 & pids+=("$!")
sleep 1

reach='
import socket, sys
s = socket.create_connection((sys.argv[1], int(sys.argv[2])), 2); sys.exit(0 if s.recv(2) == b"hi" else 1)'
# reaches FROM ADDRESS PORT
reaches() { in_space "$1" python3 -c "${reach}" "$2" "$3" 2> /dev/null; }
out=""
run() { out="$(bash "${script}" "$@" 2>&1)" && rc=0 || rc=$?; }
docker_user() { iptables -w -S DOCKER-USER; }

# The chain Docker itself adds: FORWARD asks DOCKER-USER first, then accepts.
iptables -w -N DOCKER-USER
iptables -w -A FORWARD -j DOCKER-USER

# 1. Without the rules everything is reachable, so a refusal below means something.
check "before: every address answers" 'reaches "${server}" 203.0.113.2 443 && reaches "${server}" 203.0.113.2 22 && reaches "${server}" 192.168.77.7 443 && reaches "${server}" 100.64.0.9 443 && reaches "${server}" 169.254.169.254 80 && reaches "${server}" 172.29.1.1 443 && reaches "${server}" 203.0.113.1 22'
run check "${subnet}"
check "check says what apply would do and changes nothing" '[ "${rc}" -eq 0 ] && [[ "${out}" == *"would fill"*"would send"* ]] && [ -z "$(docker_user | grep NOTES)" ]' "${out}"

# 2. With them, only 443 to a public address, and the other container.
run apply "${subnet}"
check "apply puts the rules in" '[ "${rc}" -eq 0 ] && [[ "${out}" == *"filled HCW-NOTES-OUT"*"sent ${subnet}"* ]]' "rc=${rc} ${out}"
check "443 on a public address still answers" 'reaches "${server}" 203.0.113.2 443'
check "80 and 22 on a public address are refused" '! reaches "${server}" 203.0.113.2 80 && ! reaches "${server}" 203.0.113.2 22'
check "a private address is refused, 443 included" '! reaches "${server}" 192.168.77.7 443'
check "a tailnet address is refused, 443 included" '! reaches "${server}" 100.64.0.9 443'
check "the metadata address is refused" '! reaches "${server}" 169.254.169.254 80'
check "the host itself is refused, by its bridge address and by its public one" '! reaches "${server}" 172.29.1.1 443 && ! reaches "${server}" 203.0.113.1 443 && ! reaches "${server}" 203.0.113.1 22'
check "the guard still reaches the notes server" 'reaches "${guard}" 172.29.1.2 8000'
check "the host still reaches the notes server" 'python3 -c "${reach}" 172.29.1.2 8000'

# 3. Again is no change; a changed subnet moves the jump and leaves no second one.
run apply "${subnet}"
check "a second apply changes nothing and prints nothing" '[ "${rc}" -eq 0 ] && [ -z "${out}" ]' "rc=${rc} ${out}"
run check "${subnet}"
check "check then prints nothing" '[ "${rc}" -eq 0 ] && [ -z "${out}" ]' "${out}"
run apply 172.29.9.0/24
check "another subnet replaces the jump" '[ "${rc}" -eq 0 ] && [ "$(docker_user | grep -c -- "-j HCW-NOTES-OUT")" -eq 1 ] && [[ "$(docker_user)" == *"-s 172.29.9.0/24"* ]] && [ "$(iptables -w -t mangle -S INPUT | grep -c 172.29)" -eq 1 ]' "$(docker_user)"
run apply "${subnet}"

# 4. Beside the other two roles' rules, none removes another's.
iptables -w -A DOCKER-USER -s 172.29.0.0/24 -m comment --comment "hcw-addons egress (roles/addons)" -j REJECT --reject-with icmp-port-unreachable
bash "${tailscale_guard}" apply > /dev/null
bash "${addons_clear}" guard DOCKER-USER "hcw-addons egress (roles/addons)" 172.29.0.0/24 > /dev/null
bash "${addons_clear}" unguard DOCKER-USER "hcw-addons egress (roles/addons)" > /dev/null
run check "${subnet}"
check "the add-ons' rebuild and the tailnet rule leave these rules alone" '[ -z "${out}" ]' "${out}"
iptables -w -A DOCKER-USER -s 172.29.0.0/24 -m comment --comment "hcw-addons egress (roles/addons)" -j REJECT --reject-with icmp-port-unreachable

# 5. A ufw reload empties DOCKER-USER (the add-ons' block declares it); the
#    hook that ufw runs afterwards is `apply`.
printf '*filter\n:DOCKER-USER - [0:0]\nCOMMIT\n' | iptables-restore -w --noflush
check "a ufw reload takes the jump away" 'reaches "${server}" 192.168.77.7 443'
run apply "${subnet}"
check "apply after it puts the jump back" '! reaches "${server}" 192.168.77.7 443 && reaches "${server}" 203.0.113.2 443'

# 6. remove takes out these rules only.
iptables -w -A DOCKER-USER -s 172.29.0.0/24 -m comment --comment "hcw-addons egress (roles/addons)" -j REJECT --reject-with icmp-port-unreachable
run remove "${subnet}"
check "remove takes the chain and the jump out, and the add-ons' rule stays" '[ "${rc}" -eq 0 ] && ! iptables -w -S HCW-NOTES-OUT > /dev/null 2>&1 && [[ "$(docker_user)" != *HCW-NOTES-OUT* && "$(docker_user)" == *hcw-addons* ]] && [ -z "$(iptables -w -t mangle -S INPUT | grep 172.29)" ]' "$(docker_user)"
run remove "${subnet}"
check "a second remove prints nothing" '[ "${rc}" -eq 0 ] && [ -z "${out}" ]' "rc=${rc} ${out}"

# 7. A boot before Docker, and bad arguments.
iptables -w -F FORWARD; iptables -w -F DOCKER-USER; iptables -w -X DOCKER-USER
run apply "${subnet}"
check "a missing DOCKER-USER is created" '[ "${rc}" -eq 0 ] && [[ "${out}" == *"created DOCKER-USER"* ]]' "${out}"
run apply "0.0.0.0/0; rm"
check "a subnet that is not one is refused" '[ "${rc}" -eq 2 ]' "rc=${rc} ${out}"

echo "${passed} passed, ${failed} failed"
[ "${failed}" -eq 0 ]
