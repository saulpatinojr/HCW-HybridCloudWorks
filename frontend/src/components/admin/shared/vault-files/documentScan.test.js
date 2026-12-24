/**
 * The request that reads one vault document for a form, and what each way
 * of failing is said as (documentScan.js).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = { postJSON: vi.fn() };
vi.mock('@/lib/api', () => ({ postJSON: (...args) => api.postJSON(...args) }));

import {
  MAX_SCAN_QUESTIONS,
  SCAN_NOT_AVAILABLE_YET,
  scanFailure,
  scanQuestions,
  scanRouteMissing,
  scanVaultDocument,
} from './documentScan';

const refusal = (status, code, message) => Object.assign(new Error(message), { status, code });

beforeEach(() => api.postJSON.mockReset().mockResolvedValue({ ok: true }));

describe('scanVaultDocument', () => {
  it('names a stored file by both ids and sends no questions for an evidence item', async () => {
    await scanVaultDocument(
      { documentId: 'doc 1', attachmentId: 'att-1' },
      { target: 'evidence', questions: [{ id: 'q' }] }
    );
    expect(api.postJSON).toHaveBeenCalledWith('cms/doc-vault/doc%201/scan', {
      attachmentId: 'att-1',
      target: 'evidence',
    });
  });

  it('names a text document by its id alone and sends the questions for an application', async () => {
    const questions = [{ id: 'why', label: 'Why?', help: '' }];
    await scanVaultDocument({ documentId: 'doc-2' }, { target: 'application', questions });
    expect(api.postJSON).toHaveBeenCalledWith('cms/doc-vault/doc-2/scan', {
      target: 'application',
      questions,
    });
  });
});

describe('scanQuestions', () => {
  it('keeps what the server takes: a valid id, a label, at most sixty', () => {
    const many = Array.from({ length: 70 }, (_, i) => ({ id: `q-${i}`, label: `Question ${i}` }));
    expect(scanQuestions(many)).toHaveLength(MAX_SCAN_QUESTIONS);
    expect(
      scanQuestions([
        { id: 'has space', label: 'Dropped' },
        { id: 'empty-label', label: '   ' },
        { id: 'kept', label: '  Two\n lines ', help: 'x'.repeat(700) },
      ])
    ).toEqual([{ id: 'kept', label: 'Two lines', help: 'x'.repeat(600) }]);
  });
});

describe('scanFailure', () => {
  it('reads a 404 or 405 with no code as a server without the route', () => {
    expect(scanRouteMissing(refusal(404))).toBe(true);
    expect(scanRouteMissing(refusal(405))).toBe(true);
    expect(scanFailure(refusal(404))).toEqual({ status: 'later', words: SCAN_NOT_AVAILABLE_YET });
  });

  it('reads a coded 404 as the route answering', () => {
    const failure = scanFailure(refusal(404, 'NOT_FOUND', 'This document is not in the vault.'));
    expect(failure).toEqual({ status: 'failed', words: 'This document is not in the vault.' });
  });

  it('uses the sentence the server sent with a code, and its own otherwise', () => {
    expect(scanFailure(refusal(422, 'UNREADABLE', 'This kind of file cannot be read.')).words).toBe(
      'This kind of file cannot be read.'
    );
    expect(scanFailure(new Error('socket hang up')).words).toMatch(/could not be read this time/);
    expect(scanFailure(refusal(403)).words).toMatch(/publisher role/);
  });
});
