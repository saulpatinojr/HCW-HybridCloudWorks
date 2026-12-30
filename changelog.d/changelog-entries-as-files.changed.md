- **Changelog: each change now adds its entry as a file of its own.** Every pull request used to type its entry into
  `CHANGELOG.md` at the top of the same section, so each merge put the other open pull requests into conflict on that
  one file and each then needed a merge of `main` and a fresh run of the checks. An entry is now a small file,
  `changelog.d/<slug>.<section>.md`, written exactly as an entry reads here, and two pull requests never edit the same
  lines. `node scripts/changelog-gather.mjs --gather` moves the waiting entries into this file, each at the top of its
  section, and deletes their files; it is run on a branch of its own, never inside a feature pull request. The required
  policy check now reads the folder on every pull request: each file must be one well-formed entry, and an entry typed
  into `CHANGELOG.md` fails with a message that says where it goes instead. A gather is recognised by doing it again
  and comparing, and a correction that adds no entry is still allowed. The redaction check reads the new folder, and
  the check on items leaving `TODO.md` accepts an entry waiting there. Entries already in this file stay as they are.
  `changelog.d/README.md` has the steps.
