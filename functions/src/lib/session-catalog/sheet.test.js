/**
 * The sheet PDF's pure rules (#2451; design: docs/architecture/session-profiles.md,
 * section 2). The routes that use them are tested in profile-routes.test.js.
 */
import { describe, expect, it } from 'vitest';
import { isReservedBlobPath } from '../blob-paths.js';
import {
  MAX_SHEET_BYTES,
  SHEET_CONTAINER,
  isSheetBlobPath,
  readSheetBytes,
  readSheetName,
  sheetBlobPath,
} from './sheet.js';
import { PUBLIC_MEDIA_CONTAINERS } from '../blob-paths.js';

const PDF = Buffer.from('%PDF-1.7\n% placeholder sheet\n%%EOF\n', 'latin1');

describe('the sheet name', () => {
  it('takes a .pdf name and drops a folder in front of it', () => {
    expect(readSheetName('folder/Example Sheet.PDF')).toEqual({ name: 'Example Sheet.PDF' });
  });

  it.each([
    ['no name', ''],
    ['another kind of file', 'example.docx'],
    ['no extension', 'example'],
    ['a control character', 'exa\u0007mple.pdf'],
    ['a bidi override', 'example‮fdp.exe.pdf'],
    ['too long a name', `${'x'.repeat(200)}.pdf`],
  ])('refuses %s, without repeating the name', (_, name) => {
    const out = readSheetName(name);
    expect(out.error).toBeTruthy();
    if (name) expect(out.error).not.toContain(name);
  });
});

describe('the sheet bytes', () => {
  it('takes a PDF and gives its fingerprint', () => {
    const out = readSheetBytes(PDF.toString('base64'));
    expect(out.bytes.equals(PDF)).toBe(true);
    expect(out.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('refuses a file named .pdf whose bytes are not a PDF', () => {
    expect(readSheetBytes(Buffer.from('<html>not a pdf</html>').toString('base64')).refusal).toBe('NOT_A_PDF');
  });

  it('refuses an empty file', () => {
    expect(readSheetBytes('').refusal).toBe('EMPTY');
  });

  it('refuses a file over 10 MB before decoding it', () => {
    expect(MAX_SHEET_BYTES).toBe(10 * 1024 * 1024);
    const big = Buffer.concat([PDF, Buffer.alloc(MAX_SHEET_BYTES)]);
    expect(readSheetBytes(big.toString('base64')).refusal).toBe('TOO_LARGE');
  });
});

describe('where the sheet is kept', () => {
  it('is the private content container, which the anonymous media route does not serve', () => {
    expect(SHEET_CONTAINER).toBe('content');
    expect(PUBLIC_MEDIA_CONTAINERS.has(SHEET_CONTAINER)).toBe(false);
  });

  it('is a reserved folder, however the path is spelled', () => {
    const path = sheetBlobPath('example-session-a', 'f1');
    expect(path).toBe('session-catalog/example-session-a/f1.pdf');
    for (const spelled of [path, `./${path}`, `x/../${path}`, path.replace(/\//g, '\\'), 'Session-Catalog/a.pdf']) {
      expect(isReservedBlobPath(spelled)).toBe(true);
    }
  });

  it('names only this entry\'s own sheets', () => {
    expect(isSheetBlobPath('session-catalog/example-session-a/f1.pdf', 'example-session-a')).toBe(true);
    expect(isSheetBlobPath('session-catalog/example-session-b/f1.pdf', 'example-session-a')).toBe(false);
    expect(isSheetBlobPath('session-catalog/example-session-a/../other/f1.pdf', 'example-session-a')).toBe(false);
    expect(isSheetBlobPath('session-catalog/example-session-a/', 'example-session-a')).toBe(false);
    expect(isSheetBlobPath('doc-vault/example-session-a/f1.pdf', 'example-session-a')).toBe(false);
    expect(isSheetBlobPath(undefined, 'example-session-a')).toBe(false);
  });
});
