/** What the Drafts page may ask of the AI writer, and who may ask it. Made-up drafts only. */
import { describe, expect, it } from 'vitest';
import { planWriterAction } from './drafts-writer.js';
import { buildSendToReviewPatch, toDraftView } from './drafts.js';
import { withoutHiddenOrigins } from '../page-links/answer-clean-up.js';

const now = () => new Date('2026-12-25T12:00:00Z');
const OWNER = { oid: 'owner-1', tid: 'tenant-1' };
const env = { BRAIN_ENABLED: 'true', BRAIN_AI_ENABLED: 'true', BRAIN_OWNER_OID: 'owner-1', BRAIN_OWNER_TENANT_ID: 'tenant-1' };
const draft = (draftWriter, extra = {}) => ({
  id: 'd1', contentStatus: 'drafting', Live: false, title: 'Mine', Title: 'Mine', Summary: 'S', Tags: ['a'], Content: 'Old text', content: 'Old text', postContent: 'Old text',
  ...(draftWriter && { draftWriter }), ...extra,
});
const plan = (body, { current = draft(), user = OWNER, ...rest } = {}) => planWriterAction({ current, body, user, editor: 'me', env, now, ...rest });
const ask = (request, options) => plan({ action: 'request', request }, options);
const WRITE = { mode: 'write', url: 'https://example.com/a' };

describe('a request', () => {
  it('is stored on the draft, and touches nothing else', () => {
    const { patch, details } = ask({ ...WRITE, answers: { happened: ' It broke. ', opinion: '' }, noteIds: ['n1'], replaceTitle: true });
    expect(Object.keys(patch)).toEqual(['draftWriter']);
    expect(patch.draftWriter).toMatchObject({ status: 'requested', answers: { happened: 'It broke.' }, noteIds: ['n1'], request: { replaceTitle: true } });
    // What the audit row gets: counts.
    expect(details).toEqual({ mode: 'write', answers: 1, notes: 1 });
  });

  it('keeps the answers when only references are asked for', () => {
    const { patch } = ask({ mode: 'references' }, { current: draft({ answers: { happened: 'x' }, noteIds: ['n1'] }) });
    expect(patch.draftWriter).toMatchObject({ answers: { happened: 'x' }, noteIds: ['n1'], request: { mode: 'references', links: [] } });
  });

  it.each([
    [{ mode: 'publish' }],
    [{ mode: 'write' }],
    [{ mode: 'write', url: 'javascript:alert(1)' }],
    [{ mode: 'write', url: 'https://user:pass@example.com' }],
    [{ ...WRITE, answers: { happened: 'x'.repeat(2001) } }],
    [{ ...WRITE, answers: ['x'] }],
    [{ ...WRITE, noteIds: ['../x'] }],
    [{ ...WRITE, noteIds: ['a', 'b', 'c', 'd', 'e', 'f'] }],
    [{ mode: 'references', links: ['ftp://example.com'] }],
    [null],
  ])('refuses %j with a sentence for the owner', (request) => {
    expect(() => ask(request)).toThrow(/\w/);
  });

  it('lets only the owner use Second Brain notes, and only while they are on for AI', () => {
    const request = { ...WRITE, noteIds: ['n1'] };
    expect(ask(request, { user: { oid: 'someone', tid: 'tenant-1' } }).refusal).toMatchObject({ status: 403, code: 'NOTES_FORBIDDEN' });
    expect(ask(request, { env: { ...env, BRAIN_AI_ENABLED: 'false' } }).refusal).toMatchObject({ code: 'NOTES_OFF' });
    expect(ask(WRITE, { user: { oid: 'someone', tid: 'tenant-1' } }).refusal).toBeUndefined();
  });

  it('is refused while the writer works, on an article past Drafts, and for an unknown action', () => {
    const busy = draft({ status: 'running', startedAt: now().toISOString() });
    expect(ask(WRITE, { current: busy }).refusal.code).toBe('WRITER_BUSY');
    const dead = draft({ status: 'running', startedAt: '2026-12-25T10:00:00Z' });
    expect(ask(WRITE, { current: dead }).refusal).toBeUndefined();
    expect(ask(WRITE, { current: draft(null, { Live: true }) }).refusal).toBeTruthy();
    expect(plan({ action: 'constructor' }).refusal.code).toBe('BAD_ACTION');
  });
});

describe('a suggestion', () => {
  const suggestion = { title: 'Better', subtitle: '', tags: [], body: 'New text', issues: [] };

  it('replaces the draft only when accepted, and the old text can be put back', () => {
    const accepted = plan({ action: 'accept' }, { current: draft({ suggestion }) }).patch;
    expect(accepted).toMatchObject({ title: 'Better', Summary: 'S', Tags: ['a'], postContent: 'New text' });
    expect(accepted.draftWriter).toMatchObject({ suggestion: null, previous: { title: 'Mine', body: 'Old text' } });

    const back = plan({ action: 'restore' }, { current: { ...draft(), ...accepted } }).patch;
    expect(back).toMatchObject({ title: 'Mine', postContent: 'Old text' });
    expect(back.draftWriter.previous.body).toBe('New text');
  });

  it('is dropped by dismiss with the draft untouched, and cannot be used when there is none', () => {
    expect(plan({ action: 'dismiss' }, { current: draft({ suggestion }) }).patch).toEqual({ draftWriter: { suggestion: null } });
    expect(plan({ action: 'accept' }).refusal.code).toBe('NO_SUGGESTION');
    expect(plan({ action: 'restore' }).refusal.code).toBe('NO_PREVIOUS');
  });
});

describe('who sees the record', () => {
  const record = { status: 'complete', answers: { happened: 'private words' }, noteIds: ['n1'], previous: { title: 'T', body: 'old body', savedAt: 'x' } };

  it('the Drafts page does, without the replaced text; an agent key never does', () => {
    const view = toDraftView(draft(record));
    expect(view.draftWriter).toMatchObject({ answers: { happened: 'private words' }, previous: { title: 'T' } });
    expect(JSON.stringify(view)).not.toContain('old body');
    expect(JSON.stringify(withoutHiddenOrigins({ drafts: [view, draft(record)] }, ['recording-hub']))).not.toMatch(/private words|n1/);
  });

  it('is removed when the draft goes to review', () => {
    const patch = buildSendToReviewPatch(draft(record), { editor: 'me', now });
    expect(Object.hasOwn(patch, 'draftWriter')).toBe(true);
    expect(patch.draftWriter).toBeUndefined();
    expect(Object.hasOwn(buildSendToReviewPatch(draft(), { editor: 'me', now }), 'draftWriter')).toBe(false);
  });

  it('reads a run that never ended as failed', () => {
    const view = toDraftView(draft({ status: 'running', startedAt: '2020-01-01T00:00:00Z' }));
    expect(view.draftWriter).toMatchObject({ status: 'failed', error: expect.stringContaining('not changed') });
    expect(toDraftView(draft()).draftWriter).toBeNull();
  });
});
