/**
 * What the scan reads out of a file (scan-text.js): a Word file's main part
 * unpacked under a cap, a PDF's text layer, a text file, a picture; and what
 * it refuses. Every text here is made up.
 */
import { describe, it, expect } from 'vitest';
import { GIF, JPG, PNG, docxOf, run, tinyPdf, wordXml } from '../../../test/doc-vault-scan.js';
import { makeZip } from '../../../test/zip-fixture.js';
import { Refusal } from './refusals.js';
import {
  MAX_DOCX_XML_BYTES,
  MAX_IMAGE_BYTES,
  MAX_PDF_BYTES,
  MAX_PDF_PAGES,
  MAX_SCAN_CHARS,
  decodeXmlEntities,
  docxXmlToText,
  readDocumentText,
  readDocxMainPart,
  readFileForScan,
  readPdfText,
  scanKindOf,
} from './scan-text.js';

/** The refusal a read ends in: its code and its sentence. */
async function refusalOf(work) {
  try {
    await work();
  } catch (error) {
    expect(error).toBeInstanceOf(Refusal);
    return { code: error.refusalCode, status: error.response.status, sentence: JSON.parse(error.response.body).error };
  }
  throw new Error('expected a refusal');
}

describe('the kinds of source', () => {
  it('names four kinds and refuses the rest', () => {
    expect(['txt', 'md', 'csv'].map(scanKindOf)).toEqual(['text', 'text', 'text']);
    expect(scanKindOf('docx')).toBe('docx');
    expect(scanKindOf('pdf')).toBe('pdf');
    expect(['png', 'jpg'].map(scanKindOf)).toEqual(['image', 'image']);
    expect(['xlsx', 'pptx', 'gif', 'webp', 'heic', 'exe', undefined].map(scanKindOf)).toEqual(Array(7).fill(null));
  });

  it.each(['xlsx', 'pptx', 'gif', 'webp', 'heic'])('refuses a .%s as unreadable, without looking at its bytes', async (kind) => {
    const refusal = await refusalOf(() => readFileForScan(kind, GIF));
    expect(refusal).toMatchObject({ code: 'UNREADABLE', status: 422 });
    expect(refusal.sentence).toMatch(/cannot be read for a form yet/);
    expect(refusal.sentence).toMatch(/filled by hand/);
  });

  it('refuses a file with no bytes', async () => {
    expect((await refusalOf(() => readFileForScan('txt', Buffer.alloc(0)))).code).toBe('UNREADABLE');
  });
});

describe('a text document and a text file', () => {
  it('reads the text as it is', async () => {
    expect(readDocumentText('  Example notes.\n')).toEqual({ kind: 'text', text: 'Example notes.', truncated: false });
    expect(await readFileForScan('md', Buffer.from('# Example\n\nA line.\n'))).toEqual({
      kind: 'text',
      text: '# Example\n\nA line.',
      truncated: false,
    });
  });

  it('cuts a long text at the cap and says so', async () => {
    const long = 'a'.repeat(MAX_SCAN_CHARS + 500);
    const read = await readFileForScan('txt', Buffer.from(long));
    expect(read.text).toHaveLength(MAX_SCAN_CHARS);
    expect(read.truncated).toBe(true);
    expect(readDocumentText('b'.repeat(MAX_SCAN_CHARS)).truncated).toBe(false);
  });

  it('refuses a document with no text, and a text file that is not text', async () => {
    expect(() => readDocumentText(' \n ')).toThrow(Refusal);
    expect((await refusalOf(() => readFileForScan('csv', Buffer.from(' \n')))).sentence).toMatch(/no text to read/);
    expect((await refusalOf(() => readFileForScan('txt', Buffer.from([0xc3, 0x28])))).sentence).toMatch(/could not be opened/);
  });
});

