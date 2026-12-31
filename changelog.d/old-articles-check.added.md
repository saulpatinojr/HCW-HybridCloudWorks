- **Health: a check says whether anything in the older article store is worth keeping** ([ADR 0064](docs/decisions/0064-one-article-store.md),
  step 3). It is the card **Old article store** on Health, Overview, for a super admin. When its button is pressed, the server reads each
  record left in the `blogs` container, compares it with the articles that share its link, web name or title, their kept versions and the owner's
  notes, and puts the record in one group: a copy, a note, like an article but different, only there, or empty. The result can be copied as plain
  text. It only reads: nothing is changed or deleted, there is no delete button, and no agent key can use it. A check that could not read
  everything says "Not complete" first. Until the next server deploy the card says that it is not available yet.
