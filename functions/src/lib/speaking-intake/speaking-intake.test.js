/**
 * Speaking email intake (#2163): the sender list's routes and role guard, and
 * what an inbound email does for a sender on and off the list.
 *
 * Placeholder data only: speaker@example.com, organizer@example.net and
 * "Example Conference". The store is in memory, with Cosmos's conditional
 * writes (409 on a create that exists, 412 on a stale ETag).
 */
import { describe, expect, it, vi } from 'vitest';

import { createSenderHandlers, AUDIT_ACTIONS } from './sender-handlers.js';
import { createIntakeHandler, INTAKE_AUDIT_ACTIONS, INTAKE_SECRET_HEADER } from './intake-handler.js';
import { SENDERS_DOC_ID, isAllowedSender } from './senders.js';
import { decideIntake, readsAsAcceptance } from './intake.js';
import { RECEIPT, receiptMessage } from './receipt.js';
import { DEFAULT_NEWSLETTER_FROM } from '../newsletter/sender.js';

const NOW = new Date('2026-12-09T09:00:00.000Z');
const SECRET = 'test-intake-secret-not-real';
const USER = { oid: 'oid-owner', name: 'The Owner', email: 'owner@example.com' };

function memoryStore() {
  const containers = new Map();
  const audits = [];
  let version = 0;
  const clone = (v) => (v === undefined || v === null ? v ?? null : JSON.parse(JSON.stringify(v)));
  const box = (name) => {
    if (!containers.has(name)) containers.set(name, new Map());
    return containers.get(name);
  };
  const err = (code) => Object.assign(new Error(`HTTP ${code}`), { code, statusCode: code });
  const stamp = (doc) => ({ ...clone(doc), _etag: `"${(version += 1)}"`, _ts: version });
  return {
    containers,
    audits,
    docs: (name) => [...box(name).values()],
    readDoc: vi.fn(async (c, id) => clone(box(c).get(id))),
    createDoc: vi.fn(async (c, doc) => {
      if (box(c).has(doc.id)) throw err(409);
      box(c).set(doc.id, stamp(doc));
    }),
    replaceDocIfMatch: vi.fn(async (c, doc) => {
      const stored = box(c).get(doc.id);
      if (!stored) throw err(404);
      if (stored._etag !== doc._etag) throw err(412);
      box(c).set(doc.id, stamp(doc));
    }),
    patchDoc: vi.fn(async (c, id, updates, options = {}) => {
      const stored = box(c).get(id);
      if (!stored) throw err(404);
      if (options.ifMatch && stored._etag !== options.ifMatch) throw err(412);
      box(c).set(id, stamp({ ...stored, ...updates }));
    }),
    queryDocs: vi.fn(async (c) => [...box(c).values()].map(clone)),
    upsertDoc: vi.fn(async (c, doc) => {
      if (c === 'admin_audit_logs') audits.push(doc);
      else box(c).set(doc.id, stamp(doc));
    }),
  };
}

const allow = () => ({ requireRole: vi.fn(async () => ({ user: USER, role: 'editor' })) });
const deny = (status) => ({
  requireRole: vi.fn(async () => ({ error: { status, headers: {}, body: '{"ok":false}' } })),
});
const makeContext = () => ({ log: vi.fn(), warn: vi.fn(), error: vi.fn(), invocationId: 'inv-1' });
const request = ({ body, params = {}, headers = {} } = {}) => ({
  params,
  headers: { get: (name) => headers[name.toLowerCase()] ?? null },
  json: async () => {
    if (body === undefined) throw new SyntaxError('no body');
    return body;
  },
});
const read = (response) => ({ status: response.status, body: JSON.parse(response.body) });

function senderSetup({ guard = allow(), store = memoryStore() } = {}) {
  let n = 0;
  return {
    store,
    guard,
    handlers: createSenderHandlers({ guard, store, now: () => NOW, uuid: () => `id-${(n += 1)}` }),
    context: makeContext(),
  };
}

