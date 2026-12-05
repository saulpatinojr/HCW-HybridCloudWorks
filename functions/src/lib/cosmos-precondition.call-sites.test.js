/**
 * Every file of lib/ asks the shared test (#2051).
 *
 * "Did the database refuse this guarded write?" (HTTP 412, "precondition
 * failed": the record changed since it was read) is asked through
 * `isPreconditionFailed` in cosmos-precondition.js, and "did another write
 * get there first?" (412, or 409 when a record was created since a read that
 * found none) through `isLostWriteRace` beside it, and "is a record with that
 * id already there?" (409 on its own, for a create) through `isAlreadyExists`.
 * lib/ had some ninety private spellings of those questions; eight folders
 * moved to the shared file first (#2063), and the rest of lib/ after them.
 * This test reads the source and fails when a file compares something with
 * 412 or 409 itself again.
 *
 * WHAT IT CATCHES. It reads every `.js` file under lib/ that is not a test
 * or a test helper, line by line. Outside a comment, a line is a finding
 * when it has the number 412 or 409 written in one of these ways:
 *
 *   - beside `===`, `!==`, `==` or `!=`, on either side;
 *   - inside a list that is then asked `.includes(...)`;
 *   - as `case 412` or `case 409` in a `switch`;
 *   - as `hasStatus(412)` or `hasStatus(409)`, the shape of a small helper
 *     some files had.
 *
 * A line that only ANSWERS with one of them (`{ status: 412 }`,
 * `json(409, ...)`) is not a finding.
 *
 * WHAT IT DOES NOT CATCH. It is a reader of text, not of meaning, and it is
 * not meant to chase every spelling:
 *
 *   - a number held under a name (`const CHANGED = 412; ... === CHANGED`).
 *     The shared file keeps its own constants private so there is no
 *     ready-made name to compare with;
 *   - a number handed to some other helper (`conflict(error, 409)`), or
 *     looked up in a table (`{ 412: 'changed' }[error.code]`);
 *   - a comparison split over two lines, or with a number written another
 *     way (`4.12e2`, `0x19c`);
 *   - a check of the error's text, such as its message or the word
 *     `PreconditionFailed`.
 *
 * So a green run means none of these spellings is in lib/ outside KEPT.
 * It does not prove no private check exists; a reviewer still looks.
 *
 * THE KEPT LIST. A line that must compare with 412 or 409 itself is listed
 * in KEPT with the reason: most are a 409 that is not the database's answer
 * at all (an answer this server gives, or another service's). An entry that no longer matches a line fails too, so the
 * list cannot outlive what it excuses.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const LIB = import.meta.dirname;

/**
 * Folders the first move (#2063) covered. Kept so the "reads real files"
 * test below still proves each of them is read; the scan itself is lib/.
 */
const FIRST_AREAS = [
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
  {
    file: 'brain/indexing.js',
    line: 'if ([409, 412].includes(Number(error.code))) return null;',
    why: 'Number() also accepts the code written as text ("412"); kept so nothing was narrowed until the Second Brain store is shown never to send it',
  },
  {
    file: 'brain/indexing.js',
    line: 'if (Number(error.code) === 412) return null;',
    why: 'Number() also accepts the code written as text ("412"); kept for the same reason as the line above',
  },
  {
    file: 'brain/repository.js',
    line: 'if (![409, 412, 424].includes(Number(error.code))) throw error;',
    why: 'a transactional batch also answers 424 (another operation in the batch failed), which the shared helpers do not name',
  },
  {
    file: 'brain/handler-actions.js',
    line: 'if (Number(error.code) !== 409) throw error;',
    why: 'Number() also accepts the code written as text ("409"), like the Second Brain lines above; two creates in this file share the line',
  },
  {
    file: 'admin-uploads.js',
    line: "if (error?.statusCode === 409 || error?.code === 'BlobAlreadyExists') {",
    why: "file storage's answer to an upload whose path is taken, not the database's",
  },
  {
    file: 'calendar-alerts/handlers.js',
    line: "...(error.status === 409 ? { code: 'CONFLICT' } : {}),",
    why: 'reads the status of a refusal this server wrote itself (an AuthoredError), to add its code to the answer',
  },
  {
    file: 'cost/handlers.js',
    line: "...(error.status === 409 ? { code: 'CONFLICT' } : {}),",
    why: 'reads the status of a refusal this server wrote itself (an AuthoredError), to add its code to the answer',
  },
  {
    file: 'timers/forge-scheduled.js',
    line: 'if (outcome.httpStatus === 409) summary.skipped += 1;',
    why: "reads the answer the forge step gave (its httpStatus), not an error from the database",
  },
];

