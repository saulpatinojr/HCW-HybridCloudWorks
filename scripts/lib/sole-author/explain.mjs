// Part of scripts/check-sole-author.mjs, whose header explains the check.
import { OWNER } from './names.mjs';

/** The plain-words answer for a person who has not met this rule before. */
export function explain(problems, { event = 'pull_request', number = null, base = 'main' } = {}) {
  const kinds = new Set(problems.map((problem) => problem.kind));
  const branch = /^[\w][\w./-]*$/.test(base) ? base : 'main';
  const lines = [
    event === 'push'
      ? 'A commit that credits someone other than the owner is on main.'
      : 'This change credits someone other than the owner, so it cannot be merged yet.',
    '',
    'The rule: the owner is the only author of this site, so no commit and no pull request',
    'names a co-author, or says that a tool wrote it.',
    '',
    'What was found:',
    ...problems.map((problem, index) => `  ${index + 1}. ${problem.where} ${problem.what}`),
    '',
    'What to do:',
  ];

  if (event === 'push') {
    lines.push(
      '  Leave main as it is. Taking the line out would mean rewriting the history of main,',
      '  which the repository does not allow. Tell the owner which commit it is.',
      '  The next merge: read the message box before you confirm, and delete such a line there.',
    );
    return lines.join('\n');
  }
  if (kinds.has('opener')) {
    lines.push(
      '  Who opened it: GitHub makes the person who opens a pull request the author of the',
      '  merged commit, and that cannot be changed later. If a tool opened it for the owner,',
      `  close it and open a new one from the same branch, signed in as ${OWNER.login}.`,
      '  If another person opened it, ask the owner what should happen with it.',
      '',
    );
  }
  if (kinds.has('description')) {
    lines.push(
      '  The title or description: choose Edit on the pull request, delete the line, and save.',
      '  This check then runs again by itself.',
      '',
    );
  }
  if (kinds.has('commit')) {
    lines.push(
      "  The commits: these lines put the branch into one commit under the owner's name. The",
      "  files stay the same. If a commit is the owner's own and only its address is wrong,",
      '  this puts that right too. Run them one at a time, in a folder that holds this repository.',
      '',
      // Run by hand, before there is a pull request, the branch is the current one.
      ...(number ? [`    gh pr checkout ${number}`] : []),
      `    git config user.name "${OWNER.login}"`,
      `    git config user.email "${OWNER.email}"`,
      `    git fetch origin ${branch}`,
      `    git merge --no-edit origin/${branch}`,
      `    git reset --soft origin/${branch}`,
      `    git commit -m "${number ? `The change in pull request ${number}` : 'The change on this branch'}"`,
      `    git push --force-with-lease${number ? '' : ' -u origin HEAD'}`,
      '',
      '  If the merge line reports a conflict, stop there and ask for help. Nothing is lost.',
      '  The last line replaces the commits on this branch only, never on main.',
    );
  }
  return lines.join('\n').trimEnd();
}
