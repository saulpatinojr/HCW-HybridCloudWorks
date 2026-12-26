# ADR 0054: A certification's evidence can be shown publicly, one ticked item at a time

**Status:** Accepted (the owner chose "only items I tick" on 2026-12-26)
**Decision date:** 2026-12-26
**Owners:** Workload owner and architecture owner

## Context

A certification in the admin keeps evidence: links (a transcript page, a badge page) and documents kept in the Doc Vault (the private shelf in the admin for files and writing). Until now none of it could reach a visitor. The Doc Vault's rule was "never shown on the public site", held by tests, and every one of its routes needs the publisher role.

The owner asked for the public About page to show a certification's evidence in a window, with documents opened inside the page, and for a certification to list its prerequisites (other certifications) as links.

Evidence often holds things that must stay private: a score report, a candidate number, a home address on a transcript. So "show the evidence" cannot mean "show all of it".

## Purpose and decision drivers

- Nothing private becomes public by accident. Everything that exists today stays private.
- The owner decides item by item, and can take the decision back at once.
- The Doc Vault stays private in every other way. One narrow way out, not a general one.
- A lower admin role cannot make a vault document public.

## Decision

1. **A tick per item, off by default.** Each evidence link and each Doc Vault reference on a certification may carry `public: true`. No tick means private, so every item saved before this decision is private.
2. **Only the publisher role can let a vault document out.** Saving a certification needs the editor role. A save that newly ticks a Doc Vault document also needs the publisher role, the vault's own role, and so does displaying a hidden certification whose documents are already ticked. A save that leaves a ticked document on the certification is written only if the certification has not changed since the save read it (otherwise it answers "reload and save again"), so an editor's save cannot put back a tick the publisher has just removed. An editor can still tick a link, which is only an address the editor typed.
3. **The public list carries ticked items only.** When the certification list is published, each displayed certification gains `evidence`: its ticked links, and its ticked files that can be shown, as a name, a kind and two ids. Unticked evidence never reaches the list.
4. **One anonymous route serves a ticked file**, `GET public/certifications/{certId}/evidence/{documentId}/{attachmentId}`. On every request it reads the stored records and serves the file only when the certification is displayed, that exact reference is on it and ticked, its document is not in Trash, and the file is a kind a browser can show (PDF, PNG, JPG, GIF, WebP, plain text). Everything else is the same 404. So unticking, hiding the certification or moving the document to Trash closes the file at once, with no publish.
5. **Shown, not offered for download.** The file is sent to be displayed in place, with headers that stop it running or loading anything and stop another site framing it, and the page shows no download control.
6. **Prerequisites are links, one way.** A certification keeps the ids of the certifications that come before it. Adding B to A changes nothing on B. The public list carries only prerequisites that are themselves displayed.
7. **Only stored files, not text documents.** A text document in the vault cannot be ticked. Office files and HEIC pictures cannot either, because a browser cannot show them; the owner saves such a file as a PDF first.

## Consequences and accepted risks

- **A visitor who can see a file can keep it.** A browser that displays a document can also save it. Leaving out the download control does not change that. The tick is the control: tick only what is fine to be public.
- The Doc Vault's "never public" rule now has one named exception. The test that holds the rule lists the one module that implements it, with this record as the reason.
- A ticked file's address is public and stable while it is ticked. It is not listed anywhere but the published certification list, and it tells search engines not to index it.
- An agent key saves certifications with the editor role, so it can tick a link and cannot tick a document.
- The route is anonymous, so anyone can request it. Each request costs three small reads and, for a ticked file, one file read. It has no cache, so that unticking takes effect at once.
- A file's name in the vault becomes public with the file. The owner should name ticked files accordingly.
- Changes to ticks and prerequisites appear on the public page after **Publish snapshot**, like every other change to the certification list. Unticking closes the file itself immediately; the published list may name it until the next publish, and the page then says the document is not available.
- Some phone browsers do not draw a PDF inside a page. The window offers to open the document on its own page instead.

## Alternatives considered

- **Show all evidence.** Refused: it would publish private documents the moment the feature shipped.
- **Links only, no documents.** Safe, but it does not give the owner the in-page document viewer that was asked for.
- **Copy a ticked file into the public media container.** A copy is a second source: unticking would have to delete it, a failed delete would leave it public, and the copy would be cached. Reading the private file through a checked route has no copy to forget.
- **A signed, expiring address per view.** More moving parts for no gain here: the content is public by the owner's choice while ticked.
- **Prerequisites in both directions** ("required for" on the other certification). The owner chose one-way; it can be worked out from the same data later without a change to what is stored.

## Validation and revisit triggers

Tests hold: the tick is kept only when exactly `true`; at the save route, an editor's create or save that ticks a vault document, points a ticked row at another document, or displays a hidden certification with a ticked document is refused and writes nothing; the published list never carries unticked evidence, a blob path or the private field; the route answers the same 404 for an unticked file, a hidden or missing certification, a file the certification does not list, a document in Trash and a kind that cannot be shown, and reads no bytes in those cases; unticking closes the file on the next request; a prerequisite is never the certification itself, never listed twice, and left out of the public list when it is hidden or deleted.

Revisit if the route sees abusive traffic (add a rate limit or a short cache and accept the delay on unticking), if another Page wants to show vault files publicly (that is a new decision, not a reuse of this one), or if the owner wants download offered.

## Related decisions and references

- [ADR 0033](0033-contentforge-alignment.md), section 1, how the published certification list reaches the About page
- [Doc Vault runbook](../runbooks/doc-vault.md), "How 'never public' is enforced" and "Show a document on the public site"
