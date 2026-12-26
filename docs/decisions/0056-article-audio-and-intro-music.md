# ADR 0056: Articles can be listened to in the owner's voice, and episodes can open with music

**Status:** Accepted (the owner approved the plan on 2026-12-26)
**Decision date:** 2026-12-26
**Owners:** Workload owner and architecture owner

## Context

ElevenLabs already reads the podcast and the Learning section aloud (ADR 0055). The owner asked for three more things from the same plan: a "Listen to this article" player, their own voice, and a short piece of intro music. They also asked that agents no longer see how much prepaid Claude credit is left.

Two facts shaped how. The plan's credits are shared: a long article uses as many as a podcast episode. And ElevenLabs ends its built-in "Default" voices on 31 December 2026, so a voice of the owner's own is also the safer choice.

## Purpose and decision drivers

- Nothing is spent, and nothing goes on the public site, without the owner's own press.
- An article taken down is silent at once.
- Articles cannot use up what the podcast and Learning need.
- An episode that has been paid for is never lost because of its music.

## Decision

### Listen to this article

1. **Two presses, both the owner's.** Make audio reads the article and keeps the result privately. Put it live gives it to readers. Both need the publisher role, and no agent key can do either.
2. **The article's own words are read.** No AI rewrites them. Code and tables become one short spoken note, pictures and web addresses are left out, and text in square brackets loses the brackets, because the voice treats a bracketed word as an instruction.
3. **Blog, news, code and framework articles only.** An interview would put a guest's words in the owner's voice, and an architecture page is made of many small pieces.
4. **The sound file is private.** It is in the private `content` storage container, in a folder no upload or other route may use. One public route hands it out, and it reads the article first: live, and this recording its live one. Taking the article down, removing the audio or putting newer audio live closes the old address at once; a browser may keep what it already fetched for five minutes.
5. **The file is deleted** when the audio is removed or replaced, or when the article is deleted for good. An article that is only taken down keeps its file, out of reach, so that putting the article back does not cost the credits again.
6. **Edits are noticed.** A fingerprint of the spoken text is stored with the audio, so the admin page can say it is out of date. Readers keep the old audio until the owner replaces or removes it.
7. **One voice, chosen by the owner, with no fallback.** Until an Article voice is saved, nothing is read.
8. **A monthly limit for articles**, 20,000 credits until the owner changes it, counted from what ElevenLabs really billed, failed attempts included. The plan's own credits are checked as well. One article is read at a time, so two readings cannot both fit into what is left. Only a publisher may change the voice or the limit.
9. **Eleven v4 reads articles**, because it is closer to a cloned voice at the same price. The podcast and Learning stay on Eleven v3.
10. **The licence rule of ADR 0055 applies:** audio made on the free plan, or on a plan that was not recorded, cannot go live.

### Intro music

11. **Described, listened to, then saved.** ElevenLabs makes 3 to 10 seconds of instrumental music from the owner's description. A new attempt never changes the saved music.
12. **Two switches, both off to begin with:** one for the podcast, one for Learning. Only new episodes get the music.
13. **The music is brought to the episodes' exact sound format,** faded and levelled, then joined in front. If it cannot be added, the episode is saved without it and its record says so.
14. **Not on the free plan,** which gives no right to use the music here.

Added the same day, after the owner asked to use a file of their own:

- **An uploaded file can be the intro.** The browser opens the file, and only the 3 to 10 seconds the owner chooses are sent to this site. They get the same levelling and fade and become the newest music to listen to. This uses no credits and nothing goes to ElevenLabs.
- **Or it can be described, to make new music in its style.** A separate press sends that same part to ElevenLabs, whose answer fills in the description. The owner edits it and presses Make. It costs what making music of that length costs; ElevenLabs checks the file for copyrighted music and keeps half if it finds some, and that charge is recorded too. ElevenLabs' page for this names no plan, but its guide for developers calls it an enterprise feature. The owner tried it on 2026-12-26 and it works on this site's plan. If ElevenLabs ever refuses it, the message says what to do instead.
- **Making and describing share one claim,** so only one paid piece of work runs at a time.
- **The rights are the owner's to know.** The page says to use only music they made or may publish. Nothing here can check it for a file that is used as it is.

### Also

15. **Podcast recordings get an address of their own each time.** Before, a remade episode reused the old address, which browsers may keep for a year, so a listener could hear the old recording. The replaced file is deleted. If a remake writes a new script but its voice fails, the old file is kept in storage and nothing links to it.
16. **An agent key no longer sees the prepaid Claude credit:** not the balance, not what is left, not the warnings about it. This covers the Cost page, its settings, the Dashboard and the alert log. A person still sees everything.

## Consequences and accepted risks

- ElevenLabs holds a copy of the owner's voice once the owner makes one there. Anyone with the account or its key could make it say anything, so the key's credit limit and restricted permissions matter more than before.
- The ElevenLabs key needs access to Music before the first intro can be made.
- An article's audio does not change when the article does. The admin page says so; a reader is not told.
- The price of music is worked out from the credits, so the Cost page's figure for it is an estimate.
- No request was sent to the real ElevenLabs service while this was built. The requests follow its documentation and were tested against a stand-in.

## Going back to the old server

The older server ignores the new fields and settings. The older server does not send the player's address, so articles show no player.

## Related

[ADR 0055](0055-claude-first-and-ai-costs.md), [ADR 0029](0029-podcast-hosting-and-audio-surface.md), [ADR 0039](0039-cost-page.md) and [ADR 0038](0038-koda-admin-access.md) (what an agent key can read).
