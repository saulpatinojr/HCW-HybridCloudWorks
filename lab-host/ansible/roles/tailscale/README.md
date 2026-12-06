# tailscale

A second way for the owner to reach the lab host: over the owner's tailnet
(the private network Tailscale builds between the owner's own devices)
instead of the internet (issue 2140). Off until `tailscale_enabled` is true in
`group_vars/all.yml`; the owner's steps, from the tailnet settings to the
first `ssh hcw-lab-ts`, are in
[docs/runbooks/labs-host.md, "Reach the host over Tailscale"](../../../../docs/runbooks/labs-host.md#reach-the-host-over-tailscale).

## What it does

1. Installs `tailscale` from Tailscale's stable apt repository for the running
   Ubuntu release, at the version pinned in `tailscale_version`, and holds it
   there. The repository's signing key is refused unless its sha256 matches
   `tailscale_apt_key_checksum`.
2. Starts `tailscaled` and starts it at boot.
3. Reads the node's state. Only when the node is logged out does it read the
   auth key (`vault_tailscale_auth_key`, from the vault) and run
   `tailscale up` with it, so a spent one-time key never stops a later run.
   The key goes into a root-only temporary file under `/run` (a tmpfs, so it
   never reaches a disk) passed as `--auth-key=file:PATH`, never onto the
   command line, where `ps` would show it, and the file is deleted whether
   the join works or not. The task that writes it is `no_log`.
4. Joins as `hcw-lab`, tagged `tag:hcw-lab`, and holds the node's settings on
   every run with `tailscale set` (below).
5. Reads the node back and fails, saying what to do, unless it is Running,
   carries the tag and has the name.
6. Forwards tailnet TCP 22 to sshd on `127.0.0.1:22` with
   `tailscale serve --bg --tcp=22`, and serves nothing else. The order keeps
   a working path working: 22 is set or confirmed first, and a forward that
   is already there is never removed (`tailscale serve reset`, which would
   remove it with everything else, is never run). Then every other entry is
   turned off one at a time, with the command that made it plus `off`
   ([serve documentation](https://tailscale.com/kb/1242/tailscale-serve),
   "Turn off", read 2026-12-06). Something no `off` here removes, such as a
   Funnel, stops the run with its name and the forward left in place.
   "Forwards" means a plain TCP forward: one that terminates TLS or sends a
   PROXY protocol header on 22 is not something sshd can answer, so it is
   turned off with its own flags and set again plain. The readiness check
   runs on every real run, also one that changes nothing, so a node that has
   lost its state, tag or name since stops the run with the reason.

## Why a forward and not a listener

The hardening role's Arc gate has sshd listen on the loopback alone whenever
Azure Arc SSH is ready, and closes port 22 at ufw. A ufw rule admitting 22 on
`tailscale0` would reach nothing, because nothing listens there, and moving
sshd back onto every address would undo #1257. `tailscale serve` takes the
tailnet connection inside `tailscaled` and opens a new one to sshd on the
loopback, so:

- sshd keeps listening on the loopback alone, and ufw is not changed;
- sshd still checks the owner's key: Tailscale SSH (`--ssh`) stays off;
- a tailnet login reaches sshd from `127.0.0.1`, as an Arc login does, so the
  `alert-lab-ssh-login` alert does not page for it. The other side of that:
  in the host's logs a tailnet login and an Arc login look the same.

`tailscale serve` needs HTTPS certificates on in the tailnet (Tailscale's
[serve documentation](https://tailscale.com/kb/1312/serve), read 2026-12-05).
Without them the CLI waits on a consent page; the task gives up after
`tailscale_serve_timeout` seconds. A failed forward stops the run with the
command's own error and exit code, and points to `tailscale serve status`
and `journalctl -u tailscaled`; it names HTTPS certificates only when the
error does, or the command was cut off waiting.

## What the node takes and offers

Set in `vars/main.yml` (a security decision, not a per-run choice), on `up`
and again with `tailscale set` every run:

| Setting | Why |
| --- | --- |
| `--netfilter-mode=off` | In its default mode tailscaled puts jumps at the top of `INPUT` and `FORWARD` that accept everything on `tailscale0` and everything forwarded out of it ([netfilter modes](https://tailscale.com/docs/reference/netfilter-modes)). That would let the tailnet past ufw, and the host daemon's containers into the tailnet past the add-ons' `DOCKER-USER` rules. Off, ufw and the `host_firewall` chains decide alone. The same rules also drop packets that claim a `100.64.0.0/10` source on any interface other than `tailscale0` (a spoofed tailnet address); off, that filter is gone too. Nothing replaces it, and nothing needs to: no ufw rule names that range, so ufw's default refusal of incoming connections still drops such a packet, and the forward, the one thing offered to the tailnet, is taken by tailscaled from `tailscale0` itself, never from another interface. |
| `--accept-dns=false` | The host keeps systemd-resolved's stub; `host_firewall` refuses any other nameserver. |
| `--accept-routes=false` | No subnet route from another node is installed. |
| `--ssh=false` | sshd, with its pinned key, stays the only SSH server. |
| `--advertise-exit-node=false`, no routes | The host offers the tailnet nothing but the forward. |
| `--exit-node=` (empty) | The host sends nothing through another node: an exit node would carry all its internet traffic. Written out empty on `up` and `set`, as `--advertise-routes=` is, because `set` leaves a flag it is not given as it was. |
| `--shields-up=false` | Shields up would refuse the forward too. |

The workspaces cannot reach the tailnet: `host_firewall` refuses
`100.64.0.0/10` and `fc00::/7` (which holds Tailscale's
`fd7a:115c:a1e0::/48`) to the sandbox user, and its test probes both. Lab
jobs run with no network. The add-ons' `DOCKER-USER` rules allow them
Cloudflare on 443 alone. Coder's and Portainer's containers are on the host
daemon's bridges, whose forwarding Docker accepts, so with netfilter off they
could otherwise open a connection into the tailnet. This role stops that on
the host: a `DOCKER-USER` rule, first in the chain, refuses every forwarded
flow out through `tailscale0`, for IPv4 and for IPv6 where the kernel has it
(`files/hcw-tailscale-forward-guard`, put in before the join). The tailnet's
access rules stop it a second time: the runbook's rule gives `tag:hcw-lab`
nothing as a source.

The rule is kept in three places, because ufw's `after.rules` cannot hold it:
ufw loads that file with `iptables-restore -n`, and the add-ons' block in it
declares `DOCKER-USER`, which empties the chain on every load. A second block
there would empty the add-ons' rules in turn, or fail ufw's whole load on a
host without the add-ons. So the rule is put in by every run; again by
`/etc/ufw/after.init`, ufw's own hook, after every ufw start and `ufw
reload`; and at boot by `hcw-tailscale-forward-guard.service`, after ufw and
before Docker and tailscaled. The rule carries its own comment and the
script removes only that exact rule, and the addons role's clear script
removes only rules with its own comment, so neither removes the other's.

Both of the later places fail closed:

- **The hook.** ufw runs `after.init start` only once its own rules and
  policies are loaded, so a hook that fails cannot leave ufw unloaded. A
  failed apply fails the hook with a message, and ufw's start or reload
  then exits with an error that names it (a run's ufw task, or
  `ufw.service`), instead of carrying on without the rule.
- **The boot unit.** Docker requires it (`RequiredBy=docker.service`), so if
  the rule cannot be put in at boot, Docker and every container on the host
  daemon stay stopped, and `hcw-unit-failed@` raises the lab's unit alert.
  tailscaled does not require it, only starts after it, so tailnet SSH (sshd
  on the loopback, no container) is still a way in to fix it. The cost:
  until it is fixed, Coder, Portainer and the add-ons are down. The unit
  refuses a manual stop, because stopping it would stop Docker; re-apply it
  with `sudo systemctl reload hcw-tailscale-forward-guard`. A changed unit
  file is disabled and enabled again by the run, so a new `[Install]` line
  gets its link.

## The listener check

`tailscaled` listens on UDP 41641 on every address, opens short-lived UDP
ports to map it through a router, and runs its peer API on the tailnet
address. `privilege_checks` lets exactly those through while
`privilege_checks_tailscale_allowed` (group_vars: `tailscale_enabled`) is on:
UDP sockets `ss -p` names as `tailscaled`, and sockets on a tailnet address
that `ss -p` also names as `tailscaled`. Anything else on a tailnet address,
and TCP that `tailscaled` opens anywhere else, is still refused.

## Closing port 22 with the tailnet

`tailscale_ssh_public_closed` (group_vars) makes the hardening role's gate
close 22 to the internet whenever this node is Running and forwards tailnet
22 to the loopback, whatever the Arc agent says, and lets the arc role turn
Arc SSH off (`hardening_tailscale_ssh_path`, read in
`roles/hardening/tasks/arc_gate.yml` before this role runs). "Forwards" is
decided by one file, `tasks/ssh_path.yml`, which the gate and this role's
join both include, so the gate never counts on a forward this role would
then remove. The gate reads it before this role runs, so the run that
installs Tailscale leaves 22 as the Arc gate decides and the next one
closes it). Port 22 is already closed while Arc SSH is ready, so it matters
only without Arc SSH. Turn it on only after `ssh hcw-lab-ts` has worked.

## Taking it off

`-e tailscale_state=absent` with `tailscale_enabled` still true: clears the
forward, logs out, removes the container rule with its hook, unit and script,
unholds and purges the package, removes the repository, the key and
`/var/lib/tailscale`.

The run first checks that the host keeps another way in, because without the
tailnet the host may have none: with 22 closed to the internet and sshd on
the loopback alone, a removal could leave no way to log in. It goes ahead
only when the hardening role's Arc gate, which has already decided this
run's port 22, reads Azure Arc SSH as ready (`close`), or opens 22 at ufw
with sshd on every address (`open`). On an absent run the gate reads Arc
alone, so a host whose Arc agent reads Disconnected (`hold`) is refused
before anything is changed in the tailnet, with what to do: make Arc SSH
ready first (`tasks/absent_guard.yml`). The node stays listed on the admin
console's Machines page until the owner removes it there. Then set
`tailscale_enabled` to false. With `tailscale_enabled` false the role does
nothing at all, including removing an earlier install.

## Check mode

Changes nothing. On a host without the package (the first check after
`tailscale_enabled` is turned on, before any real run), the role says it
would install Tailscale and join, counts that as one change, and reads
nothing else, since there is no CLI to ask. With the package in place, the
status and serve reads run in check mode, and a node that is logged out, does
not forward tailnet SSH, or serves something else shows as changed; the
join, `set` and the forward do not run.

## Tests

`tests/tailscale-join.test.sh` runs `tasks/join.yml` against a stub
`tailscale` CLI (as root; CI's `lab-host role tests` job), and the removal
guard with the gate's facts given. `tests/hcw-tailscale-forward-guard.test.sh`
runs the container rule's script against real iptables in a network
namespace of its own, beside the addons role's rules. The tailnet path
of the Arc gate is in `roles/hardening/tests/ufw-closed-ports.test.sh`; the
listener allowance in `roles/privilege_checks/tests/listeners.test.sh`.

## Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `tailscale_enabled` | required | Whether the role does anything |
| `tailscale_version` | required | Package version, the same string for every release |
| `tailscale_apt_key_checksum` | required | `sha256:<hex>` of the armored repository key |
| `tailscale_state` | `present` | `absent` takes Tailscale off the host |
| `tailscale_auth_key` | `vault_tailscale_auth_key` | One-time, pre-approved, tagged auth key; read only to join |
| `tailscale_hostname` | `hcw-lab` | The node's name in the tailnet |
| `tailscale_tag` | `tag:hcw-lab` | The tag the key must carry |
| `tailscale_up_timeout` | `60s` | `tailscale up --timeout` |
| `tailscale_serve_timeout` | `60` | Seconds before the forward is given up |
| `tailscale_apt_key_url`, `tailscale_apt_key_path`, `tailscale_apt_repository_url`, `tailscale_cli_path`, `tailscale_state_dir` | see `defaults/main.yml` | Paths and sources |

The weekly pin check (`scripts/lab-pins-upstream.mjs`) reads the newest
`tailscale` in both the resolute and the noble Packages indexes on
[pkgs.tailscale.com/stable](https://pkgs.tailscale.com/stable/), and its bump
moves `tailscale_version` in `group_vars/all.yml` once that release is in both
releases' indexes, each checked against the SHA256 its `InRelease` lists. A
pin that either index lacks reads as unreadable, naming that release. The
host gets it when that pull request merges and `bootstrap.sh` runs; apt
upgrading the package restarts `tailscaled`, which drops tailnet sessions for a
moment (`docs/runbooks/labs-host.md`, "Running bootstrap over the tailnet").
