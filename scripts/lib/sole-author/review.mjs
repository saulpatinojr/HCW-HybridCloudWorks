// Part of scripts/check-sole-author.mjs, whose header explains the check.
// Decides what is wrong with a change, and what is only worth knowing.
import { CLOUD_FOOTER, creditLines, readableText } from './credit-lines.mjs';
import { show } from './log-text.mjs';
import { AUTOMATION, NAMES_A_TOOL, OWNER, isAutomation, isOwner } from './names.mjs';

/** What is wrong with who opened a pull request, its title and its description. */
function reviewPull(pull) {
  const problems = [];
  const notes = [];
  if (pull.opener !== OWNER.login && !Object.hasOwn(AUTOMATION, pull.opener)) {
    problems.push({ kind: 'opener', where: 'This pull request', what: `was opened by ${show(pull.opener)}` });
  }
  if (pull.opener === 'dependabot[bot]') return { problems, notes };

  let description = readableText(pull.body).trimEnd();
  if (description.endsWith(`\n${CLOUD_FOOTER}`)) {
    description = description.slice(0, -CLOUD_FOOTER.length);
    notes.push(
      `The description ends with "${CLOUD_FOOTER}". A cloud session's connection to GitHub adds that by itself. ` +
        'It never reaches main; the owner can delete it with Edit on the pull request.',
    );
  }
  for (const [where, text] of [['The title', pull.title], ['The description', description]]) {
    problems.push(...creditLines(text).map((line) => ({ kind: 'description', where, what: `has the line: ${show(line.text)}` })));
  }
  return { problems, notes };
}

/** Who a commit names, when that is not the owner or automation. */
function wrongName(commit) {
  const by = (name, email) => `${show(name)} <${show(email)}>`;
  if (!isOwner(commit.authorEmail) && !isAutomation(commit.authorEmail)) {
    return `was written by ${by(commit.authorName, commit.authorEmail)}`;
  }
  if (NAMES_A_TOOL.test(`${commit.committerName} ${commit.committerEmail}`)) {
    return `was saved by ${by(commit.committerName, commit.committerEmail)}`;
  }
  return null;
}

/** What is wrong with one commit: its names and its message. */
function reviewCommit(commit, landed) {
  const where = `Commit ${commit.sha.slice(0, 8)} "${show(commit.message.split('\n')[0])}"`;
  const wrong = wrongName(commit);
  const problems = wrong ? [{ kind: 'commit', where, what: wrong }] : [];
  const notes = [];
  for (const line of creditLines(commit.message)) {
    // On main GitHub itself writes such a line for the owner and for
    // automation when the two share a pull request. Nobody can fix that
    // afterwards, and it credits no one new, so it is a note.
    if (landed && (isOwner(line.email) || isAutomation(line.email))) {
      notes.push(`${where} has the line GitHub adds by itself: ${show(line.text)}`);
    } else {
      problems.push({ kind: 'commit', where, what: `has the line: ${show(line.text)}` });
    }
  }
  return { problems, notes };
}

/**
 * What is wrong, and what is only worth knowing.
 *
 * `event` is 'pull_request', 'merge_group' or 'push'. `pull` is
 * { opener, title, body }, for a pull request only. `commits` is a list of
 * { sha, authorName, authorEmail, committerName, committerEmail, message }.
 */
export function review({ event = 'pull_request', pull = null, commits }) {
  const inPull = event === 'pull_request';
  const parts = [...(pull ? [reviewPull(pull)] : []), ...commits.map((commit) => reviewCommit(commit, !inPull))];
  const notes = parts.flatMap((part) => part.notes);
  const automation = Object.hasOwn(AUTOMATION, pull?.opener) || commits.some((commit) => isAutomation(commit.authorEmail));
  if (inPull && automation) {
    notes.push(
      'Automation opened this pull request or wrote part of it, which is fine. When it is merged, give the merge a ' +
        'message of its own, or GitHub adds a "Co-authored-by" line. The command is in .claude/CLAUDE.md, under ' +
        '"One author, and no shared credit".',
    );
  }
  return { problems: parts.flatMap((part) => part.problems), notes };
}
