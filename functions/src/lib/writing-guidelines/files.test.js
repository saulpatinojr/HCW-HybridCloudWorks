/** What a writing guideline must be before it is kept, and what each change does to its record. */
import { describe, expect, it } from 'vitest';
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';
import { ADMIN_CONFIG_KEEP } from '../backup/archive-classification-admin.js';
import { CHANGES, GUIDELINE_FILES, GUIDELINE_PARTITION, KEPT_VERSIONS, MAX_GUIDELINE_CHARS, activeVersion, asRecord, checkedText } from './files.js';

const save = (record, text, id = 'voice') => CHANGES.save(record, { id, text, savedAt: 'now', savedBy: 'owner' });
const empty = asRecord('voice', null);

describe('a file, before it is kept', () => {
  it.each([
    ['', /voice\.md is empty/],
    [undefined, /voice\.md is empty/],
    ['no title line', /needs a title line/],
    ['# T\n\u0000', /not a plain text file/],
    ['# T\n\uFFFDquoted', /not saved as UTF-8/],
    [`# T\n${'x'.repeat(MAX_GUIDELINE_CHARS)}`, /the most is 40000/],
    ['---\nfile: tone.md\n---\n# Tone', /says it is tone\.md, not voice\.md/],
  ])('is refused with a sentence that never repeats its text (%#)', (text, message) => {
    expect(() => checkedText('voice', text)).toThrow(message);
  });

  it('is kept with one kind of line ending and no byte order mark', () => {
    expect(checkedText('voice', '\uFEFF---\r\nfile: voice.md\r\n---\r\n\r\n# Voice\r\n\r\nPlain.\r\n\r\n')).toBe('---\nfile: voice.md\n---\n\n# Voice\n\nPlain.\n');
  });
});

describe('the record of a file', () => {
  it('uses what was saved last, keeps the label the file gives itself, and goes back', () => {
    const one = save(empty, '---\nversion: 1.0\n---\n# One');
    const two = save(one, '# Two');
    expect(activeVersion(one)).toMatchObject({ version: 1, label: '1.0' });
    expect(two.versions.map(({ version }) => version)).toEqual([2, 1]);
    expect(activeVersion(CHANGES.use(two, { version: 1 })).text).toContain('# One');
    expect(() => CHANGES.use(two, { version: 9 })).toThrow(/not here any more/);
  });

  it('the same text again is the version that is already there', () => {
    const two = save(save(empty, '# One'), '# Two');
    expect(save(two, '# One\r\n')).toMatchObject({ active: 1, versions: { length: 2 } });
  });

  it('stopping keeps every version, and only the newest few are kept', () => {
    let record = empty;
    for (let n = 1; n <= KEPT_VERSIONS + 3; n += 1) record = save(record, `# ${n}`);
    expect(record.versions).toHaveLength(KEPT_VERSIONS);
    expect(record.versions[0].version).toBe(KEPT_VERSIONS + 3);
    const stopped = CHANGES.stop(record);
    expect(activeVersion(stopped)).toBeNull();
    expect(stopped.versions).toHaveLength(KEPT_VERSIONS);
  });

  it('a damaged document has nothing in use', () => {
    expect(asRecord('tone', { active: 3, versions: [{ version: 3 }, null, { version: 'x', text: 'y' }] })).toMatchObject({ active: 0, versions: [] });
  });
});

it('the documents are in the database\'s own partition and in the content archive', () => {
  expect(GUIDELINE_PARTITION).toBe(ADMIN_CONFIG_PARTITION);
  for (const { docId } of Object.values(GUIDELINE_FILES)) expect(ADMIN_CONFIG_KEEP.ids).toContain(docId);
});
