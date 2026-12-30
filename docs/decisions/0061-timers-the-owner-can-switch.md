# ADR 0061: The owner switches some timers in Admin, and Terraform keeps the rest

**Status:** Proposed (the owner asked on 2026-12-30 for the settings of Admin to be made in Admin, with a button; which timers that covers is decided here and is the owner's to approve)
**Decision date:** 2026-12-30
**Owners:** Workload owner and architecture owner

## Context

Each timer on the server does its work only when two settings of the Function App allow it: a master switch, and one flag for that timer. Both come from Terraform (`schedulers_master_enabled` and `enabled_timers`). Turning on the collection of Bee voice notes therefore took an edit in HCP Terraform, a run and a confirmation, for something the owner sees as a setting of a page.

The owner asked that what configures Admin be done in Admin, with a button and with no script or infrastructure change.

## Purpose and decision drivers

- A choice about what the site collects or prepares is made on a page.
- One press can't start something that deletes, publishes or sends.
- There is still one switch that stops everything, outside the site.
- Until the owner chooses, nothing changes.

## Decision

1. **Seven timers get a switch** on [Integrations → Setup](https://hybridcloudworks.com/admin/integrations?tab=setup): Bee voice notes, Search Console, the weekly newsletter draft, news feeds, blog listings, podcast feeds and the link check. Each one only reads from outside or prepares something for the owner to look at.
2. **The choice is kept in the database** (`admin_config`, `timer_switches`), with when it was made. The first press writes it; a change is written only over the version that was read, so two presses can't lose each other.
3. **The owner's choice stands in place of that timer's flag.** With no choice, the flag decides, so nothing changes on the day this is deployed.
4. **The master switch is above both.** Nothing on the page can lift it, and the page says when it is off.
5. **When the choice can't be read, the flag decides.** A database that is down for a minute neither stops a timer that Terraform has on nor starts one that it has off.
6. **A timer that deletes, publishes, sends to subscribers or keeps the site running is not on the list.** Adding one is a change to `functions/src/lib/timers/timer-switches.js`, in review, and a test holds each entry to a timer that exists.
7. **Super admin only, no agent key, and each change writes an audit row.**

## Consequences and accepted risks

- For these seven, `enabled_timers` no longer says by itself what runs. The page does, and the runbooks say so.
- Each run of one of the seven reads one small document first.
- The overdue-timer alert needs no change. It watches whether the server starts each timer. One that is switched off still starts, and stops at once.
- A timer that the owner switches on and Terraform has off is outside what a cold rebuild brings back from code. It comes back with the database.

## Alternatives considered

- **Let the site change its own app settings.** It would need permission to change the Function App, which opens far more than a timer, and the next Terraform run would undo it.
- **A switch for every timer.** Some of them delete old records or send to subscribers. One press is too easy for those.
- **Leave it in Terraform.** It is safe, and it is what the owner asked to be rid of.

## Validation and revisit triggers

`setup.test.js` covers no choice, each choice, the master switch, an unreadable database and two presses at once. Revisit if a timer outside the list is asked for, or if a second person administers the site.
