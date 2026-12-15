/**
 * No draft article sits anywhere in docs/.
 *
 * Owner rule 2026-10-25: this repository is public and the documentation site
 * is built from the whole of docs/, so a draft committed there is published
 * the moment it merges. functions/test/docs-content-guard.test.js checks
 * docs/content by name (`blog-*.md`) and by shape. Since #2177 a promoted
 * draft has a plain name ("Landing zones.md"), which is easy to miss by eye
 * in any folder, so this check reads every markdown file under docs/ and
 * flags one that opens like a draft: a `---` block with a `title:` and a
 * `track:` line, which is what scripts/ideas/promote-idea.mjs writes.
 *
 * Dependency-free and runnable on its own, for check-oidc-owner.mjs's reason:
 * a pull request that adds a draft may touch only docs/, and the scripts
 * suite runs only when its path filter matches, so ci.yml runs this on every
 * pull request and the test beside it imports the same functions.
 *
 *   node scripts/check-docs-drafts.mjs
 *
 * Exit 0 and one line when clean; exit 1 naming each file otherwise.
 */
import { execFileSync } from 'node:child_process';
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The only files under docs/ that may open like a draft, by exact path: the
 * made-up sample the vault convention page shows.
 */
export const ALLOWED = Object.freeze(['docs/standards/vault-samples/draft-from-idea.md']);

/**
 * True when the text opens with a draft's front matter (a `title:` and a
 * `track:` line), or with a front matter block that does not close within
 * the text read. The second case cannot be inspected (readUnder reads only
 * the start of a file, and the lines that make it a draft may come later),
 * so it is flagged rather than passed: a real page's front matter is a few
 * lines long and closes.
 */
export function opensLikeDraft(text) {
  const block = /^\uFEFF?---[^\S\n]*\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (block) return /^title:/m.test(block[1]) && /^track:/m.test(block[1]);
  return /^\uFEFF?---[^\S\n]*\r?\n/.test(text);
}

/** Every markdown file under docs/ that git tracks or would track. */
export function listDocsMarkdown(root = REPO) {
  const out = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', 'docs'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return [...new Set(out.split('\0').filter(Boolean))].filter((file) => file.toLowerCase().endsWith('.md'));
}

/**
 * The files among `files` that open like a draft and are not allowed.
 *
 * @param {string[]} files - repository-relative paths
 * @param {(file: string) => string | null} read - the file's text, or null when it cannot be read
 */
export function findDraftShaped(files, read) {
  return files.filter((file) => {
    if (ALLOWED.includes(file)) return false;
    const text = read(file);
    return text !== null && opensLikeDraft(text);
  });
}

/**
 * How much of each file is read: a draft's front matter is at the very top,
 * so the start of the file is enough to tell, whatever the file's size, and
 * a huge file cannot make the check read without end.
 */
const HEAD_BYTES = 64 * 1024;

/**
 * The start of a file under the repository, or null when it is gone or not
 * an ordinary file. A symbolic link is never followed: O_NOFOLLOW makes the
 * open itself fail on one, so a pull request cannot point the check at a
 * file outside the repository or at a device. The type is read from the file
 * that was opened, so nothing can be swapped in between. A draft has to be a
 * real file to be published, so a link hides nothing. O_NOFOLLOW is not
 * defined on Windows, where CI does not run this.
 */
export function readUnder(root = REPO) {
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0);
  return (file) => {
    let fd;
    try {
      fd = openSync(join(root, file), flags);
      if (!fstatSync(fd).isFile()) return null;
      const buffer = Buffer.alloc(HEAD_BYTES);
      const length = readSync(fd, buffer, 0, HEAD_BYTES, 0);
      return buffer.subarray(0, length).toString('utf8');
    } catch {
      return null;
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = listDocsMarkdown();
  const found = findDraftShaped(files, readUnder());
  if (found.length === 0) {
    console.log(`No markdown file under docs/ opens like a draft article; ${files.length} files read.`);
    process.exit(0);
  }
  console.error(`${found.length} file(s) under docs/ open like a draft article (a front matter block with title: and track:):`);
  for (const file of found) console.error(`  ${file}`);
  console.error(
    'This repository is public and the docs site is built from docs/, so a draft here is published as soon as it merges. ' +
      "Remove it from the pull request: drafts live in the owner's private vault and on the admin Drafts page " +
      '(https://hybridcloudworks.com/admin/drafts). See docs/runbooks/obsidian-idea-notes.md. ' +
      'Only the made-up sample in ALLOWED in scripts/check-docs-drafts.mjs may look like a draft.'
  );
  process.exit(1);
}
