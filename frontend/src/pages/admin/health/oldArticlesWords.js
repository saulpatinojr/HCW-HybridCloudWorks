/**
 * The words of the Old article store card, and its summary as plain text.
 * Pure functions, no React.
 *
 * The rule they keep: when a check is not complete, nothing here says or
 * hints that a record can go.
 */

/** Each group, in the order the server sorts: its name and what being in it means. */
export const GROUP_WORDS = Object.freeze({
  'copy-current': {
    label: 'Copy of a current article',
    meaning: 'Every sentence is also in an article of the current store.',
    kept: true,
  },
  'copy-kept': {
    label: 'Copy of an archived article or a kept version',
    meaning: 'Every sentence is also in an archived article, or in a version the site keeps.',
    kept: true,
  },
  note: {
    label: 'Looks like a note',
    meaning:
      'It has the marks of an Obsidian or Second Brain note. Check that you still have the note.',
  },
  'different-text': {
    label: 'Like an article, but the text differs',
    meaning:
      'Not a copy. An article has the same link, web name or title, but some of the old text is not in it.',
  },
  'only-here': {
    label: 'Only in the old store',
    meaning: 'It has real text, and no kept article has the same link, web name or title.',
  },
  empty: {
    label: 'Empty or nearly empty',
    meaning: 'Fewer than 25 words and fewer than 5 links and 5 pictures.',
  },
  'not-sorted': {
    label: 'Could not be sorted',
    meaning: 'What it had to be compared with was not read. Treat it as worth keeping.',
  },
});

const PROBLEM_WORDS = Object.freeze({
  'old-count': 'the old store could not be counted',
  'old-list': 'the list of old records could not be read',
  'old-too-many': 'the old store holds more records than one check reads',
  'old-too-large': 'the old store holds more text than one check reads',
  'old-read': 'some old records could not be read',
  'old-count-differs': 'the number of records read is not the number the store holds',
  'articles-list': 'the current articles could not be read',
  'articles-too-many': 'there are more current articles than one check reads',
  'article-texts': 'the text of some current articles could not be read',
  versions: 'the kept versions of some articles could not be read',
  'versions-too-many': 'some articles have more kept versions than one check reads',
  notes: 'your Second Brain notes could not all be read',
  'notes-too-many': 'there are more Second Brain notes than one check reads',
  'out-of-time': 'the time limit of one minute was reached',
});

const NOT_READ_WORDS = Object.freeze({
  'yearly-archive': 'the yearly archive files',
  'nightly-backup': 'the nightly backups',
});

const day = (iso) => (typeof iso === 'string' && iso ? iso.slice(0, 10) : '');

export const groupWords = (id) => GROUP_WORDS[id] || { label: String(id), meaning: '' };

/** What went wrong, as one sentence, or '' for a complete check. */
export function problemSentence(answer) {
  if (answer.complete === true) return '';
  const known = (answer.problems || []).map(
    (code) => PROBLEM_WORDS[code] || `a read failed (${code})`
  );
  const why = known.length ? known.join('; ') : 'some records were not read';
  return `Not complete: ${why}. Do not delete anything on this result. Run the check again.`;
}

/** The two or three numbers that answer the question, as one sentence. */
export function outcomeSentence(answer) {
  if (answer.complete !== true) return problemSentence(answer);
  if (answer.trimmed && !answer.total) {
    return 'Every record this check found has been deleted. Check again to see the store as it is now.';
  }
  const groups = answer.groups || [];
  const sum = (test) => groups.filter(test).reduce((total, group) => total + group.count, 0);
  const kept = sum((group) => groupWords(group.id).kept);
  const empty = sum((group) => group.id === 'empty');
  const look = answer.total - kept - empty;
  const start = answer.trimmed
    ? `Left after deleting: ${answer.total} of the records this check read.`
    : `Complete: all ${answer.total} records were read.`;
  return `${start} ${kept} are copies, ${empty} are empty or nearly empty, and ${look} need a look before anything is deleted.`;
}

export function rangeSentence(label, range) {
  if (!range?.oldest) return `${label}: no record has this date.`;
  const without = range.without ? ` (${range.without} without this date)` : '';
  return `${label}: ${day(range.oldest)} to ${day(range.newest)}${without}.`;
}

/** The facts under the outcome, one line each. */
export function factLines(answer) {
  const { counts = {}, dates = {}, compared = {}, notRead = [] } = answer;
  // After a delete the other totals are those of before it.
  if (answer.trimmed) {
    return [`Records in the old store: ${answer.total}. Check again for the other totals.`];
  }
  return [
    `Records in the old store: ${answer.total ?? 'not known'}. Read: ${answer.read}.`,
    rangeSentence('Created', dates.created),
    rangeSentence('Last changed', dates.changed),
    `${rangeSentence('Last written to this database', dates.written)} The move from the previous database in August 2026 set this date too.`,
    `Marked public: ${counts.public}. Public or with a publish date: ${counts.published}.`,
    `With a picture: ${counts.picture}. Still linked from an article: ${counts.linked}.`,
    `Compared with ${compared.articles} articles of the current store and ${compared.notes} of your Second Brain notes.`,
    compared.notes ? '' : 'No Second Brain note was found for the account you are signed in with.',
    notRead.length
      ? `Not looked at: ${notRead.map((id) => NOT_READ_WORDS[id] || id).join(' and ')}. Picture addresses inside the text are not compared.`
      : '',
  ].filter(Boolean);
}

export const recordTitle = (record) => record.title || 'No title';

/** What a row says under its title. */
export function recordFacts(record) {
  return [
    day(record.date) || 'no date',
    record.public && 'public',
    record.picture && 'has a picture',
    record.linked && 'linked from an article',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** The whole result as plain text, to paste into a message or a note. */
export function summaryText(answer) {
  const lines = [
    `Old article store, checked ${String(answer.checkedAt || '')
      .replace('T', ' ')
      .slice(0, 16)} UTC`,
    outcomeSentence(answer),
    '',
    ...factLines(answer),
    '',
    ...(answer.groups || []).map((group) => `${groupWords(group.id).label}: ${group.count}`),
  ];
  for (const group of answer.groups || []) {
    if (!group.count) continue;
    lines.push('', `${groupWords(group.id).label} (${group.count})`);
    for (const record of group.records || []) {
      lines.push(`- ${recordTitle(record)} (${recordFacts(record)}): ${record.reason}`);
    }
  }
  return lines.join('\n');
}