describe('a Word file', () => {
  it('reads the typed text: a paragraph is a line, a tab and a line break are kept', async () => {
    const xml = wordXml(
      run('Example Session'),
      `${run('Given on')}<w:r><w:tab/></w:r>${run('14 March 2026')}<w:r><w:br/></w:r>${run('in a made-up city')}`,
      ''
    );
    const read = await readFileForScan('docx', docxOf(xml));
    expect(read).toEqual({
      kind: 'docx',
      text: 'Example Session\nGiven on\t14 March 2026\nin a made-up city',
      truncated: false,
    });
  });

  it('decodes the five entities and numbered ones, and nothing else', () => {
    expect(decodeXmlEntities('Tom &amp; Ana &lt;b&gt; &quot;x&quot; &apos;y&apos;')).toBe('Tom & Ana <b> "x" \'y\'');
    expect(decodeXmlEntities('caf&#233; &#x1F600; &#xe9;')).toBe('café \u{1F600} é');
    // Decoded once: an escaped entity stays text.
    expect(decodeXmlEntities('&amp;lt;')).toBe('&lt;');
    // A name XML does not define, a number that is no character and a control character.
    expect(decodeXmlEntities('&nbsp; &#1114112; &#xD800; &#0; &#7;x')).toBe('&nbsp;    x');
  });

  it('leaves out what was not typed text: field codes, deleted text, properties and tables’ own tags', () => {
    const xml = wordXml(
      `<w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:del><w:r><w:delText>removed words</w:delText></w:r></w:del>${run('Kept words')}`,
      '<w:tbl><w:tblPr/></w:tbl>'
    );
    expect(docxXmlToText(xml)).toBe('Kept words\n\n');
  });

  it('reads a part that is stored, not packed', () => {
    const stored = makeZip(['[Content_Types].xml', { name: 'word/document.xml', data: wordXml(run('Stored')) }]);
    expect(docxXmlToText(readDocxMainPart(stored).toString('utf8')).trim()).toBe('Stored');
  });

  it('stops unpacking at the cap, whatever size the archive claims (a zip bomb)', async () => {
    // 9 MB of one letter packs to a few kilobytes, and the archive claims it unpacks to 10 bytes.
    const bomb = docxOf(wordXml(run('a'.repeat(MAX_DOCX_XML_BYTES + 1024 * 1024))), { statedBytes: 10 });
    expect(bomb.length).toBeLessThan(64 * 1024);
    expect(readDocxMainPart(bomb)).toBeNull();
    const refusal = await refusalOf(() => readFileForScan('docx', bomb));
    expect(refusal).toMatchObject({ code: 'UNREADABLE', status: 422 });
  });

  it('never unpacks another entry: a huge neighbour is not touched', async () => {
    const xml = wordXml(run('Small and readable'));
    const withNeighbour = makeZip([
      '[Content_Types].xml',
      { name: 'word/media/big.bin', data: Buffer.alloc(12 * 1024 * 1024), deflate: true },
      { name: 'word/document.xml', data: xml, deflate: true },
    ]);
    expect((await readFileForScan('docx', withNeighbour)).text).toBe('Small and readable');
  });

  it.each([
    ['is encrypted', { encrypted: true }],
    ['is packed in a way Word does not use', { method: 12 }],
    ['claims the ZIP64 size', { statedBytes: 0xffffffff }],
  ])('refuses a main part that %s', async (_what, part) => {
    expect(readDocxMainPart(docxOf(wordXml(run('x')), part))).toBeNull();
  });

  it('refuses an archive with no main part, with two, and bytes that are no archive', async () => {
    const part = { name: 'word/document.xml', data: wordXml(run('x')), deflate: true };
    expect(readDocxMainPart(makeZip(['[Content_Types].xml']))).toBeNull();
    expect(readDocxMainPart(makeZip([part, part]))).toBeNull();
    expect(readDocxMainPart(Buffer.from('not an archive at all, just words'))).toBeNull();
    // Packed bytes that are not deflate at all.
    expect(readDocxMainPart(makeZip([{ name: 'word/document.xml', data: 'plain', method: 8 }]))).toBeNull();
    expect((await refusalOf(() => readFileForScan('docx', makeZip(['a.txt'])))).sentence).toMatch(/could not be opened/);
  });

  it('refuses a Word file with no typed text', async () => {
    expect((await refusalOf(() => readFileForScan('docx', docxOf(wordXml('')))))).toMatchObject({ code: 'UNREADABLE' });
  });
});

