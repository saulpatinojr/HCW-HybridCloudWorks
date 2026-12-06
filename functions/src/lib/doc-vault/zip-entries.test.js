/**
 * The ZIP index reader behind the Doc Vault's Word-file check: it lists the
 * names a well-formed archive's central directory holds, and answers null for
 * anything else, without reading past the buffer.
 */
import { describe, it, expect } from 'vitest';
import { MAX_ZIP_ENTRIES, readZipEntryNames } from './zip-entries.js';
import { makeZip } from '../../../test/zip-fixture.js';

const NAMES = ['[Content_Types].xml', 'word/document.xml'];

describe('readZipEntryNames', () => {
  it('lists the entry names of a well-formed archive, in index order', () => {
    expect(readZipEntryNames(makeZip(NAMES))).toEqual(NAMES);
    expect(readZipEntryNames(makeZip([]))).toEqual([]);
  });

  it('reads an archive whose end record is followed by a comment', () => {
    const zip = makeZip(NAMES);
    const comment = Buffer.from('a comment', 'latin1');
    zip.writeUInt16LE(comment.length, zip.length - 2);
    expect(readZipEntryNames(Buffer.concat([zip, comment]))).toEqual(NAMES);
  });

  it('answers null for bytes that are not a whole ZIP', () => {
    const zip = makeZip(NAMES);
    expect(readZipEntryNames('not a buffer')).toBeNull();
    expect(readZipEntryNames(Buffer.alloc(10))).toBeNull();
    expect(readZipEntryNames(Buffer.alloc(100))).toBeNull();
    expect(readZipEntryNames(zip.subarray(0, zip.length - 1))).toBeNull();
    expect(readZipEntryNames(zip.subarray(10))).toBeNull();
  });

  it('answers null for an index that points outside the archive or at the wrong record', () => {
    const at = (zip) => zip.length - 22;
    const pastEnd = makeZip(NAMES);
    pastEnd.writeUInt32LE(pastEnd.length, at(pastEnd) + 16);
    expect(readZipEntryNames(pastEnd)).toBeNull();

    const tooMany = makeZip(NAMES);
    tooMany.writeUInt16LE(3, at(tooMany) + 10);
    expect(readZipEntryNames(tooMany)).toBeNull();

    const zip64 = makeZip(NAMES);
    zip64.writeUInt32LE(0xffffffff, at(zip64) + 16);
    expect(readZipEntryNames(zip64)).toBeNull();

    const huge = makeZip(NAMES);
    huge.writeUInt16LE(MAX_ZIP_ENTRIES + 1, at(huge) + 10);
    expect(readZipEntryNames(huge)).toBeNull();
  });

  it('passes over the end record signature inside a comment', () => {
    const zip = makeZip(NAMES);
    const comment = Buffer.concat([Buffer.from([0x50, 0x4b, 0x05, 0x06]), Buffer.alloc(30)]);
    zip.writeUInt16LE(comment.length, zip.length - 2);
    expect(readZipEntryNames(Buffer.concat([zip, comment]))).toEqual(NAMES);
  });

  it('answers null for an index with no real entries behind it', () => {
    const real = makeZip(NAMES);
    const directoryAt = real.readUInt32LE(real.length - 22 + 16);
    // The index and end record of a real archive, behind a bare 4-byte signature.
    const fake = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), real.subarray(directoryAt)]);
    fake.writeUInt32LE(4, fake.length - 22 + 16);
    expect(readZipEntryNames(fake)).toBeNull();
  });

  it('answers null when a local header names another file than the index', () => {
    const zip = makeZip(NAMES);
    zip.write('X', 30, 'latin1');
    expect(readZipEntryNames(zip)).toBeNull();
  });

  it('answers null when an entry names a local header that is not there', () => {
    const zip = makeZip(NAMES);
    // The first local header's signature, overwritten.
    zip.writeUInt32LE(0, 0);
    expect(readZipEntryNames(zip)).toBeNull();
  });
});