describe('the sender list routes', () => {
  it('ships empty', async () => {
    const { handlers, context } = senderSetup();
    const { status, body } = read(await handlers.list(request(), context));
    expect(status).toBe(200);
    expect(body.senders).toEqual([]);
  });

  it('adds, changes and removes a sender in one admin_config document, with an audit row each', async () => {
    const { handlers, store, context } = senderSetup();
    const added = read(
      await handlers.create(request({ body: { kind: 'email', value: 'Speaker <Speaker@Example.com>', note: 'CFP mail' } }), context)
    );
    expect(added.status).toBe(201);
    expect(added.body.sender).toMatchObject({ kind: 'email', value: 'speaker@example.com', note: 'CFP mail', enabled: true });
    const id = added.body.sender.id;

    const domain = read(await handlers.create(request({ body: { kind: 'domain', value: '@example.net' } }), context));
    expect(domain.body.sender.value).toBe('example.net');

    const again = read(await handlers.create(request({ body: { kind: 'email', value: 'speaker@example.com' } }), context));
    expect(again.status).toBe(200);
    expect(again.body.added).toBe(false);

    const off = read(await handlers.update(request({ params: { senderId: id }, body: { enabled: false } }), context));
    expect(off.body.sender.enabled).toBe(false);

    const removed = read(await handlers.remove(request({ params: { senderId: id } }), context));
    expect(removed.status).toBe(200);

    const list = read(await handlers.list(request(), context));
    expect(list.body.senders.map((s) => s.value)).toEqual(['example.net']);
    expect(store.containers.get('admin_config').has(SENDERS_DOC_ID)).toBe(true);
    expect(store.audits.map((a) => a.action)).toEqual([
      AUDIT_ACTIONS.created,
      AUDIT_ACTIONS.created,
      AUDIT_ACTIONS.updated,
      AUDIT_ACTIONS.deleted,
    ]);
    // An address is a person's: it never reaches an audit row.
    expect(JSON.stringify(store.audits)).not.toContain('speaker@example.com');
  });

  it('refuses what is not an address or a domain, and an id that names nothing', async () => {
    const { handlers, context } = senderSetup();
    expect(read(await handlers.create(request({ body: { kind: 'email', value: 'not-an-address' } }), context)).status).toBe(400);
    expect(read(await handlers.create(request({ body: { kind: 'domain', value: 'nodot' } }), context)).status).toBe(400);
    expect(read(await handlers.create(request({ body: { kind: 'other', value: 'x' } }), context)).status).toBe(400);
    expect(read(await handlers.create(request({ body: { kind: 'email', value: 'a@example.com', extra: 1 } }), context)).status).toBe(400);
    expect(read(await handlers.update(request({ params: { senderId: 'missing' }, body: { note: 'x' } }), context)).status).toBe(404);
    expect(read(await handlers.remove(request({ params: { senderId: 'missing' } }), context)).status).toBe(404);
  });

  it('asks for the editor role on every route, and changes nothing when refused', async () => {
    const guard = deny(403);
    const { handlers, store, context } = senderSetup({ guard });
    const calls = [
      handlers.list(request(), context),
      handlers.create(request({ body: { kind: 'email', value: 'speaker@example.com' } }), context),
      handlers.update(request({ params: { senderId: 'id-1' }, body: { note: 'x' } }), context),
      handlers.remove(request({ params: { senderId: 'id-1' } }), context),
      handlers.settings(request({ body: { sendReceipts: true } }), context),
    ];
    for (const response of await Promise.all(calls)) expect(response.status).toBe(403);
    expect(guard.requireRole.mock.calls.every(([, role]) => role === 'editor')).toBe(true);
    expect(store.createDoc).not.toHaveBeenCalled();
    expect(store.replaceDocIfMatch).not.toHaveBeenCalled();
  });
});

describe('the receipts setting', () => {
  it('is off until turned on, keeps the list, and survives a later list change', async () => {
    const { handlers, store, context } = senderSetup();
    expect(read(await handlers.list(request(), context)).body.sendReceipts).toBe(false);
    await handlers.create(request({ body: { kind: 'domain', value: 'example.net' } }), context);

    const on = read(await handlers.settings(request({ body: { sendReceipts: true } }), context));
    expect(on).toMatchObject({ status: 200, body: { sendReceipts: true } });
    await handlers.create(request({ body: { kind: 'email', value: 'speaker@example.com' } }), context);

    const list = read(await handlers.list(request(), context)).body;
    expect(list.sendReceipts).toBe(true);
    expect(list.senders.map((row) => row.value)).toEqual(['example.net', 'speaker@example.com']);
    expect(store.audits.map((a) => a.action)).toContain(AUDIT_ACTIONS.settings);
  });

  it('refuses anything but true or false, and other keys', async () => {
    const { handlers, context } = senderSetup();
    expect(read(await handlers.settings(request({ body: { sendReceipts: 'yes' } }), context)).status).toBe(400);
    expect(read(await handlers.settings(request({ body: { sendReceipts: true, from: 'x' } }), context)).status).toBe(400);
  });
});

