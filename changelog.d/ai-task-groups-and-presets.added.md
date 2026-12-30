- **AI Engine: task groups, presets with a preview, and undo** (roadmap Phase 6; [ADR 0062](docs/decisions/0062-ai-presets-and-undo.md)).
  The **Tasks** tab lists its tasks under eight headings by what they are for, and a group can be given one provider order in one
  save; every task can still be set by itself. A new **Presets** tab switches every task at once: three built-in presets (Site
  defaults, Backup first, Follow the Priority list) and the owner's own saved ones, each with a preview that shows, for every task,
  the order today and the order after. Every save of the AI choices now keeps the version it replaced (the last twenty), and any of
  them can be previewed and put back. A preset is a faster way to make choices the page already offers: it goes through the same
  check as a hand edit, never changes a "Never use" tick, cannot move a locked task off its own providers, and the built-in ones
  never take a backup step away; when any change would, the preview marks each task before anything is stored. No provider, task,
  backup step, lock or setting was removed. Beside the AI buttons of nine features (Forge Studio, Drafts, Deep review, voice
  calibration, the cover plan, Doc Vault notes, the document reader, the speaking estimate) a small line now says which provider and
  model would answer right now. A save of the AI choices is also guarded by the record's version stamp, which the route had not
  been given before. **Works against the server that is live today:** the groups and the model line work at once; the Presets tab
  says it is waiting for the server and offers nothing until the server deploy, and no earlier version is kept until then.
