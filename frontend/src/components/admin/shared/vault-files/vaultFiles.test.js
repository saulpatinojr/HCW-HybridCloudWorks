/**
 * The name a Page shows for a Doc Vault file it keeps a reference to. The
 * vault owns the name, so it is read from the vault's list each time; the
 * name kept on the record is shown only when the list cannot say. What must
 * hold:
 *
 *   - a row the list holds gives its name today, for a file and a text document;
 *   - a list that is still loading, failed, has no such row, or was cut short
 *     before the row, falls back to the name kept;
 *   - a server that does not list text documents falls back for a text document;
 *   - the kind of a shown entry comes from the entry as kept, never the new name.
 */
import { describe, expect, it } from 'vitest';
import { documentRow, kindOf, libraryRows, listedRow, liveName, shownEntry } from './vaultFiles';

const FILE = { id: 'att-1', documentId: 'doc-1', name: 'Report.pdf', kind: 'pdf' };
const NOTE = { id: 'doc-2', title: 'Cover note, second draft' };

const library = ({
  status = 'ready',
  files = [FILE],
  documents = [NOTE],
  truncated = false,
} = {}) => {
  const rows = documents === null ? null : documents.map(documentRow);
  return {
    status,
    files,
    documents: rows,
    truncated,
    rows: libraryRows({ files, documents: rows }),
  };
};

const FILE_ENTRY = { name: 'Report.pdf', vault: { documentId: 'doc-1', attachmentId: 'att-1' } };
const NOTE_ENTRY = { name: 'Cover note', vault: { documentId: 'doc-2' } };

describe('liveName', () => {
  it('reads the name the vault gives today', () => {
    expect(liveName(NOTE_ENTRY, library())).toBe('Cover note, second draft');
    expect(liveName(FILE_ENTRY, library())).toBe('Report.pdf');
  });

  it.each(['loading', 'error', 'unavailable', 'denied'])(
    'shows the name kept while the list is %s',
    (status) => {
      expect(liveName(NOTE_ENTRY, library({ status }))).toBe('Cover note');
    }
  );

  it('shows the name kept when the list has no such row', () => {
    expect(liveName(NOTE_ENTRY, library({ documents: [] }))).toBe('Cover note');
    // A file and a text document of one document are different references.
    expect(liveName({ name: 'Kept', vault: { documentId: 'doc-1' } }, library())).toBe('Kept');
  });

  it('reads a row a cut-short list still holds, and falls back for one it lost', () => {
    expect(liveName(NOTE_ENTRY, library({ truncated: true }))).toBe('Cover note, second draft');
    expect(liveName(NOTE_ENTRY, library({ truncated: true, documents: [] }))).toBe('Cover note');
  });

  it('shows the name kept for a text document on a server that lists none', () => {
    expect(liveName(NOTE_ENTRY, library({ documents: null }))).toBe('Cover note');
  });

  it('shows the name kept when the vault has no name to give, or no list was passed', () => {
    expect(liveName(NOTE_ENTRY, library({ documents: [{ id: 'doc-2', title: '  ' }] }))).toBe(
      'Cover note'
    );
    expect(liveName(NOTE_ENTRY, undefined)).toBe('Cover note');
    expect(listedRow(undefined, library())).toBeNull();
  });
});

describe('shownEntry', () => {
  it('carries the live name and leaves the entry kept as it was', () => {
    const shown = shownEntry(NOTE_ENTRY, library());
    expect(shown).toMatchObject({ name: 'Cover note, second draft', vault: NOTE_ENTRY.vault });
    expect(NOTE_ENTRY).toEqual({ name: 'Cover note', vault: { documentId: 'doc-2' } });
  });

  it('keeps the kind of the entry as kept, whatever the new name ends in', () => {
    const renamed = library({ documents: [{ id: 'doc-2', title: 'Notes.pdf' }] });
    expect(shownEntry(NOTE_ENTRY, renamed).kind).toBe('md');
    const odd = library({ files: [{ ...FILE, name: 'Report.docx' }] });
    expect(shownEntry(FILE_ENTRY, odd)).toMatchObject({ name: 'Report.docx', kind: 'pdf' });
  });

  it('gives no kind from the new name when the name kept had none', () => {
    const kept = { name: 'Report', vault: FILE_ENTRY.vault };
    const shown = shownEntry(kept, library({ files: [{ ...FILE, name: 'Report.docx' }] }));
    expect(shown.name).toBe('Report.docx');
    expect(kindOf(shown)).toBeNull();
    // An entry as kept, with no kind of its own, is still read from its name.
    expect(kindOf({ name: 'Report.docx', vault: FILE_ENTRY.vault })).toBe('docx');
    expect(kindOf(FILE)).toBe('pdf');
  });

  it('answers an entry that is not a vault reference as it is', () => {
    const old = { name: 'old.pdf', path: 'a/old.pdf' };
    expect(shownEntry(old, library())).toBe(old);
  });
});