describe('isAllowedSender', () => {
  const list = [
    { id: 'a', kind: 'email', value: 'speaker@example.com' },
    { id: 'b', kind: 'domain', value: 'example.net' },
    { id: 'c', kind: 'email', value: 'off@example.org', enabled: false },
  ];
  it('matches an address, an exact domain, and nothing switched off', () => {
    expect(isAllowedSender(list, 'Speaker <SPEAKER@example.com>')).toBe(true);
    expect(isAllowedSender(list, 'organizer@example.net')).toBe(true);
    expect(isAllowedSender(list, 'organizer@mail.example.net')).toBe(false);
    expect(isAllowedSender(list, 'off@example.org')).toBe(false);
    expect(isAllowedSender([], 'speaker@example.com')).toBe(false);
  });
});

async function intakeSetup({
  senders = [],
  events = [],
  env = { SPEAKING_INTAKE_SECRET: SECRET },
  sendReceipts = false,
  sendEmail = vi.fn(async () => ({ ok: true, status: 200, data: { id: 'email-1' } })),
} = {}) {
  const store = memoryStore();
  if (senders.length || sendReceipts) {
    await store.createDoc('admin_config', { id: SENDERS_DOC_ID, senders, sendReceipts });
  }
  for (const event of events) await store.createDoc('speakerevents', event);
  const createResend = vi.fn(() => ({ sendEmail }));
  const handler = createIntakeHandler({ store, env, now: () => NOW, uuid: () => 'audit-id', createResend });
  const post = async (body, headers = { [INTAKE_SECRET_HEADER]: SECRET }) => read(await handler(request({ body, headers }), makeContext()));
  return { store, post, sendEmail, createResend };
}

const LISTED = [{ id: 's1', kind: 'domain', value: 'example.net' }];
const EXAMPLE_EVENT = { id: 'event-example', eventName: 'Example Conference', status: 'proposed' };