/**
 * Files left out of the scan, each with its reason. Leaving a whole file out
 * is for a file whose 412 and 409 are not the database's answers at all.
 */
const NOT_SCANNED = [
  {
    file: 'backup/cosmos-export-edges.js',
    why: "its 412 is file storage's answer to a create-only upload, not the database's",
  },
];

/** The two numbers the shared helpers answer for. */
const STATUS = String.raw`(?:412|409)`;

/** The spellings the header lists, in its order; the first two lines are the two sides of a comparison. */
const COMPARED_WITH_STATUS = new RegExp(
  [
    String.raw`[!=]==?\s*${STATUS}\b`,
    String.raw`\b${STATUS}\s*[!=]==?`,
    String.raw`\[[^\]]*\b${STATUS}\b[^\]]*\]\s*\.includes\(`,
    String.raw`\bcase\s+${STATUS}\b`,
    String.raw`\bhasStatus\(\s*${STATUS}\s*\)`,
  ].join('|')
);

const isComment = (line) => /^\s*(?:\*|\/\/|\/\*)/.test(line);

/** `text`'s lines that compare something with 412 or 409, trimmed. */
function privateChecksIn(text) {
  return text
    .split(/\r?\n/)
    .filter((line) => !isComment(line) && COMPARED_WITH_STATUS.test(line))
    .map((line) => line.trim());
}

/** Every non-test `.js` file under a folder of lib/ ('.' for all of lib/), as a path from lib/. */
function sourceFilesOf(area) {
  return readdirSync(join(LIB, area), { recursive: true })
    .map((name) => String(name).replaceAll('\\', '/'))
    .filter((name) => name.endsWith('.js') && !/\.test(-helper)?\.js$/.test(name))
    .map((name) => (area === '.' ? name : `${area}/${name}`));
}

const isScanned = (file) => !NOT_SCANNED.some((skipped) => skipped.file === file);

/** Each finding in lib/, as `{ file, line }`. */
function findings() {
  return sourceFilesOf('.')
    .filter(isScanned)
    .flatMap((file) =>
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

  it('finds a comparison with 409 the same ways', () => {
    const checks = [
      'if (error?.code === 409) return null;',
      'if (error?.code !== 409) throw error;',
      'if (409 === error.statusCode) retry();',
      'export const isConflict = (error) => error?.code === 409 || error?.statusCode === 409;',
      'if ([409].includes(error?.code)) return false;',
      'case 409:',
      'const isConflict = hasStatus(409);',
    ];
    for (const line of checks) expect(privateChecksIn(line), line).toEqual([line]);
  });

  it('leaves alone a line that answers with 412 or 409, a comment, and another number', () => {
    const fine = [
      "throw new Refusal({ status: 412, code: 'CONFLICT' });",
      'return json(412, { ok: false });',
      ' * A 412 means someone else wrote first: error.code === 412.',
      '// if (error?.code === 412) return null;',
      'if (error?.code === 4120) return null;',
      'case 4120:',
      'const isGone = hasStatus(404);',
      'if (isPreconditionFailed(error)) return null;',
      "return json(409, { error: 'taken' });",
      'if (error?.code === 4090) return null;',
      'if (isAlreadyExists(error) || isLostWriteRace(error)) return null;',
    ];
    expect(privateChecksIn(fine.join('\n'))).toEqual([]);
  });
});

describe('lib/ asks through isPreconditionFailed, isLostWriteRace and isAlreadyExists', () => {
  it('reads real files, at the top of lib/ and in every folder the first move covered', () => {
    const all = sourceFilesOf('.');
    expect(all).toContain('cosmos-client.js');
    for (const area of FIRST_AREAS) expect(sourceFilesOf(area).length, area).toBeGreaterThan(0);
    for (const area of FIRST_AREAS) expect(all.some((file) => file.startsWith(`${area}/`)), area).toBe(true);
  });

  it('leaves out only files that exist, each with a reason', () => {
    const all = sourceFilesOf('.');
    for (const skipped of NOT_SCANNED) {
      expect(all, skipped.file).toContain(skipped.file);
      expect(skipped.why, skipped.file).toBeTruthy();
    }
  });

  it('has no check of its own for 412 or 409 outside the kept list', () => {
    const unlisted = findings()
      .filter((found) => !isKept(found))
      .map((found) => `${found.file}: ${found.line}`);
    expect(
      unlisted,
      'ask isPreconditionFailed, isLostWriteRace or isAlreadyExists from lib/cosmos-precondition.js instead of comparing with 412 or 409:\n' +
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
