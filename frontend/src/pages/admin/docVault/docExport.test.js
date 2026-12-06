/**
 * The Word and PDF downloads (docExport.js), made with the real libraries
 * and read back: the Word file is unzipped and its XML checked, the PDF is
 * read as the text it is written in.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as docx from 'docx';
import { jsPDF } from 'jspdf';
import { strFromU8, unzipSync } from 'fflate';
import {
  buildDocx,
  buildPdf,
  downloadDocument,
  fileNameFor,
  saveBlob,
  toPdfText,
} from './docExport';
import { attachmentFileName } from './saveBlob';

const BODY = [
  '# Dear team',
  '',
  'I am **very** keen – it’s “great”, café.',
  'See [the role](https://example.com/role).',
  '',
  '- one',
  '  - nested',
  '1. first',
  '2. second',
  '',
  '> quoted',
  '',
  '---',
  '',
  '```',
  'npm ci',
  '```',
].join('\n');

const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());

async function wordXml(blob) {
  const files = unzipSync(await bytesOf(blob));
  return {
    document: strFromU8(files['word/document.xml']),
    rels: strFromU8(files['word/_rels/document.xml.rels']),
    core: strFromU8(files['docProps/core.xml']),
  };
}

const pdfText = async (blob) => {
  const bytes = await bytesOf(blob);
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return text;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('attachmentFileName', () => {
  it('keeps the extension of the kind and drops what a name must not hold', () => {
    expect(attachmentFileName({ name: 'Signed letter.pdf', kind: 'pdf' })).toBe(
      'Signed letter.pdf'
    );
    expect(attachmentFileName({ name: 'a\u202egpj.docx', kind: 'docx' })).toBe('a gpj.docx');
    expect(attachmentFileName({ name: '../x.exe', kind: 'pdf' })).toBe('x.exe.pdf');
    expect(attachmentFileName({ name: '', kind: 'docx' })).toBe('document.docx');
  });
});

describe('fileNameFor', () => {
  it('names the file after the title, without the characters a file name cannot hold', () => {
    expect(fileNameFor('Cover letter', 'docx')).toBe('Cover letter.docx');
    expect(fileNameFor('  A: letter / to "you"?  ', 'pdf')).toBe('A letter to you.pdf');
    expect(fileNameFor('Lettre à l’équipe', 'pdf')).toBe('Lettre à l’équipe.pdf');
    expect(fileNameFor('...', 'pdf')).toBe('document.pdf');
    expect(fileNameFor('', 'docx')).toBe('document.docx');
    expect(fileNameFor('x'.repeat(300), 'pdf')).toBe(`${'x'.repeat(100)}.pdf`);
  });

  it('cuts a long name by characters, so an emoji is never cut in half', () => {
    const name = fileNameFor(`${'x'.repeat(99)}\u{1F600}\u{1F600}`, 'pdf');
    expect(name).toBe(`${'x'.repeat(99)}\u{1F600}.pdf`);
    expect(name.isWellFormed()).toBe(true);
  });

  it('adds _ to a name Windows keeps for a device', () => {
    for (const reserved of ['CON', 'prn', 'Aux', 'nul', 'COM1', 'com9', 'LPT1', 'lpt9']) {
      expect(fileNameFor(reserved, 'pdf')).toBe(`${reserved}_.pdf`);
    }
    expect(fileNameFor('con.backup', 'docx')).toBe('con_.backup.docx');
    expect(fileNameFor('Console', 'pdf')).toBe('Console.pdf');
    expect(fileNameFor('COM10', 'pdf')).toBe('COM10.pdf');
    expect(fileNameFor('COM0', 'pdf')).toBe('COM0.pdf');
  });
});

describe('toPdfText', () => {
  it('writes typographic characters as plain ones and anything outside Latin-1 as ?', () => {
    expect(toPdfText('It’s “ok” – café • € …')).toBe('It\'s "ok" - café · EUR ...');
    expect(toPdfText('中 😀')).toBe('? ?');
  });
});

describe('buildDocx', () => {
  it('makes a Word file whose text, headings, lists, link and title match the document', async () => {
    const blob = await buildDocx({ title: 'Cover letter', body: BODY }, docx);
    const bytes = await bytesOf(blob);
    expect([...bytes.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const { document, rels, core } = await wordXml(blob);
    expect(document).toContain('Heading1');
    expect(document).toContain('it’s “great”, café.');
    expect(document).toMatch(/<w:b\/>[\s\S]*?very/);
    expect(document).toContain('<w:hyperlink');
    expect(rels).toContain('https://example.com/role');
    expect(document).toContain('w:numPr');
    expect(document).toContain('Courier New');
    expect(core).toContain('Cover letter');
  });

  it('numbers a Word list as the PDF does, nested lists and starts included', async () => {
    const body = '5. first\n6. second\n  3. nested\n  - bullet\n  1. again\n\n1. other';
    const { document } = await wordXml(await buildDocx({ title: 'N', body }, docx));
    const numbers = [...document.matchAll(/<w:t[^>]*>(\d+)\.<\/w:t>/g)].map((m) => m[1]);
    expect(numbers).toEqual(['5', '6', '3', '1', '1']);
  });

  it('loads the library itself when none is passed', async () => {
    const blob = await buildDocx({ title: 'T', body: 'Hello' });
    const { document } = await wordXml(blob);
    expect(document).toContain('Hello');
  });
});

describe('buildPdf', () => {
  it('makes a PDF with the text, a clickable link and the title', async () => {
    const blob = await buildPdf({ title: 'Cover letter', body: BODY }, jsPDF);
    const text = await pdfText(blob);
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text).toContain('Dear team');
    expect(text).toContain('it\'s "great", caf');
    expect(text).toContain('/URI (https://example.com/role)');
    expect(text).toContain('/Title (Cover letter)');
  });

  it('keeps the spaces of code and squeezes only those of prose', async () => {
    const body = 'Two   spaces here.\n\n```\nif (x) {\n    indented();\n}\n```';
    const text = await pdfText(await buildPdf({ title: 'Code', body }, jsPDF));
    expect(text).toContain('(    indented\\(\\);) Tj');
    expect(text).toContain('(Two spaces here.) Tj');
  });

  it('numbers a list from its first number, counting numbered items only', async () => {
    const started = await pdfText(
      await buildPdf({ title: 'N', body: '5. first\n6. second' }, jsPDF)
    );
    expect(started).toContain('(5.) Tj');
    expect(started).toContain('(6.) Tj');
    const mixed = await pdfText(
      await buildPdf({ title: 'N', body: '- a\n- b\n1. first\n2. second' }, jsPDF)
    );
    expect(mixed).toContain('(1.) Tj');
    expect(mixed).toContain('(2.) Tj');
    expect(mixed).not.toContain('(3.) Tj');
  });

  it('adds pages when the text is longer than one', async () => {
    const body = Array.from(
      { length: 200 },
      (_, i) => `Paragraph ${i} with some words in it.`
    ).join('\n\n');
    const text = await pdfText(await buildPdf({ title: 'Long', body }));
    expect(text.match(/\/Type \/Page\b/g).length).toBeGreaterThan(3);
    expect(text).toContain('Paragraph 199');
  });

  it('cuts a 20,000-character unbroken word in well under a second', async () => {
    const started = performance.now();
    const text = await pdfText(await buildPdf({ title: 'W', body: 'x'.repeat(20000) }, jsPDF));
    expect(performance.now() - started).toBeLessThan(1000);
    const drawn = text.match(/\((x+)\) Tj/g).map((part) => part.length - '() Tj'.length);
    expect(drawn.reduce((sum, n) => sum + n, 0)).toBe(20000);
  });

  it('cuts a word longer than the line', async () => {
    const text = await pdfText(await buildPdf({ title: 'W', body: 'x'.repeat(400) }, jsPDF));
    expect(text.match(/\(x+\) Tj/g).length).toBeGreaterThan(1);
  });
});

describe('downloadDocument', () => {
  it('hands the browser a file named after the title and keeps nothing', async () => {
    vi.useFakeTimers();
    const created = vi.fn(() => 'blob:local/1');
    const revoked = vi.fn();
    URL.createObjectURL = created;
    URL.revokeObjectURL = revoked;
    const clicks = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() {
      clicks.push({ download: this.download, href: this.getAttribute('href') });
    });
    await downloadDocument('pdf', { title: 'Cover letter', body: 'Hello' });
    expect(created.mock.calls[0][0]).toBeInstanceOf(Blob);
    expect(clicks).toEqual([{ download: 'Cover letter.pdf', href: 'blob:local/1' }]);
    expect(document.querySelector('a[download]')).toBeNull();
    vi.runAllTimers();
    expect(revoked).toHaveBeenCalledWith('blob:local/1');
    vi.useRealTimers();
  });

  it('saveBlob uses the name it is given', () => {
    URL.createObjectURL = vi.fn(() => 'blob:local/2');
    URL.revokeObjectURL = vi.fn();
    const names = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() {
      names.push(this.download);
    });
    saveBlob(new Blob(['x']), 'Letter.docx');
    expect(names).toEqual(['Letter.docx']);
  });
});
