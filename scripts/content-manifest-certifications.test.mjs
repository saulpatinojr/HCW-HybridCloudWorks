/**
 * The Certifications page's list on the content manifest
 * (lib/content-manifest-certifications.mjs): which rows and fields are
 * written into a file that is public for good, what is left out, and what
 * happens when the list cannot be read. Every certification is made up.
 */
import { describe, expect, it } from 'vitest';
import { buildManifest, withCertifications } from './build-content-manifest.mjs';
import {
  CERTIFICATIONS_KEY,
  certificationsSeed,
  fetchCertificationsSnapshot,
  previousCertificationsEntry,
} from './lib/content-manifest-certifications.mjs';

const SHOWN = {
  id: 'b-shown',
  name: 'Example Architect Expert',
  issuer: ['Example Issuer'],
  issueDate: '2025-01-10T06:00:00.000Z',
  expDate: '2027-01-10T06:00:00.000Z',
  certState: true,
  code: 'EX-300',
  verifyUrl: 'https://example.com/verify/1',
  displayOrder: 2,
  featured: true,
  tags: ['cloud', 7, 'x'.repeat(3000)],
  display: true,
  credentialImage: 'https://images.example.com/badge.png',
  image: [{ downloadURL: 'https://media.example.com/badge-copy.png', ref: 'private/path' }],
  // Shown in the certification's window only, and the owner can take an
  // evidence item back from public view: never written.
  evidence: [{ type: 'document', name: 'Example score report.pdf', kind: 'pdf' }],
  prerequisites: ['a-older'],
  // Not fields the list draws.
  notes: 'kept in the admin only',
};
const OLDER = { id: 'a-older', Name: 'Example Associate', Issuer: 'Example Issuer', Display: true };
const HIDDEN = { id: 'c-hidden', name: 'Hidden Certification', display: false };
const NAMELESS = { id: 'd-nameless', display: true };

const snapshot = {
  generatedAt: '2026-12-26T05:01:07.538Z',
  publishedAt: '2026-12-26T05:01:07.538Z',
  items: [SHOWN, HIDDEN, NAMELESS, OLDER, null, 'text', []],
};

describe('the Certifications page list on the manifest', () => {
  it('writes only rows ticked for display that have an id and a name, in id order', () => {
    const seed = certificationsSeed(snapshot);
    expect(seed.items.map((row) => row.id)).toEqual(['a-older', 'b-shown']);
  });

  it('writes only the fields the list reads, and only plain values', () => {
    const [, row] = certificationsSeed(snapshot).items;
    expect(row).toEqual({
      id: 'b-shown',
      display: true,
      name: 'Example Architect Expert',
      issuer: 'Example Issuer',
      issueDate: '2025-01-10T06:00:00.000Z',
      expDate: '2027-01-10T06:00:00.000Z',
      certState: true,
      code: 'EX-300',
      verifyUrl: 'https://example.com/verify/1',
      displayOrder: 2,
      featured: true,
      credentialImage: 'https://images.example.com/badge.png',
      // The upload record, cut down to its address.
      image: [{ url: 'https://media.example.com/badge-copy.png' }],
    });
  });

  it('never writes evidence, prerequisites, tags or a field the list does not read', () => {
    const text = JSON.stringify(certificationsSeed(snapshot));
    for (const word of ['evidence', 'prerequisites', 'score report', 'notes', 'private/path', 'tags', 'cloud']) {
      expect(text, word).not.toContain(word);
    }
    expect(text).not.toContain('Hidden Certification');
  });

  it('reads the older spellings of a field', () => {
    const [row] = certificationsSeed(snapshot).items;
    expect(row).toEqual({
      id: 'a-older',
      display: true,
      name: 'Example Associate',
      issuer: 'Example Issuer',
    });
  });

  it('leaves out a picture on the storage host that was shut down', () => {
    const dead = {
      id: 'e',
      name: 'Example',
      display: true,
      image: [{ downloadURL: 'https://firebasestorage.googleapis.com/v0/b/example/o/badge.png' }],
      imageUrl: 'https://storage.googleapis.com/example/badge.png',
      credentialImage: 'https://images.example.com/live.png',
    };
    const [row] = certificationsSeed({ items: [dead] }).items;
    expect(row).toEqual({
      id: 'e',
      display: true,
      name: 'Example',
      credentialImage: 'https://images.example.com/live.png',
    });
  });

  it('stamps the entry with the day alone, so a republish of the same list changes nothing', () => {
    expect(certificationsSeed(snapshot).publishedAt).toBe('2026-12-26');
    const later = { ...snapshot, publishedAt: '2026-12-26T23:59:59.000Z', items: [OLDER, SHOWN] };
    expect(certificationsSeed(later)).toEqual(certificationsSeed(snapshot));
    expect(certificationsSeed({ items: [] })).toEqual({ items: [] });
  });

  it('answers null for a snapshot it cannot use', () => {
    for (const value of [null, undefined, 'text', [], {}, { items: 'none' }]) {
      expect(certificationsSeed(value)).toBeNull();
    }
  });

  it('is put on the manifest under the key the page reads, and adds no route', () => {
    const entry = certificationsSeed(snapshot);
    const manifest = withCertifications(buildManifest([]), entry);
    expect(manifest.data[CERTIFICATIONS_KEY]).toEqual(entry);
    expect(manifest.routes).toEqual([]);
    // The same words the page's own module names (frontend/src/lib/certificationsPage.js,
    // whose test holds it to them too).
    expect(CERTIFICATIONS_KEY).toBe('certifications:snapshot');
    expect(withCertifications(buildManifest([]), null).data).not.toHaveProperty(CERTIFICATIONS_KEY);
  });

  it('keeps the entry a manifest already had when the list could not be read', () => {
    const entry = certificationsSeed(snapshot);
    const before = JSON.stringify(withCertifications(buildManifest([]), entry));
    expect(previousCertificationsEntry(before)).toEqual(entry);
    expect(previousCertificationsEntry(null)).toBeNull();
    expect(previousCertificationsEntry('<html>')).toBeNull();
    expect(previousCertificationsEntry(JSON.stringify(buildManifest([])))).toBeNull();
    const odd = JSON.stringify({ data: { [CERTIFICATIONS_KEY]: { items: 'none' } } });
    expect(previousCertificationsEntry(odd)).toBeNull();
  });

  it('reads the list from the app, and answers null without throwing when it cannot', async () => {
    const lines = [];
    const log = (line) => lines.push(line);
    const ok = async (url) => ({ ok: true, json: async () => ({ snapshot: { items: [], url } }) });
    const read = await fetchCertificationsSnapshot('https://origin.example/', { fetchImpl: ok, log });
    expect(read.url).toBe('https://origin.example/api/public/snapshots/certifications');

    const refused = async () => ({ ok: false, status: 404 });
    const broken = async () => {
      throw new Error('offline');
    };
    const empty = async () => ({ ok: true, json: async () => ({ snapshot: { items: 'none' } }) });
    for (const fetchImpl of [refused, broken, empty]) {
      expect(await fetchCertificationsSnapshot('https://origin.example', { fetchImpl, log })).toBeNull();
    }
    expect(lines).toHaveLength(3);
    // The reason is said in plain words; the error's own text is not printed.
    expect(lines.join(' ')).not.toContain('offline');
    expect(lines.every((line) => line.includes('already in the manifest are kept'))).toBe(true);
  });
});
