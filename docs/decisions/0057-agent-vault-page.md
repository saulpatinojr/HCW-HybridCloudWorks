# ADR 0057: The admin portal can read the agents' notes, write to them and pause an agent

**Status:** Accepted (the owner approved the plan on 2026-12-28)
**Decision date:** 2026-12-29
**Owners:** Workload owner and architecture owner

## Context

The owner's two agents, Muse Koda and Claude Duet, share one Obsidian vault (a folder of notes) served from the lab host ([ADR 0032](0032-learner-labs-platform.md), amendment of 2026-12-28). Until now the owner could read it only in Obsidian, and could stop an agent only on the host. The owner asked for a page in the admin portal to read, direct and control.

The host was built with that in mind. Its guard (the small program that decides who may write where) already accepts one more key, for the site, and has a switch for each agent.

## Purpose and decision drivers

- The owner can see what both agents are doing, and stop one, from a phone.
- An agent can never lift its own pause.
- The site never becomes a second copy of the notes.
- A break-in on the site can do as little as possible in the vault.

## Decision

1. **The owner's own role for everything.** Each route asks for `super_admin`, reads included. None is in an agent key's list, so every agent key is refused.
2. **Read live, store nothing.** Each visit asks the lab host. No note, and no list of notes, is kept in the site's database.
3. **The site writes in one folder, `From Owner/`.** The server checks it, and the guard on the lab host checks it again. Such a note is marked `via: Admin portal`. The site can delete nothing.
4. **The switches can only take away.** The page can pause an agent or stop its writing, and undo that. The master setting stays `agent_notes_writes_enabled` in the lab host's playbook, changed by a pull request, and the page says so when it is off.
5. **A save checks for someone else's first.** It carries the version that was opened, and is refused when the note has changed since.
6. **One key, held in two places:** `AGENT-NOTES-SITE-KEY` in Key Vault and `vault_agent_notes_site_key` in the lab host's vault, with the same value. The owner makes it. It has a 180-day reminder. It is not named `MCP_…`, because the AI engine can send a setting with that prefix to an address an editor types.
7. **The address is written in the code**, not in a setting, so the key can only ever go to the lab host. Redirects are not followed.
8. **A switch or a save leaves one audit row**, written before it is sent and without the note's name or text. Log lines carry a code only.

## Consequences and accepted risks

- Someone who takes over the site's server, or the owner's sign-in, could read these notes, write as the owner in `From Owner/`, and undo a pause. They could not change an agent's own notes, delete anything, or turn writing on while the master setting is off. The vault's rules tell both agents that a note is never an approval.
- The notes server has no "save only if unchanged", so two saves within a few seconds can still cross. The lab host takes a snapshot every five minutes; if none fell in between, the earlier text is lost. Only the owner saves here, so this needs two open tabs, or Obsidian open beside the page.
- Gemini (ADR 0032, the same amendment, items 8 and 9) has the same two switches and its own Now note on this page. The page shows it once the lab host has a key for it.
- When the lab host is down the page shows nothing and no switch can be used from it. The switches live on the lab host, so a pause already set stays set.
- Until the owner has put the key in both places, the page says so and the agents work as before.
