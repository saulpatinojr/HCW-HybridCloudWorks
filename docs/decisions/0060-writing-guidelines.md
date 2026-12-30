# ADR 0060: Three private files decide how everything the site writes sounds

**Status:** Proposed (the owner asked for the three files on 2026-12-30; where they are kept is decided here and is the owner's to approve)
**Decision date:** 2026-12-30
**Owners:** Workload owner and architecture owner

## Context

The owner asked for `voice.md`, `tone.md` and `content-guidelines.md` to steer everything the site's writing tools produce, and to be able to download, edit and upload each one without rebuilding the site.

The voice was already in the code ([ADR 0053](0053-draft-writer.md), "One voice"), but changing a word of it took a pull request and a server deploy, and some writers never had it: social captions, the AI actions in Forge Studio and the podcast scripts.

## Purpose and decision drivers

- One text for each question, read at the moment of writing, by every tool that writes for the owner.
- The owner changes it from the admin, and can go back.
- The site can say exactly which tools read it, and is never wrong about it.
- What is personal to the owner stays out of this public repository.

## Decision

1. **The files are kept on the server, not in this repository.** Each is one document in `admin_config`, with its newest ten versions. The working agreement says that what is written by or for the owner personally lives in the admin portal, and a file in a public repository cannot be taken back.
2. **Every route wants an admin.** Editors read, publishers change. No answer may be stored by a browser or a proxy. The audit row holds the file's name and version, never its text.
3. **The AI router adds them, not each caller.** A task's row in the registry (`ai/tasks.js`, `writing`) says that it reads them, or why it does not. The router puts them in front of the task's own instructions. A test refuses a task with no row.
4. **The page shows the same rows.** The list of tools on the card is the registry itself.
5. **All three files or none.** They are written as one set, and `voice.md` says which wins when two disagree.
6. **The built-in voice is a stand-in.** It is used while no `voice.md` is, by the tasks that had it before, and never beside the owner's.
7. **The rule against made-up experience stays in the code,** outside the files, and goes with every voice the router or the writing guide hands out, so no edit can remove it by accident.
8. **Two kinds of task are kept away from the files.** The public explain buttons, because a visitor could try to make the answer repeat them, and jobs for the owner's own computer, whose queue carries only public text ([ADR 0052](0052-agentic-ai-local-worker.md)).
9. **The agents get them through the writing guide** (`GET agent-content/v1/writing-guide`), word for word, with the version of each.

## Consequences and accepted risks

- A change is used within a minute and needs no deploy.
- Every piece costs a little more to write: the three files are about 8,000 tokens, which is about USD 0.02 with Claude Sonnet and less than USD 0.001 with Claude Haiku. The prompt cache lowers it when calls follow each other.
- The text goes to the AI provider that writes the piece, and to every agent key the owner has made. It should hold nothing the owner would not tell them.
- A long or contradictory file makes everything worse at once. Going back is two clicks.
- When the database can't be read, a warm server keeps the last text it read and tries again on the next call. A server that has just started writes with the built-in voice.
- Some of these tasks read a web page somebody else wrote. A hostile page could ask the AI to repeat the files. The instructions refuse that, a person reads every draft before it is published, and the files should hold nothing that would hurt to be seen.

## Alternatives considered

- **The three files in this repository.** They would have history and review for free. Every edit would be a pull request and a server deploy, and they would be public for good. The owner has already kept the drawing styles out for the same reason.
- **The Doc Vault.** It keeps documents for people, with no version in use and no link to the AI tasks.
- **Adding the text at each call.** That is how the captions came to be written with no voice.

## Validation and revisit triggers

- `writing-guidelines/prompt.test.js` sends calls through the real router and reads what the provider was sent.
- `ai/tasks.test.js` holds the list of tasks that read the files, and keeps the public ones out.
- Revisit when the files pass about 40,000 characters each, or when a task needs only part of one.

## Related decisions and references

- [ADR 0034](0034-ai-model-selection.md), the task registry
- [ADR 0050](0050-agent-keys-schedule-and-publish.md), the writing guide for agents
- [ADR 0053](0053-draft-writer.md), whose point 5 this one replaces while the owner's files are in use
- [Writing guidelines](../content/writing-guidelines.md)
