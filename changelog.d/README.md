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

The gather pull request needs no entry file of its own: it changes nothing a reader would look for.

Nothing breaks while entries wait here. Gathering only keeps this folder short and `CHANGELOG.md`, which the
[documentation site](https://docs.hybridcloudworks.com) publishes, up to date.

## Move an entry out of CHANGELOG.md (a pull request written before 2026-12-30)

A pull request written before entries became files typed its entry into `CHANGELOG.md`. The check now refuses
that, so the entry has to move into a file. These five lines do it and bring the branch up to date. They are
bash (Git Bash), not PowerShell. Run them from the repository's top folder, with the pull request's branch
checked out and nothing uncommitted. Only the first line is yours to set: the slug and the section (the values
shown are an example).

```bash
SLUG=2436-cert-pass-fail; SECTION=added
git fetch origin && git diff "$(git merge-base origin/main HEAD)" HEAD -- CHANGELOG.md | grep '^+[^+]' | cut -c2- > "changelog.d/$SLUG.$SECTION.md"
git merge origin/main || true
git checkout origin/main -- CHANGELOG.md
! grep -rnE '^(<{7}|={7}|>{7})( |$)' CHANGELOG.md changelog.d && node scripts/changelog-gather.mjs --check && git add CHANGELOG.md changelog.d && git commit -m "Changelog: move the entry into its own file" && node scripts/changelog-gather.mjs --check --base origin/main && git push
```

What each line does:

1. Sets the file's name. With the example it is `changelog.d/2436-cert-pass-fail.added.md`.
2. Writes the lines the branch added to `CHANGELOG.md` into that file.
3. Merges `main` into the branch. It is expected to stop with a conflict in `CHANGELOG.md`; the next line
   settles it.
4. Takes `main`'s copy of `CHANGELOG.md`. That ends the conflict and takes the typed entry out.
5. Looks for leftover conflict markers, checks the new file, commits, checks the whole branch against `main`,
   and pushes.

It worked when line 5 prints `OK:` and the number of entries waiting, twice, and the push goes through.

If you see something else:

- **Line 5 says there are unmerged files.** The merge also stopped on a file other than `CHANGELOG.md`. Fix that
  file, run `git add` on it, and run line 5 again.
- **The check says a line "starts a second entry".** The branch added more than one entry. Split the file into
  one file for each entry, each named for its own section (an addition in `.added.md`, a fix in `.fixed.md`),
  and run line 5 again.
- **The check says the file is empty.** The branch added no line to `CHANGELOG.md`. Delete the file; if the
  change needs an entry, write one as "Add an entry" says.
- **The branch also corrected older lines of `CHANGELOG.md`.** Line 4 drops those corrections. Make them again
  afterwards as an ordinary edit to `CHANGELOG.md`; a correction that adds no entry passes the check.
