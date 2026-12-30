# ADR 0058: Bee voice notes come into the Second Brain, and conversations only when kept

**Status:** Accepted (the owner chose part 1 of the plan on 2026-12-29)
**Decision date:** 2026-12-29
**Owners:** Workload owner and architecture owner

## Context

The owner wears a Bee, a small recorder that writes down what it hears. It records while its button is on, keeps the text and deletes the sound. The owner asked for its notes and conversations in the [Second Brain](../architecture/second-brain.md), connected like the site's other services.

Two facts shape the design. Bee's token has no narrower form: one token opens the whole account and can also change and delete. And a recorder hears other people, employers and clients, whose words don't belong on this site.

## Purpose and decision drivers

- A spoken idea reaches the Inbox with no steps in between.
- Nothing another person said is stored unless the owner read it and pressed **Keep**.
- A break-in on the site can do as little as possible in the Bee account.
- The owner can take a note back completely.

## Decision

1. **It lives in the Second Brain, not the Recording Hub.** The Second Brain opens for the owner's own account only; the Recording Hub opens for any editor.
2. **Voice notes come in by themselves.** A timer, `collectBeeNotes`, asks Bee every 30 minutes what changed and saves each new voice note as an Inbox note. It starts switched off.
3. **Conversations are shown live and stored only on Keep.** The Bee view reads them from Bee each time. **Keep** saves the summary, which can be edited first; the transcript is added only when it is ticked. **Dismiss** stores Bee's id for the conversation and no words. Speakers are shown as "Speaker 1" and "Speaker 2", never by name.
4. **Hold words come first.** The owner keeps a private list of names that must stay out. A voice note with one of them is not saved; its id joins the waiting list and the owner decides. Until the list has at least one word, nothing is collected. The list is stored in the owner's part of the database and never in this public repository.
5. **The site only reads from Bee.** Every call is a GET to one of three lists or one item of two of them, through one function in one file. A test reads the source and fails if another method, path or caller appears. Photos, places, calendar and mail briefs, facts and insights are never asked for, and a conversation's place, which Bee sends with it, is dropped on arrival.
6. **A Bee note stays with the owner until it is filed.** While it is in the Inbox, the Obsidian plugin and every agent key get a Second Brain in which it doesn't exist. A recovery copy of one is hidden too. Moving it out of the Inbox ends that from then on: an agent key is not shown what the note said before. Moving it back in hides it again, and Obsidian moves its file to the trash.
7. **Delete for good.** A Bee note can be removed with its history, its recovery copies, the stored copies of its saves and its search entry. Obsidian is told that the id is gone and moves its file to the trash. A mark with no words in it stays behind, so the collector doesn't bring it back.
8. **No AI.** Nothing here calls a model. A Bee note is used by one only when the owner asks a question in **Ask** or picks the note for a draft, as with any note there.
9. **One token, in Key Vault as `BEE-API-TOKEN`.** The owner makes it with Bee's own command-line tool and pastes it on Integrations → Keys. It has a 180-day reminder, and the timer says once on Telegram when Bee stops accepting it.

## Consequences and accepted risks

- Someone who takes over the site's server could read, change or delete everything in the owner's Bee account until the token is revoked. The site's own code can't, but the token could.
- Hold words catch what was written down, not what was said. A name that Bee heard as another word gets through, and so does a client missing from the list. The best protection is not to record there.
- A name spoken aloud stays in a summary or a transcript. The owner can edit it before **Keep**.
- Recording other people can need their consent. That is the owner's to get.
- Bee's terms allow personal use only. Private notes fit that as read; using them for public posts is a separate question for Bee.
- A deleted note stays in the site's backups until they run out, about 35 days. Obsidian's own trash and sync history are the owner's to empty.
- Bee can change or stop its service. Notes that were saved stay.

## Alternatives considered

- **A Connect button that pairs with the Bee app.** It works only by presenting this site to Bee as Bee's own tool, and no public way to register another app was found.
- **Saving every conversation and letting the owner delete.** Refused: other people's words would be stored before anyone looked.
- **Bee's own connection for assistants (MCP).** It can write to the account and would hand the notes to a model.

## Validation

`functions/src/lib/bee/*.test.js`, run with made-up notes. No call was made to a real Bee account while it was built, so the first **Test** and the first **Collect now** are the owner's; [the runbook](../runbooks/bee.md) says what to look for.