describe('a PDF', () => {
  it('reads the text layer of a real PDF', async () => {
    const read = await readFileForScan('pdf', tinyPdf(['Example Session given on 2026-03-14', 'A second line']));
    expect(read.kind).toBe('pdf');
    expect(read.text).toContain('Example Session given on 2026-03-14');
    expect(read.text).toContain('A second line');
    expect(read.truncated).toBe(false);
  });

  it('refuses a PDF with no text in it, and says a scanned PDF cannot be read yet', async () => {
    const refusal = await refusalOf(() => readFileForScan('pdf', tinyPdf([])));
    expect(refusal).toMatchObject({ code: 'UNREADABLE', status: 422 });
    expect(refusal.sentence).toMatch(/scanned PDF cannot be read yet/);
    expect(refusal.sentence).toMatch(/filled by hand/);
  });

  it('refuses bytes that are not a PDF, without repeating what the reader said', async () => {
    const refusal = await refusalOf(() => readFileForScan('pdf', Buffer.from('%PDF-1.4 and then nothing a reader can use')));
    expect(refusal.code).toBe('UNREADABLE');
    expect(refusal.sentence).toMatch(/could not be opened/);
    expect(refusal.sentence).not.toMatch(/Invalid|structure|Exception/);
  });

  it('refuses a PDF over the size cap without opening it', async () => {
    let opened = false;
    const pdfText = async () => {
      opened = true;
      return { text: 'x', more: false };
    };
    const refusal = await refusalOf(() => readFileForScan('pdf', Buffer.alloc(MAX_PDF_BYTES + 1, 1), { pdfText }));
    expect(refusal.sentence).toMatch(/too large/);
    expect(opened).toBe(false);
  });

  it('says the text was cut when pages were left unread or the text is over the cap', async () => {
    const some = await readFileForScan('pdf', tinyPdf(['x']), { pdfText: async () => ({ text: 'First pages', more: true }) });
    expect(some).toEqual({ kind: 'pdf', text: 'First pages', truncated: true });
    const long = await readFileForScan('pdf', tinyPdf(['x']), {
      pdfText: async () => ({ text: 'c'.repeat(MAX_SCAN_CHARS + 1), more: false }),
    });
    expect(long.text).toHaveLength(MAX_SCAN_CHARS);
    expect(long.truncated).toBe(true);
  });

  it('stops reading pages when its time is up, and says pages were left', async () => {
    // A clock that jumps a minute at every look: the first look sets the deadline, the second is past it.
    let at = 0;
    const read = await readPdfText(tinyPdf(['Never read']), { now: () => (at += 60_000) });
    expect(read).toEqual({ text: '', more: true });
    expect(MAX_PDF_PAGES).toBeGreaterThan(0);
  });
});

describe('a picture', () => {
  it('hands over a .png or a .jpg as a picture with its own type', async () => {
    expect(await readFileForScan('png', PNG)).toEqual({
      kind: 'image',
      image: { mimeType: 'image/png', data: PNG.toString('base64') },
      truncated: false,
    });
    expect((await readFileForScan('jpg', JPG)).image.mimeType).toBe('image/jpeg');
  });

  it('refuses a picture over the size cap', async () => {
    const refusal = await refusalOf(() => readFileForScan('png', Buffer.alloc(MAX_IMAGE_BYTES + 1, 1)));
    expect(refusal).toMatchObject({ code: 'UNREADABLE', status: 422 });
    expect(refusal.sentence).toMatch(/too large/);
  });
});
