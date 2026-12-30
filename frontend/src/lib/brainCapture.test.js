/** A Second Brain note started from the Cert tracker (#2436, T4c). Every value is made up. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { certCapture, handBack, readCapture } from './brainCapture';

const sendJSON = vi.fn();
vi.mock('@/lib/api', () => ({ sendJSON: (...args) => sendJSON(...args) }));

const RECORD = {
  id: 'cert_tracker_1',
  name: 'Example Cloud Associate',
  examCode: 'EX 100',
  study: { domains: ['Example networking', 'Example networking'] },
};
const SPARK = { id: 's_1', day: '2026-03-01', text: 'Private example line' };

beforeEach(() => sendJSON.mockReset());

describe('the link', () => {
  it('fills the title, the tags, the first line and the source', () => {
    const { state } = certCapture(RECORD, SPARK, 'https://hybridcloudworks.com');
    expect(readCapture(state)).toEqual({
      fields: {
        title: 'Study note: Example Cloud Associate',
        tags: ['cert/EX-100', 'Example networking'],
        body: 'Private example line\n\n',
        urls: ['https://hybridcloudworks.com/admin/cert-tracker?tracker=cert_tracker_1'],
      },
      returnTo: { recordId: 'cert_tracker_1', sparkId: 's_1' },
    });
  });

  it('keeps every private word out of the address', () => {
    expect(certCapture(RECORD, SPARK).to).toBe('/admin/second-brain?capture=new');
  });

  it('starts a note about the record as a whole with no first line and no spark', () => {
    const { fields, returnTo } = readCapture(certCapture({ ...RECORD, examCode: '' }).state);
    expect(fields).not.toHaveProperty('body');
    expect(fields.tags).toEqual(['Example networking']);
    expect(returnTo).toEqual({ recordId: 'cert_tracker_1', sparkId: null });
  });

  it('reads a link opened with nothing beside it, or with something else, as an empty note', () => {
    for (const state of [
      null,
      undefined,
      {},
      { capture: null },
      { capture: { tags: 'x', source: 'javascript:1' } },
    ]) {
      expect(readCapture(state)).toEqual({ fields: { tags: [], urls: [] }, returnTo: null });
    }
  });
});

describe('handing the id back', () => {
  const TO = { recordId: 'cert_tracker_1', sparkId: 's_1' };

  it('keeps the id on the spark, and nothing of the note', async () => {
    sendJSON.mockResolvedValue({ ok: true });
    expect(await handBack(TO, 'note-1')).toBe('');
    expect(sendJSON).toHaveBeenCalledWith('cms/cert-tracker/cert_tracker_1/sparks/s_1', 'PUT', {
      brainNoteRef: 'note-1',
    });
  });

  it('asks nothing of the server for a note with no spark', async () => {
    expect(await handBack({ ...TO, sparkId: null }, 'note-1')).toBe('');
    expect(sendJSON).not.toHaveBeenCalled();
  });

  it('says so plainly when the server is older, and otherwise gives its sentence', async () => {
    for (const status of [404, 405]) {
      sendJSON.mockRejectedValueOnce(Object.assign(new Error('x'), { status }));
      expect(await handBack(TO, 'note-1')).toMatch(/after the next server deploy/);
    }
    sendJSON.mockRejectedValueOnce(
      Object.assign(new Error('That spark is not on this record.'), {
        status: 404,
        code: 'NOT_FOUND',
      })
    );
    expect(await handBack(TO, 'note-1')).toBe('That spark is not on this record.');
  });
});
