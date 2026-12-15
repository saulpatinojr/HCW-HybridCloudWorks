# Sample vault notes

Made-up notes that show what each creator writes under the
[vault convention](../vault-convention.md). Nothing here is
real data. The four `reference-*` files are written by the convention code
itself, and `obsidian-plugin/test/vault-convention.test.mjs` fails when they drift from it; to
rewrite them after a deliberate rule change, run
`UPDATE_SAMPLES=1 node --test test/vault-convention.test.mjs` (bash) from the
`obsidian-plugin` folder. The other three are written by hand and checked for their names and
tags.

The file names below are short so the repository stays easy to work with; the
second column is the path each note would have in the vault.

| Sample | Path in the vault |
|---|---|
| `reference-site-content.md` | `Reference/Site content/2026-03/Why a landing zone comes before the first workload.md` |
| `reference-transcript.md` | `Reference/Transcripts/2026-05/Episode notes - talking through a first hybrid network with a guest.md` |
| `reference-social-post.md` | `Reference/Social posts/Undated/Three things to check before you move a workload.md` |
| `reference-raw-recording.md` | `Reference/Recordings/2026-07/Recorded walkthrough of an example lab.md` |
| `idea-note.md` | `Ideas/What a small lab teaches about cloud costs.md` |
| `draft-from-idea.md` | `Drafts/What a small lab teaches about cloud costs.md` |
| `hermes-inbox-note.md` | `Hermes/Inbox/Outline for an example talk on agents.md` |
