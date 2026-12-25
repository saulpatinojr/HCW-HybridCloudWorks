/** A certification's evidence kept in the Doc Vault (cert-evidence-files.js). */
import { describe, it, expect } from 'vitest';
import { EVIDENCE_FILES_MAX, cleanEvidenceFiles } from './cert-evidence-files.js';
import { CERTIFICATION_FIELDS, validateCertification } from './certification-rules.js';
import { sanitizeCertification } from '../snapshots-publish.js';
import { cleanFiles } from '../ambassador/fields.js';

const file = { documentId: 'doc-1', attachmentId: 'att-1' };

describe('a certification keeps references to Doc Vault evidence', () => {
  it('keeps a stored file and a text document, each with its name', () => {
    const kept = cleanEvidenceFiles([
      { name: ' Score report.pdf ', vault: file, bytes: 10, url: 'https://example.com/x' },
      { name: 'Cover note', vault: { documentId: 'doc-2' } },
    ]);
    expect(kept).toEqual([
      { name: 'Score report.pdf', vault: file },
      { name: 'Cover note', vault: { documentId: 'doc-2' } },
    ]);
  });

  it('leaves out an entry that names nothing in the vault', () => {
    const kept = cleanEvidenceFiles([
      null,
      'doc-1',
      { name: 'No reference' },
      { name: 'A link', url: 'https://example.com/file.pdf' },
      { name: 'Bad id', vault: { documentId: '../other' } },
      { name: 'Empty file id', vault: { documentId: 'doc-1', attachmentId: '' } },
    ]);
    expect(kept).toEqual([]);
    expect(cleanEvidenceFiles('doc-1')).toEqual([]);
  });

  it('keeps each reference once, and names a nameless one', () => {
    const kept = cleanEvidenceFiles([{ vault: file }, { name: 'Again', vault: file }]);
    expect(kept).toEqual([{ name: 'Document', vault: file }]);
  });

  it(`keeps at most ${EVIDENCE_FILES_MAX}`, () => {
    const many = Array.from({ length: EVIDENCE_FILES_MAX + 5 }, (_, i) => ({
      name: `File ${i}`,
      vault: { documentId: `doc-${i}` },
    }));
    expect(cleanEvidenceFiles(many)).toHaveLength(EVIDENCE_FILES_MAX);
  });

  it('is a field a certification save accepts and cleans', () => {
    expect(CERTIFICATION_FIELDS).toContain('evidenceFiles');
    const { value } = validateCertification({ evidenceFiles: [{ name: 'Report', vault: file }, 7] });
    expect(value).toEqual({ evidenceFiles: [{ name: 'Report', vault: file }] });
    // A save that does not send the field leaves what is stored alone.
    expect(validateCertification({ code: 'EX-100' }).value).toEqual({ code: 'EX-100' });
  });

  it('is never in the public certification list', () => {
    const published = sanitizeCertification({
      id: 'c1',
      name: 'Example Certified Associate',
      display: true,
      evidenceFiles: [{ name: 'Report', vault: file }],
    });
    expect(published).not.toHaveProperty('evidenceFiles');
    expect(JSON.stringify(published)).not.toContain('doc-1');
  });

  it('reads a reference by the same rule as the other Pages that keep one', () => {
    const [entry] = cleanFiles([{ name: 'Report', vault: file }]);
    expect(entry.vault).toEqual(cleanEvidenceFiles([{ vault: file }])[0].vault);
  });
});
