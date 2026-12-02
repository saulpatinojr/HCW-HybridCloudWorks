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
 * WHAT IT READS. Every `.js` file that is not a test, in the folders in
 * AREAS, line by line. A line is a finding when, outside a comment, it puts
 * 412 beside `===`, `!==`, `==` or `!=`, or inside a list that is then asked
 * `.includes(...)`. A line that only ANSWERS with 412 (`{ status: 412 }`,
 * `json(412, ...)`) is not a finding.
 *
 * WHAT IT DOES NOT READ. The rest of lib/, where many older checks still
 * compare with 412 themselves, often together with 409 (a record with that id
 * already exists) or 404 (the record is gone). Moving a folder over means
 * adding its name to AREAS and making this test pass. It also cannot see a
 * 412 held in a variable or a constant; it reads the number as written.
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
    line: 'return refusedByTheDatabase(error) || error?.status === 412;',
    why: 'adds the name `status` to the shared test, which this file accepted before #2051; kept so nothing was narrowed',
  },
];

const COMPARED_WITH_412 = /(?:[!=]==?\s*412\b)|(?:\b412\s*[!=]==?)|(?:\[[^\]]*\b412\b[^\]]*\]\s*\.includes\()/;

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
