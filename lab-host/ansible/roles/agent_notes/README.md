# agent_notes

One Obsidian vault (a folder of notes) that the owner's two agents, Muse Koda
and Claude Duet, share. Their folders and keys use the short names Koda and
Claude. Each can see what the other is doing, and there is a history
of both. Owner decision 2026-12-28; ADR 0032, amendment of that date. It is not
part of the labs, and learners never reach it.

"Vault" means three things on this host. HashiCorp Vault is the `vault` role.
The Ansible vault is the encrypted file that holds this host's keys. The
Obsidian vault is these notes, which is why this role is called
`agent_notes`.

## What it does

```text
Koda (its own key) ─────┐
                        ├─ Caddy ─ guard ─ notes server ─ Obsidian Sync ─ the owner's devices
Claude (signs in once) ─┘                       │
                                                └─ saved versions, on the host only
```

1. **The notes server**, `hcw-agent-notes-server`, is
   [Vault Cortex](https://github.com/aliasunder/vault-cortex), an open-source
   program that keeps a copy of the vault in step through Obsidian Sync and
   offers it to the agents as tools. It runs by digest, on `127.0.0.1:18092`.
   Before it is pulled, the role checks that the publisher signed that digest
   ("Who built it", below).
2. **The guard**, `hcw-agent-notes-guard`, is `files/guard/`, a short
   program in front of the tools, on `127.0.0.1:18091`. The notes server can't
   limit which folder an agent writes to, so the guard does: each agent writes
   under its own name, may add (never change) logs, decisions and project
   pages, and can't delete anything. A tool that the guard doesn't list is
   refused. `scripts/lab-host-agent-notes-guard.test.mjs` runs its rules.
3. **The route**, `/etc/caddy/conf.d/30-agent-notes.caddy`, serves
   `agent-notes.lab.hybridcloudworks.com`. `/mcp` and `/control` go to the guard, the
   sign-in pages go to the server, and everything else is a 404. The wildcard
   DNS record and certificate already cover the name.
4. **The version keeper**, `hcw-agent-notes-history.timer`, saves every change
   as a version every five minutes, in `/var/lib/hcw-agent-notes`. Neither
   agent can reach it.
5. **The egress rules**, `hcw-agent-notes-egress`, let the two containers
   connect only to each other and to port 443 on public addresses ("Where they
   can connect", below).

## The four keys

The role refuses to run until all four are in the host's vault. The first
three are 48 random letters and digits, each different, made in the owner's
password manager.

| Key | What it is | Who uses it |
| --- | --- | --- |
| `vault_agent_notes_server_token` | The master key of the notes server | The owner only, on the Obsidian sign-in page |
| `vault_agent_notes_claude_secret` | Approves Claude's connector | The owner, once, on the approval page |
| `vault_agent_notes_koda_key` | Koda's own key | Koda, from its secure key box |
| `vault_agent_notes_obsidian_password` | The encryption password of the shared Obsidian vault | The notes server |

The guard refuses the master key, so an agent that was given it by mistake
gets nowhere. PowerShell, one line per key, with the value on the clipboard
when you press Enter (`lab-host/README.md`, "Setting a key"):

```powershell
(Get-Clipboard -Raw) | ssh hcw-lab "sudo -n /usr/local/sbin/hcw-vault-set vault_agent_notes_server_token"
```

## The site's key

A fifth key, `vault_agent_notes_site_key`, is optional. It is for the owner's
admin portal on hybridcloudworks.com. **While it is not set, the site has no
way in:** `/control` answers 404 and nothing else changes. Make it like the
other three (48 letters and digits, different from all of them).

The site and this host must hold the same value, so replace both in one go,
**this host first**: the site may test a key as it is saved, and one the host
does not have yet is refused.

1. Make the key in the password manager and keep it there. Copying anything else
   replaces the key on the clipboard, so copy it again for step 3.
2. Set it here with the line above and run `bootstrap.sh --tags agent_notes`.
3. Paste it on
   [Integrations → Keys](https://hybridcloudworks.com/admin/integrations?tab=keys)
   (**Agent Vault: site key**) and save.
4. After a few minutes, press **Test** on the
   [Agent Vault card](https://hybridcloudworks.com/admin/integrations?tab=services&group=labs&service=agent-notes).
   It says whether the two match.

With it set, the site can:

- read the notes;
- write in `From Owner/`, and nowhere else, while writing is on. Those notes
  get `via: Admin portal`, and no `agent`;
- read `/control`: whether writing is on, each agent's switches and the last
  50 writes and refusals since the guard started;
- set two switches for each agent: `paused` (it can neither read nor write)
  and `writes`.

**The switches can only take away.** `agent_notes_writes_enabled` stays the
master setting, and nothing on the site changes it. A choice is kept in the
volume `hcw-agent-notes-switches`. If that file can't be read, both agents may
only read until the owner sets the switches again. If a pause can't be saved,
it still holds until the guard restarts, and `/control` says so. To clear them on the host:
`sudo hcw-agent-notes reset-switches`.

## Who built it

Vault Cortex's publisher signs a list of its images' digests for each release
([its SECURITY.md](https://github.com/aliasunder/vault-cortex/blob/v1.11.1/SECURITY.md),
"Release Signing"). On every run the role checks that signature with cosign (a
tool that checks who signed a file) and then that our pinned digest is on the
list for our tag. If either is wrong, the run stops and nothing is pulled. The
guard's Node.js image has no such list and is held by its digest alone.

## Where they can connect

`files/hcw-agent-notes-egress` refuses every new connection from the two
containers except to each other and to TCP 443 on a public address. Private
networks, the tailnet, a cloud's metadata address and this host itself (its
web server and SSH) are refused. The rules
come back after a reboot and after a ufw reload.
`tests/hcw-agent-notes-egress.test.sh` tries it with real connections.

They are not limited to Obsidian alone. Obsidian names its servers
(`sync-xx.obsidian.md`), says that their number keeps growing and gives no
addresses ([Obsidian's page](https://obsidian.md/help/sync/security)), and
this firewall knows addresses only.

If the notes stop syncing, read what is refused (bash, on the host):
`sudo iptables -L HCW-NOTES-OUT -v -n --line-numbers`.

## Which Obsidian account

The one that owns the shared vault. The server syncs one vault, by its name, but the sign-in it keeps covers the whole account, and this host
runs other people's code. Two things limit what a break-in could read:

- the shared vault has an encryption password that no other vault has;
- every other synced vault on the account is end-to-end encrypted, and its
  password never goes on this host.

If the host may have been broken into, first change the password and press
**Log out everywhere** on the [Obsidian account page](https://obsidian.md/account),
then check that the vaults and their sharing are as they should be.

## Everyday commands

Bash, on the host:

| To | Run |
| --- | --- |
| See the state, the last writes and the last versions | `sudo hcw-agent-notes status` |
| See one note's versions | `sudo hcw-agent-notes history "Koda/Now.md"` |
| Bring back the version before this one | `sudo hcw-agent-notes restore "Koda/Now.md" previous` |
| Clear the switches set from the site | `sudo hcw-agent-notes reset-switches` |
| Cut both agents off at once | `sudo docker stop hcw-agent-notes-guard` |

The last one holds until the next `bootstrap.sh` run. To keep them off, set
`agent_notes_enabled: false` in `group_vars/all.yml`, merge and run
`bootstrap.sh --tags agent_notes`. The notes and versions stay.

- **Turn writing on or off:** `agent_notes_writes_enabled` in
  `group_vars/all.yml`, by pull request, then the same run.
- **Replace a key:** set the new value with the line above, then run
  `sudo HCW_REPO_REF=HEAD /opt/hcw-src/lab-host/bootstrap.sh --tags agent_notes`.
  A new server token also signs Claude out.
- **Update the server:** read the release's changes first, then move
  `agent_notes_server_image_tag` and its digest together, to a line of that
  release's `digests.txt`. Nothing moves them
  by itself, and `latest` is never used.
- **Remove it for good:** turn it off as above, press **Log out everywhere** on the
  [Obsidian account page](https://obsidian.md/account) (every device then has
  to sign in again), then delete the four volumes
  `hcw-agent-notes-vault`, `hcw-agent-notes-index`, `hcw-agent-notes-sign-in`
  and `hcw-agent-notes-switches` and the folder `/var/lib/hcw-agent-notes`. That
  last step can't be undone. Obsidian doesn't say whether changing the
  password ends a server's sign-in, so logging out everywhere is the step that
  counts.
