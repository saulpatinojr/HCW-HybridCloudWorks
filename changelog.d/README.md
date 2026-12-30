# Changelog entries waiting to be gathered

Each file in this folder, apart from this one, is one changelog entry that has merged and has not yet been
moved into [`CHANGELOG.md`](../CHANGELOG.md).

## Why entries are files

Until 2026-12-30 every pull request typed its entry into `CHANGELOG.md`, at the top of the same section. Two
open pull requests then changed the same lines, so each merge put the others into conflict on that one file,
even when they shared no code. A file each cannot collide. This is the usual "changelog fragments" way of
working (tools such as towncrier and changesets do the same); here it is done by one small script of the repository's
own, with nothing to install.

## Add an entry

1. Make a new file in this folder named `<slug>.<section>.md`.
   - `<slug>` is a few words about the change, in lower-case letters, digits and hyphens: `fix-login-redirect`.
     Use words no other open pull request would pick; the branch name or the issue number in front works well
     (`2540-fix-login-redirect`). A pull request number is not needed, because it is not known yet.
   - `<section>` is one of `added`, `changed`, `deprecated`, `removed`, `fixed`, `security`. It decides which
     heading of `CHANGELOG.md` the entry goes under.
2. Write the entry in it exactly as entries in `CHANGELOG.md` read: one bullet, its first sentence in bold, and
   every later line starting with two spaces.

   ```markdown
   - **Sign-in: the page you asked for opens after you sign in.** It used to open the home page. The address is
     kept while the sign-in page is shown and used once it succeeds (#2540).
   ```

3. Check it. One line, the same in PowerShell and in bash, run from the repository's top folder:

   ```
   node scripts/changelog-gather.mjs --check
   ```

   When it worked it prints `OK:` and how many entries are waiting. Otherwise it names the file and what to
   change.

Do not edit `CHANGELOG.md` to add an entry. The required check "Validate root and documentation policy" runs the
same command on every pull request and fails one that does, with a message that points here. Correcting an entry
that is already in `CHANGELOG.md` (a typo, a link) is still an ordinary edit to that file.

## What a file may hold

- One entry: a first line that starts with `- **`, and no second line that starts with `- `.
- No heading, and no line that starts at the left edge after the first.
- No merge conflict marker.
- No real tenant, subscription or application id, and no path from someone's own computer. The redaction check
  reads this folder as it reads `CHANGELOG.md`.

## See everything that is unreleased

```
node scripts/changelog-gather.mjs --print
```

prints the newest part of `[Unreleased]` as it will read once the entries here are in it. It changes no file.

## Gather the entries into CHANGELOG.md

Gathering moves every entry here to the top of its section in `CHANGELOG.md` and deletes the entry files. It is
done in one place: a pull request of its own that holds nothing else, never a feature pull request. On a new
branch made from an up-to-date `main`:

```
node scripts/changelog-gather.mjs --gather
```

Then commit exactly what it changed (`CHANGELOG.md` and the deleted files) and open the pull request. The check
recognises a gather by doing it again and comparing, so a hand edit beside it is refused. The result depends only
on the files: sections in a fixed order, entries within a section by file name. Entries that merge while that pull
request is open are new files, so they do not conflict with it and wait for the next gather.

Nothing breaks while entries wait here. Gathering only keeps this folder short and `CHANGELOG.md`, which the
[documentation site](https://docs.hybridcloudworks.com) publishes, up to date.
