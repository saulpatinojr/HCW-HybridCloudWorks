/**
 * The areas that moved to the shared test stay on it (#2051).
 *
 * "Did the database refuse this guarded write?" (HTTP 412, "precondition
 * failed": the record changed since it was read) is asked through
 * `isPreconditionFailed` in cosmos-precondition.js. Eight folders of lib/ had
 * ten private spellings of that question between them and were moved to the
 * one. This test reads their source and fails when a file in one of them
 * compares something with 412 itself again.
 *
 * WHAT IT CATCHES. It reads every `.js` file that is not a test, in the
 * folders in AREAS, line by line. Outside a comment, a line is a finding
 * when it has the number 412 written in one of these ways:
 *
 *   - beside `===`, `!==`, `==` or `!=`, on either side;
 *   - inside a list that is then asked `.includes(...)`;
 *   - as `case 412` in a `switch`;
 *   - as `hasStatus(412)`, the helper triggers/dashboard-stats.js has.
 *
 * A line that only ANSWERS with 412 (`{ status: 412 }`, `json(412, ...)`)
 * is not a finding.
 *
 * WHAT IT DOES NOT CATCH. It is a reader of text, not of meaning, and it is
 * not meant to chase every spelling:
 *
 *   - a 412 held under a name (`const CHANGED = 412; ... === CHANGED`). The
 *     shared file keeps its own constant private so there is no ready-made
 *     name to compare with;
 *   - a 412 handed to some other helper (`conflict(error, 412)`), or looked
 *     up in a table (`{ 412: 'changed' }[error.code]`);
 *   - a comparison split over two lines, or with a number written another
 *     way (`4.12e2`, `0x19c`);
 *   - a check of the error's text, such as its message or the word
 *     `PreconditionFailed`;
 *   - the rest of lib/, where many older checks still compare with 412
 *     themselves, often together with 409 (a record with that id already
 *     exists) or 404 (the record is gone). Moving a folder over means adding
 *     its name to AREAS and making this test pass.
 *
 * So a green run means none of these spellings is in the eight folders.
 * It does not prove no private check exists; a reviewer still looks.
 *
 * THE KEPT LIST. A line that must compare with 412 itself is listed in KEPT
 * with the reason. An entry that no longer matches a line fails too, so the
 * list cannot outlive what it excuses.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const LIB = import.meta.dirname;

/** The folders of lib/ that ask through the shared test. */
const AREAS = [
  'ai',
  'ambassador',
  'doc-vault',
  'gallery',
  'integrations',
  'newsletter',
  'podcast',
  'timers',
];

/** Lines allowed to compare with 412 themselves, each with its reason. */
const KEPT = [
  {
    file: 'gallery/propagate.js',
    line: 'return isPreconditionFailed(error) || error?.status === 412;',
    why: 'adds the name `status` to the shared test, which this file accepted before #2051; kept so nothing was narrowed',
  },
];

/** The spellings the header lists, in its order; the first two lines are the two sides of a comparison. */
const COMPARED_WITH_412 = new RegExp(
  [
    String.raw`[!=]==?\s*412\b`,
    String.raw`\b412\s*[!=]==?`,
    String.raw`\[[^\]]*\b412\b[^\]]*\]\s*\.includes\(`,
    String.raw`\bcase\s+412\b`,
    String.raw`\bhasStatus\(\s*412\s*\)`,
  ].join('|')
);

const isComment = (line) => /^\s*(?:\*|\/\/|\/\*)/.test(line);

/** `text`'s lines that compare something with 412, trimmed. */
function privateChecksIn(text) {
  return text
    .split(/\r?\n/)
    .filter((line) => !isComment(line) && COMPARED_WITH_412.test(line))
    .map((line) => line.trim());
}

/** Every non-test `.js` file under a folder of lib/, as `folder/file.js`. */
function sourceFilesOf(area) {
  return readdirSync(join(LIB, area), { recursive: true })
    .map((name) => String(name).replaceAll('\\', '/'))
    .filter((name) => name.endsWith('.js') && !/\.test(-helper)?\.js$/.test(name))
    .map((name) => `${area}/${name}`);
}

/** Each finding in the listed folders, as `{ file, line }`. */
function findings() {
  return AREAS.flatMap(sourceFilesOf).flatMap((file) =>
    privateChecksIn(readFileSync(join(LIB, file), 'utf8')).map((line) => ({ file, line }))
  );
}

const isKept = (found) => KEPT.some((kept) => kept.file === found.file && kept.line === found.line);

describe('how the reader tells a check from an answer', () => {
  it('finds a comparison with 412, whichever way round and however it is negated', () => {
    const checks = [
      'if (error?.code === 412) return null;',
      'if (error?.code !== 412) throw error;',
      'if (412 === error.statusCode) retry();',
      'const lost = err.code == 412;',
      'if ([409, 412].includes(error?.code)) return false;',
      'case 412:',
      'const isPreconditionFailed = hasStatus(412);',
    ];
    for (const line of checks) expect(privateChecksIn(line), line).toEqual([line]);
  });

  it('leaves alone a line that answers with 412, a comment, and another number', () => {
    const fine = [
      "throw new Refusal({ status: 412, code: 'CONFLICT' });",
      'return json(412, { ok: false });',
      ' * A 412 means someone else wrote first: error.code === 412.',
      '// if (error?.code === 412) return null;',
      'if (error?.code === 4120) return null;',
      'case 4120:',
      'const isGone = hasStatus(404);',
      'if (isPreconditionFailed(error)) return null;',
    ];
    expect(privateChecksIn(fine.join('\n'))).toEqual([]);
  });
});

describe('the folders that ask through isPreconditionFailed', () => {
  it('reads real files in every listed folder', () => {
    for (const area of AREAS) expect(sourceFilesOf(area).length, area).toBeGreaterThan(0);
  });

  it('have no check of their own for 412 outside the kept list', () => {
    const unlisted = findings()
      .filter((found) => !isKept(found))
      .map((found) => `${found.file}: ${found.line}`);
    expect(
      unlisted,
      'ask isPreconditionFailed(error) from lib/cosmos-precondition.js instead of comparing with 412:\n' +
        unlisted.join('\n')
    ).toEqual([]);
  });

  it('keeps no entry on the kept list that matches nothing', () => {
    const found = findings();
    const stale = KEPT.filter(
      (kept) => !found.some((one) => one.file === kept.file && one.line === kept.line)
    ).map((kept) => `${kept.file}: ${kept.line}`);
    expect(stale, `kept entries that no longer match a line:\n${stale.join('\n')}`).toEqual([]);
    for (const kept of KEPT) expect(kept.why, kept.file).toBeTruthy();
  });
});
