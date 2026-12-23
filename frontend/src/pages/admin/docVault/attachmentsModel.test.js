/**
 * The browser's checks before a file is attached (attachmentsModel.js): the
 * name, the size, the count and the first bytes, as the API checks them.
 */
import { describe, expect, it } from 'vitest';
import {
  ATTACHMENT_KINDS,
  KIND_LIST,
} from '../../../../../functions/src/lib/doc-vault/file-kinds.js';
import { MAX_ATTACHMENT_BYTES as SERVER_MAX } from '../../../../../functions/src/lib/doc-vault/attachment-file.js';
import {
  FILE_KINDS,
  KINDS_IN_WORDS,
  MAX_ATTACHMENT_BYTES,
  attachmentProblem,
  attachmentRoute,
  attachmentsRoute,
  fileToBase64,
  formatFileSize,
  bytesFitKind,
  kindFromName,
} from './attachmentsModel';

const PDF = new TextEncoder().encode('%PDF-1.7\n%stub');
const ZIP = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x06, 0x00]);
const fileOf = (bytes, name) => new File([bytes], name);

describe('routes', () => {
  it('names the list and one file under the document', () => {
    expect(attachmentsRoute('doc 1')).toBe('cms/doc-vault/doc%201/attachments');
    expect(attachmentRoute('doc-1', 'a/b')).toBe('cms/doc-vault/doc-1/attachments/a%2Fb');
  });
});

describe('kinds', () => {
  it('reads the kind from the name and from the first bytes', () => {
    expect(kindFromName('Letter.PDF')).toBe('pdf');
    expect(kindFromName('Form.docx')).toBe('docx');
    expect(kindFromName('Old.doc')).toBeNull();
    expect(kindFromName('notes.pdf.exe')).toBeNull();
    expect(kindFromName('Photo.JPEG')).toBe('jpg');
    expect(bytesFitKind(PDF, 'pdf')).toBe(true);
    expect(bytesFitKind(ZIP, 'docx')).toBe(true);
    expect(bytesFitKind(ZIP, 'xlsx')).toBe(true);
    expect(bytesFitKind(PDF, 'png')).toBe(false);
    expect(bytesFitKind(undefined, 'pdf')).toBe(false);
  });

  it('are the server’s kinds, extensions, types, words and size', () => {
    const plain = (kinds) =>
      Object.fromEntries(
        Object.entries(kinds).map(([key, k]) => [key, [[...k.extensions], k.contentType]])
      );
    expect(plain(FILE_KINDS)).toEqual(plain(ATTACHMENT_KINDS));
    expect(KINDS_IN_WORDS).toBe(KIND_LIST);
    expect(MAX_ATTACHMENT_BYTES).toBe(SERVER_MAX);
  });

  it('writes a size in bytes, KB or MB', () => {
    expect(formatFileSize(1)).toBe('1 byte');
    expect(formatFileSize(2048)).toBe('2.0 KB');
    expect(formatFileSize(MAX_ATTACHMENT_BYTES)).toBe('20.0 MB');
    expect(formatFileSize(-1)).toBe('');
  });
});

describe('attachmentProblem', () => {
  it('lets a PDF and a Word file through', async () => {
    expect(await attachmentProblem(fileOf(PDF, 'Letter.pdf'), { count: 0 })).toBeNull();
    expect(await attachmentProblem(fileOf(ZIP, 'Form.docx'), { count: 9 })).toBeNull();
  });

  it('refuses another kind, a full document, an empty or too large file and a renamed file', async () => {
    expect(await attachmentProblem(fileOf(PDF, 'Letter.doc'), { count: 0 })).toMatch(
      /This file is another kind/
    );
    expect(await attachmentProblem(fileOf(PDF, 'Letter.pdf'), { count: 10 })).toMatch(
      /at most 10 files/
    );
    expect(await attachmentProblem(fileOf(new Uint8Array(), 'Letter.pdf'), { count: 0 })).toMatch(
      /empty/
    );
    const big = { name: 'Big.pdf', size: MAX_ATTACHMENT_BYTES + 1, slice: () => new Blob([PDF]) };
    expect(await attachmentProblem(big, { count: 0 })).toMatch(/at most 20\.0 MB/);
    expect(
      await attachmentProblem(fileOf(new TextEncoder().encode('<html>'), 'Page.pdf'), { count: 0 })
    ).toMatch(/says it is a PDF file, but it is not/);
    expect(await attachmentProblem(fileOf(PDF, 'Pdf.docx'), { count: 0 })).toMatch(
      /says it is a Word file, but it is not/
    );
  });

  it('refuses a name the API would refuse, before reading the file', async () => {
    const refused = (name) => attachmentProblem(fileOf(PDF, name), { count: 0 });
    expect(await refused('   ')).toMatch(/A file name is required/);
    expect(await refused(`${'a'.repeat(197)}.pdf`)).toMatch(/at most 200 characters/);
    expect(await refused(`${'a'.repeat(196)}.pdf`)).toBeNull();
    expect(await refused('a\u0007b.pdf')).toMatch(/character that is not allowed/);
    expect(await refused('invoice\u202efdp.pdf')).toMatch(/character that is not allowed/);
    for (const char of '<>:"|?*') {
      expect(await refused(`a${char}b.pdf`)).toMatch(/character that is not allowed/);
    }
    // A File's name is made well-formed by the browser, so a lone surrogate is tried on a stand-in.
    const half = { name: 'half\ud83d.pdf', size: PDF.length, slice: () => new Blob([PDF]) };
    expect(await attachmentProblem(half, { count: 0 })).toMatch(/character that is not allowed/);
    expect(await refused('.pdf')).toMatch(/This file is another kind/);
    expect(await refused('Letter .pdf')).toBeNull();
  });
});

describe('fileToBase64', () => {
  it('reads the bytes as base64, a large file in pieces', async () => {
    expect(await fileToBase64(fileOf(PDF, 'a.pdf'))).toBe(btoa('%PDF-1.7\n%stub'));
    const large = new Uint8Array(100000).fill(65);
    expect(await fileToBase64(fileOf(large, 'a.pdf'))).toBe(btoa('A'.repeat(100000)));
  });
});
