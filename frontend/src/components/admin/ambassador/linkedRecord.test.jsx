/**
 * A linked evidence row on the Ambassador page (linkedRecord.js,
 * FromRecord.jsx): the record's facts are shown live and are read-only, the
 * record's own links and documents are listed, a changed or missing record
 * is said in one line, a save leaves the record's fields out, and a server
 * that sends no `source` block leaves every screen as it was. Made-up rows.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('@/lib/api', () => ({
  getJSON: () => new Promise(() => {}),
  postJSON: vi.fn(),
  authedFetch: vi.fn(),
}));

import EvidenceCard from './EvidenceCard';
import EvidenceEditor from './EvidenceEditor';
import { filedWords, linkedRecord, withoutRecordFields } from './linkedRecord';

const LINKED = {
  id: 'ev-cert',
  title: 'Example Certification (renamed)',
  date: '2026-03-02',
  url: 'https://example.test/verify',
  technology: ['Example Issuer'],
  description: 'Exam EX-100',
  notes: 'my note',
  sourceModule: 'certifications',
  sourceId: 'cert-example',
  programIds: [],
  snapshot: {
    title: 'Example Certification',
    date: '2026-03-02',
    capturedAt: '2026-04-01T00:00:00Z',
  },
  source: {
    found: true,
    owned: ['title', 'date', 'url', 'technology', 'description'],
    changedSinceFiled: true,
    links: [{ label: 'Transcript', url: 'https://example.test/transcript' }],
    files: [{ name: 'Score report', vault: { documentId: 'doc-1', attachmentId: 'att-1' } }],
  },
};
/** The same row from a server that does not read the record yet. */
const { source: _source, ...OLD_SERVER } = LINKED;
const GONE = {
  ...LINKED,
  source: { found: false, owned: [], changedSinceFiled: false, links: [], files: [] },
};

const card = (item) =>
  render(
    <EvidenceCard
      item={item}
      byId={new Map()}
      onEdit={() => {}}
      onVerify={() => {}}
      onDelete={() => {}}
    />
  );
function editor(item) {
  const onSave = vi.fn(async () => true);
  render(
    <EvidenceEditor item={item} programs={[]} onSave={onSave} onClose={() => {}} saving={false} />
  );
  return onSave;
}

describe('linkedRecord', () => {
  it('is null for a row typed by hand and for a server that sends no block', () => {
    expect(linkedRecord({ id: 'ev-1', sourceModule: 'manual' })).toBeNull();
    expect(linkedRecord(OLD_SERVER)).toBeNull();
    expect(linkedRecord(null)).toBeNull();
  });

  it("names the record's Page, its address and the boxes that are the record's", () => {
    const record = linkedRecord(LINKED);
    expect(record.page).toBe('Certifications');
    expect(record.href).toContain('cert-example');
    expect([...record.owned]).toEqual(LINKED.source.owned);
    expect(linkedRecord(GONE).owned.size).toBe(0);
  });

  it("leaves the record's fields out of a save, and nothing out without a record", () => {
    const payload = { title: 'x', date: 'y', notes: 'z', programIds: [] };
    expect(withoutRecordFields(payload, linkedRecord(LINKED))).toEqual({
      notes: 'z',
      programIds: [],
    });
    expect(withoutRecordFields(payload, null)).toBe(payload);
  });

  it('words what was filed', () => {
    expect(filedWords(LINKED.snapshot)).toBe('“Example Certification” (2026-03-02)');
    expect(filedWords(null)).toBe('');
  });
});

describe('the card of a linked row', () => {
  it("lists the record's links and documents and says it changed since it was filed", () => {
    card(LINKED);
    const from = screen.getByTestId('record-evidence');
    expect(within(from).getByRole('link', { name: /Transcript/ })).toHaveAttribute(
      'href',
      'https://example.test/transcript'
    );
    expect(
      within(from)
        .getByRole('link', { name: /Score report/ })
        .getAttribute('href')
    ).toContain('doc-1');
    expect(screen.getByTestId('record-changed')).toHaveTextContent(
      'it was “Example Certification”'
    );
  });

  // The server answers each text document under the title it has today
  // (functions/src/lib/ambassador/record-file-names.js); a server from before
  // that answers the name the record kept. The answer has the same shape
  // either way, and the card draws whichever name it is given.
  const withFiles = (files) => ({ ...LINKED, source: { ...LINKED.source, files } });
  const TEXT_REF = { documentId: 'letter-1' };

  it.each([
    ['the current title, from a server that reads it', 'Cover letter (final)'],
    ['the kept name, from a server that does not yet', 'Cover letter (draft)'],
  ])('draws a text document under %s, linked to the document', (_which, name) => {
    card(withFiles([{ name, vault: TEXT_REF }]));
    const link = within(screen.getByTestId('record-evidence')).getByRole('link', {
      name: (accessibleName) => accessibleName.startsWith(name),
    });
    expect(link.getAttribute('href')).toContain('letter-1');
  });

  it('draws "Document" for an entry with no name, and nothing for one with no reference', () => {
    card(withFiles([{ vault: TEXT_REF }, { name: 'No reference' }]));
    const from = screen.getByTestId('record-evidence');
    expect(within(from).getByRole('link', { name: /^Document/ })).toBeInTheDocument();
    expect(within(from).queryByText('No reference')).toBeNull();
  });

  it('says the record is gone, and lists nothing of it', () => {
    card(GONE);
    expect(screen.getByTestId('record-gone')).toHaveTextContent('no longer there');
    expect(screen.queryByTestId('record-evidence')).toBeNull();
  });

  it('is as it was on a server that sends no block', () => {
    card(OLD_SERVER);
    expect(screen.queryByTestId('record-evidence')).toBeNull();
    expect(screen.queryByTestId('record-changed')).toBeNull();
    expect(screen.queryByTestId('record-gone')).toBeNull();
  });
});

describe('the editor of a linked row', () => {
  it("makes the record's boxes read-only, says where to change them, and saves only the row's own", async () => {
    const onSave = editor(LINKED);
    const title = screen.getByLabelText('Title *');
    expect(title).toHaveAttribute('readonly');
    expect(title).toHaveAccessibleDescription(/Change it on Certifications/);
    expect(screen.getByLabelText('Technology')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Tags')).not.toHaveAttribute('readonly');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const [[sent]] = onSave.mock.calls;
    for (const key of LINKED.source.owned) expect(sent).not.toHaveProperty(key);
    expect(sent.notes).toBe('my note');
  });

  it('lets every box be typed in, and sends them, on a server that sends no block', async () => {
    const onSave = editor(OLD_SERVER);
    expect(screen.getByLabelText('Title *')).not.toHaveAttribute('readonly');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0].title).toBe(LINKED.title);
  });

  it('lets every box be typed in when the record is gone', () => {
    editor(GONE);
    expect(screen.getByLabelText('Title *')).not.toHaveAttribute('readonly');
    expect(screen.getByTestId('record-gone')).toBeInTheDocument();
  });
});
