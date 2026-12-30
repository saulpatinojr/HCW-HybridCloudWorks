/**
 * The linked Certifications record is read live, never copied (#2436, T2d).
 * Placeholder data only.
 */
import { describe, expect, it, vi } from 'vitest';
import { CERTIFICATIONS, readLiveCertification, readRenewalDates } from './live-certification.js';

const storeWith = (doc) => ({
  readDoc: vi.fn(async (container, id) => (container === CERTIFICATIONS && doc && doc.id === id ? structuredClone(doc) : null)),
  queryDocs: vi.fn(async () => (doc ? [{ id: doc.id, renewalDate: doc.renewalDate }] : [])),
  upsertDoc: vi.fn(),
  replaceDocIfMatch: vi.fn(),
  patchDoc: vi.fn(),
});

const CERT = {
  id: 'cert-example',
  name: 'Example Cloud Associate',
  issuer: ['Example Vendor'],
  issueDate: '2027-01-15T00:00:00.000Z',
  expDate: '2029-01-15',
  renewalDate: '2028-12-15',
  display: false,
  privateNotes: 'NOT-IN-THE-BLOCK',
};

describe('the live Certifications block', () => {
  it('reads the named fields each time, issuer from an older list, dates as days', async () => {
    const store = storeWith(CERT);
    const block = await readLiveCertification(store, 'cert-example');
    expect(block).toEqual({
      id: 'cert-example',
      name: 'Example Cloud Associate',
      issuer: 'Example Vendor',
      issueDate: '2027-01-15',
      expDate: '2029-01-15',
      renewalDate: '2028-12-15',
      display: false,
    });
    await readLiveCertification(store, 'cert-example');
    expect(store.readDoc).toHaveBeenCalledTimes(2);
  });

  it('writes nothing', async () => {
    const store = storeWith(CERT);
    await readLiveCertification(store, 'cert-example');
    await readRenewalDates(store, ['cert-example']);
    expect(store.upsertDoc).not.toHaveBeenCalled();
    expect(store.replaceDocIfMatch).not.toHaveBeenCalled();
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it('answers null when there is no link or the record is gone', async () => {
    const store = storeWith(null);
    expect(await readLiveCertification(store, null)).toBeNull();
    expect(store.readDoc).not.toHaveBeenCalled();
    expect(await readLiveCertification(store, 'cert-gone')).toBeNull();
  });

  it('reads renewal days for many links in one query, and none for no links', async () => {
    const store = storeWith(CERT);
    expect(await readRenewalDates(store, [])).toEqual(new Map());
    expect(store.queryDocs).not.toHaveBeenCalled();
    const map = await readRenewalDates(store, ['cert-example', 'cert-example', null]);
    expect(map.get('cert-example')).toBe('2028-12-15');
    expect(store.queryDocs).toHaveBeenCalledTimes(1);
    expect(store.queryDocs.mock.calls[0][2]).toEqual([{ name: '@ids', value: ['cert-example'] }]);
  });
});