describe('the intake endpoint', () => {
  it('needs the shared secret, and does nothing without one stored', async () => {
    const { post, store } = await intakeSetup({ senders: LISTED });
    expect((await post({ from: 'organizer@example.net' }, {})).status).toBe(401);
    expect((await post({ from: 'organizer@example.net' }, { [INTAKE_SECRET_HEADER]: 'wrong' })).status).toBe(401);
    const unset = await intakeSetup({ senders: LISTED, env: {} });
    expect((await unset.post({ from: 'organizer@example.net' })).status).toBe(503);
    expect(store.docs('speakerevents')).toEqual([]);
  });

  it('a sender not on the list creates nothing but one audit row, and answers without an error', async () => {
    const { post, store } = await intakeSetup({ senders: LISTED });
    const { status, body } = await post({ from: 'speaker@example.com', subject: 'Example Conference call for speakers', text: 'Hello' });
    expect(status).toBe(200);
    expect(body.outcome).toBe('rejected');
    expect(store.docs('speakerevents')).toEqual([]);
    expect(store.audits).toHaveLength(1);
    expect(store.audits[0].action).toBe(INTAKE_AUDIT_ACTIONS.rejected);
    expect(JSON.stringify(store.audits)).not.toContain('speaker@example.com');
  });

  it('an empty list turns every sender away', async () => {
    const { post, store } = await intakeSetup();
    expect((await post({ from: 'organizer@example.net', subject: 'Example Conference' })).body.outcome).toBe('rejected');
    expect(store.docs('speakerevents')).toEqual([]);
  });

  it('a sender the mail service could not verify is turned away even when listed', async () => {
    const { post, store } = await intakeSetup({ senders: LISTED });
    const { body } = await post({ from: 'organizer@example.net', subject: 'Example Conference', senderVerified: false });
    expect(body.outcome).toBe('rejected');
    expect(store.docs('speakerevents')).toEqual([]);
  });

  it('a listed sender creates a hidden opportunity with status idea, once per email', async () => {
    const { post, store } = await intakeSetup({ senders: LISTED });
    const email = {
      from: 'Organizer <organizer@example.net>',
      subject: 'Fwd: Call for speakers: Example Conference',
      text: 'Submit a session by the end of the month.',
      messageId: '<msg-1@example.net>',
      icsUrl: 'https://example.net/event.ics',
    };
    const first = await post(email);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ outcome: 'created', needsReview: false });
    const [doc] = store.docs('speakerevents');
    expect(doc).toMatchObject({
      eventName: 'Call for speakers: Example Conference',
      status: 'idea',
      display: false,
      meta: { source: 'email-intake', senderDomain: 'example.net', needsReview: false, icsUrl: 'https://example.net/event.ics' },
    });
    expect(JSON.stringify(doc)).not.toContain('organizer@example.net');

    const second = await post(email);
    expect(second.body.outcome).toBe('duplicate');
    expect(store.docs('speakerevents')).toHaveLength(1);
  });

  it('acceptance wording naming one stored talk marks it accepted', async () => {
    const { post, store } = await intakeSetup({ senders: LISTED, events: [EXAMPLE_EVENT] });
    const { status, body } = await post({
      from: 'organizer@example.net',
      subject: 'Re: Example Conference - your session',
      text: 'Congratulations! Your session has been accepted.',
    });
    expect(status).toBe(200);
    expect(body).toMatchObject({ outcome: 'accepted', docId: 'event-example' });
    const docs = store.docs('speakerevents');
    expect(docs).toHaveLength(1);
    expect(docs[0].status).toBe('accepted');
    expect(store.audits.map((a) => a.action)).toEqual([INTAKE_AUDIT_ACTIONS.accepted]);

    const again = await post({ from: 'organizer@example.net', subject: 'Example Conference', text: 'You have been selected.' });
    expect(again.body.outcome).toBe('unchanged');
  });

  it('an ambiguous match creates the opportunity flagged needsReview instead of guessing', async () => {
    const { post, store } = await intakeSetup({
      senders: LISTED,
      events: [EXAMPLE_EVENT, { id: 'event-example-2027', eventName: 'Example Conference 2027', status: 'idea' }],
    });
    const { status, body } = await post({
      from: 'organizer@example.net',
      subject: 'Example Conference 2027 speaker news',
      text: 'We are pleased to inform you that your talk was accepted.',
    });
    expect(status).toBe(201);
    expect(body).toMatchObject({ outcome: 'created', needsReview: true });
    const created = store.docs('speakerevents').find((doc) => doc.meta?.source === 'email-intake');
    expect(created.status).toBe('idea');
    expect(created.meta.needsReview).toBe(true);
    expect(created.meta.candidateIds.sort()).toEqual(['event-example', 'event-example-2027']);
    // Neither stored talk was changed.
    expect(store.docs('speakerevents').filter((d) => d.status === 'accepted')).toEqual([]);
  });

  it('a repeat of an acceptance that matched nothing never accepts the talk it made', async () => {
    const { post, store } = await intakeSetup({ senders: LISTED });
    const email = {
      from: 'organizer@example.net',
      subject: 'Example Conference',
      text: 'Congratulations, your session was accepted.',
      messageId: '<msg-accept@example.net>',
    };
    expect((await post(email)).body).toMatchObject({ outcome: 'created', needsReview: true });
    expect((await post(email)).body.outcome).toBe('duplicate');
    // The same words again under a new Message-ID still leave it for review.
    expect((await post({ ...email, messageId: '<msg-accept-2@example.net>' })).body.outcome).toBe('created');
    expect(store.docs('speakerevents').filter((d) => d.status === 'accepted')).toEqual([]);
  });

  it('a talk the owner closed after the list was read is not reopened as accepted', async () => {
    const { post, store } = await intakeSetup({ senders: LISTED, events: [EXAMPLE_EVENT] });
    const original = store.readDoc.getMockImplementation();
    // The list says proposed; the fresh read before the write says declined.
    store.readDoc.mockImplementation(async (c, id, pk) => {
      const doc = await original(c, id, pk);
      return c === 'speakerevents' && id === 'event-example' ? { ...doc, status: 'declined' } : doc;
    });
    const { status, body } = await post({ from: 'organizer@example.net', subject: 'Example Conference', text: 'Your talk is accepted.' });
    expect(status).toBe(201);
    expect(body).toMatchObject({ outcome: 'created', needsReview: true });
    expect(store.docs('speakerevents').find((d) => d.id === 'event-example').status).toBe('proposed');
  });

  it('refuses a body without a sender', async () => {
    const { post } = await intakeSetup({ senders: LISTED });
    expect((await post({ subject: 'Example Conference' })).status).toBe(400);
    expect((await post({ from: 'organizer@example.net', icsUrl: 'http://example.net/a.ics' })).status).toBe(400);
  });
});

