# ADR 0059: A saved key can be checked and used at once

**Status:** Accepted as built, and switched off. The owner's turning it on is the decision to use it
**Decision date:** 2026-12-30
**Owners:** Workload owner and architecture owner

## Context

A key pasted on [Integrations → Keys](https://hybridcloudworks.com/admin/integrations?tab=keys) goes to Key Vault (Azure's store for secrets). The server reads each key once, when a copy of it starts. A copy that is already running keeps the old key until it stops, so a new key showed "going live" for minutes or hours, and nothing said whether the service would accept it.

No timer in the site's code causes the wait. It is how Azure hands a Key Vault value to an app: [the platform looks the value up and passes it in as a setting](https://learn.microsoft.com/azure/app-service/app-service-key-vault-references#understand-rotation), and checks for a newer version within 24 hours. The page already asks Azure for an early check after each save, which reaches copies that start later and not the ones running.

The owner asked for a button that checks a saved key with its service and puts it in use straight away, with a way back.

## Purpose and decision drivers

- A new key is proved before anything depends on it.
- A failed attempt never takes away a key that works.
- The old way stays whole, and one switch returns to it.
- No key is shown, logged or copied to a second store.

## Decision

1. **A switch, off until the owner turns it on.** It is on the Keys tab and is kept in the database (`admin_config`, `secret_activation`). No record means off. While it is off each running copy of the server only looks at the switch now and then (and once when it starts, for up to two seconds); nothing else below runs, and keys go live as they always did.
2. **The server may read a saved key from Key Vault itself.** `functions/src/lib/secret-activation/vault-reader.js` is the only code that does, for names in the catalogue only. No new permission was needed: the app's identity already holds *Key Vault Secrets User* so that Azure can fill in its settings. The page still has no way to show a key.
3. **Check first, then use.** The key is tried with its own service, by the same call the service's Test makes where there is one. Accepted: this copy of the server uses it at once, and the other running copies follow within about 45 seconds of their next request. Refused, or no answer: nothing that works is changed. If another value is saved, or the switch is turned off, while the check runs, its result is thrown away.
4. **A refused key does not catch up with us later.** Azure will hand the newest saved version to copies that start later, refused or not. So when a key is refused, the earlier versions are tried, newest first (up to five of each key, eight tries and 45 seconds in all), and the record names the first one the service still accepts; a copy that was given the refused key uses that instead. A copy running any other key is left alone. If the service stops answering part-way, the version it could not judge is named, and the page says so. A copy that has just started waits up to two seconds to learn this. If the key, or the other half of its pair, is saved again or replaced straight in Key Vault, the record is set aside.
5. **Two halves go together.** A client ID and its secret are always read, checked and put in use as one pair, or not at all.
6. **Six keys are left out,** and the page says why. `CF-ORIGIN-SECRET` and `CLIENT-IP-SALT` are read once when the server starts, and the first must change in Cloudflare at the same moment ([runbook](../runbooks/origin-secret-rotation.md)). Amazon's two and Plaud's two are pairs that nothing here can check, so the site could not tell whether the two saved halves belong together.
7. **One attempt at a time for each key** (not for each pair). A second press is refused while the first runs, and pressing again after success gives the same answer without asking the service again.
8. **Every attempt that starts writes two audit rows** (asked for, and how it ended), and each change of the switch writes one. A press refused because the switch is off, or because the key is already being checked, starts nothing and writes none. They hold names, dates and outcomes, never a value.
9. **Super admin only.** No agent key may call it.

## Consequences and accepted risks

- Key Vault values are now read by the site's code, not only by Azure on its behalf. Before this, "nobody can read a key back" rested on there being no such code. It now rests on that one file never returning a value to a route, which tests hold. Someone who took over the server could already read every key in use, and with the same permission every key in the vault; that is unchanged.
- A few keys have no service that can confirm them (for example the Azure AI Speech and StreamYard keys). They are activated on their shape alone, and the page says so.
- Between saving a key and activating it, a copy of the server that starts fresh can be handed the new key by Azure before anything has checked it. That was so before, and the same is true after a check that got no answer. With the switch on, a save is followed by the check at once, so the gap is seconds; for a pair it lasts until **Activate now** is pressed.
- The earlier key that is fallen back on can be one the owner meant to retire, if the service still accepts it. So a leaked key is revoked at the service first ([runbook](../runbooks/credential-compromise.md)); a version disabled in Key Vault is skipped as well.
- Saving another value sets the fallback aside until that value is activated. A copy that starts in between uses what Azure gives it.
- One refused key can mean up to nine calls to the service. For YouTube each counts against the day's quota.
- When both halves of a pair are bad, or one was refused before, the row of a good half can show an error until the pair is accepted.
- "Checked" means the service accepted the key, not that the key may do everything the site needs.
- Until a copy of the server has followed, it still uses the old key. When replacing a key, delete the old one at the service a few minutes after activating, not before.
- How each attempt ended, each save of a key and each change of the switch are listed in **Platform settings, Change history** under **API keys**, for a super admin only. Rows are kept for 90 days. The last attempt for each key is also in its details.

## Turning it off

Turn the switch off on the Keys tab. No stored key changes and nothing is restored. Copies that are running keep the keys they have; copies that start later take what Azure gives them, which is the newest saved version. If that version is one a service refused, save a correct key first.

## Alternatives considered

- **Restart the server after each save.** It would stop jobs that are running, and needs a permission the app does not have.
- **Wait less.** The wait is Azure's, not a timer of ours that could be shortened.
- **Keep keys in the database.** A second store of secrets, with weaker protection.
- **Use the pasted value directly, without reading Key Vault.** It works only at the moment of saving and only in one copy of the server; a key already waiting could not be activated.

## Validation and revisit triggers

`secret-activation.test.js` covers accepted, refused and unanswered keys, both halves of a pair, repeated and simultaneous presses, a save or the switch during a check, two bad keys in a row, a key replaced outside the tab, a server that starts between two saves, the switch off, and turning it off after use. Revisit if Azure gives running apps a new Key Vault value by itself, or if a key ever needs a reader outside this file.