describe('the receipt sent through the existing Resend client', () => {
  const env = { SPEAKING_INTAKE_SECRET: SECRET, RESEND_API_KEY: 're_test_not_real' };
  const email = { from: 'Organizer <organizer@example.net>', subject: 'Call for speakers: Example Conference', text: 'Hello' };

  it('sends nothing while receipts are off', async () => {
    const { post, sendEmail } = await intakeSetup({ senders: LISTED, env });
    const { body } = await post(email);
    expect(body).toMatchObject({ outcome: 'created', receipt: RECEIPT.off });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('sends one receipt to a listed sender when on, from the newsletter address', async () => {
    const { post, sendEmail, createResend } = await intakeSetup({ senders: LISTED, env, sendReceipts: true });
    const { body } = await post(email);
    expect(body.receipt).toBe(RECEIPT.sent);
    expect(createResend).toHaveBeenCalledWith('re_test_not_real');
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0]).toMatchObject({
      from: DEFAULT_NEWSLETTER_FROM,
      to: ['organizer@example.net'],
      subject: 'Received: Call for speakers: Example Conference',
    });

    // The same email again changes nothing, so it sends nothing.
    expect((await post(email)).body.outcome).toBe('duplicate');
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('sends a receipt for an acceptance, and none when nothing changed', async () => {
    const { post, sendEmail } = await intakeSetup({ senders: LISTED, env, sendReceipts: true, events: [EXAMPLE_EVENT] });
    const accept = { from: 'organizer@example.net', subject: 'Example Conference', text: 'Your session has been accepted.' };
    expect((await post(accept)).body).toMatchObject({ outcome: 'accepted', receipt: RECEIPT.sent });
    expect(sendEmail.mock.calls[0][0].text).toContain('acceptance has been recorded');
    expect((await post(accept)).body.outcome).toBe('unchanged');
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('never emails a sender who was turned away', async () => {
    const { post, sendEmail } = await intakeSetup({ senders: LISTED, env, sendReceipts: true });
    expect((await post({ ...email, from: 'speaker@example.com' })).body.outcome).toBe('rejected');
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('keeps the record when the send fails or no Resend key is stored', async () => {
    const failing = vi.fn(async () => ({ ok: false, status: 403, data: { message: 'x' } }));
    const broken = await intakeSetup({ senders: LISTED, env, sendReceipts: true, sendEmail: failing });
    const answer = await broken.post(email);
    expect(answer).toMatchObject({ status: 201, body: { outcome: 'created', receipt: RECEIPT.failed } });
    expect(broken.store.docs('speakerevents')).toHaveLength(1);

    const throwing = await intakeSetup({ senders: LISTED, env, sendReceipts: true, sendEmail: vi.fn(async () => { throw new Error('boom'); }) });
    expect((await throwing.post(email)).body.receipt).toBe(RECEIPT.failed);

    const keyless = await intakeSetup({ senders: LISTED, sendReceipts: true });
    expect((await keyless.post(email)).body.receipt).toBe(RECEIPT.notConfigured);
    expect(keyless.sendEmail).not.toHaveBeenCalled();
  });

  it('writes the receipt on one line, whatever the subject holds', () => {
    expect(receiptMessage('created', 'Re: Example\r\nBcc: x@example.com').subject).toBe('Received: Example Bcc: x@example.com');
    expect(receiptMessage('created', '').subject).toBe('Received: your speaking email');
  });
});

describe('decideIntake', () => {
  it('never reads a refusal as an acceptance', () => {
    expect(readsAsAcceptance('Example Conference', 'Unfortunately your talk was not accepted.')).toBe(false);
    expect(readsAsAcceptance('Example Conference', 'Congratulations, you have been selected!')).toBe(true);
    expect(
      readsAsAcceptance('Example Conference', 'Sadly your talk was not chosen. Congratulations to all selected speakers.')
    ).toBe(false);
  });

  it('flags an acceptance that names no stored talk, and one that names a talk without accepting', () => {
    expect(decideIntake({ subject: 'Example Conference', text: 'Your talk is accepted' }, [])).toMatchObject({
      action: 'create',
      needsReview: true,
    });
    expect(decideIntake({ subject: 'Example Conference', text: 'Travel details' }, [EXAMPLE_EVENT])).toMatchObject({
      action: 'create',
      needsReview: true,
      candidateIds: ['event-example'],
    });
  });
});
