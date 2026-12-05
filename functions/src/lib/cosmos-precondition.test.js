/**
 * The one test for "the database refused a guarded write" (#2051), held to
 * the errors the code really meets: the one the database client makes itself,
 * and the one the tests' shared store makes in its place.
 *
 * `@azure/cosmos` is replaced here, as in cosmos-client.ifmatch.test.js, so
 * the real client can be asked for its own refusal without a database.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { memoryStore } from '../../test/memory-store.js';

const item = vi.hoisted(() => ({
  read: vi.fn(async () => ({ resource: { id: 'record-1', _etag: '"stored"' } })),
  replace: vi.fn(async () => ({ resource: { id: 'record-1' } })),
}));

vi.mock('@azure/cosmos', () => ({
  CosmosClient: class {
    database() {
      return { container: () => ({ item: () => item }) };
    }
  },
}));
vi.mock('@azure/identity', () => ({ DefaultAzureCredential: class {} }));

const { patchDoc } = await import('./cosmos-client.js');
const shared = await import('./cosmos-precondition.js');
const { isAlreadyExists, isLostWriteRace, isPreconditionFailed } = shared;

/** An error carrying the given fields, as a library would throw it. */
const errorWith = (fields) => Object.assign(new Error('the write was refused'), fields);

describe('isPreconditionFailed', () => {
  it('is true for 412 in `code`, where the database library and our own client put it', () => {
    expect(isPreconditionFailed(errorWith({ code: 412 }))).toBe(true);
  });

  it('isAlreadyExists and isLostWriteRace are all the file exports, so no other file can compare with a number by name', () => {
    expect(Object.keys(shared).sort()).toEqual(['isAlreadyExists', 'isDatabasePreconditionFailed', 'isLostWriteRace', 'isPreconditionFailed']);
  });

  it('is true for 412 in `statusCode`, the name the other Azure libraries use', () => {
    expect(isPreconditionFailed(errorWith({ statusCode: 412 }))).toBe(true);
    // Some libraries carry both: a word in `code` and the number in `statusCode`.
    expect(isPreconditionFailed(errorWith({ code: 'ConditionNotMet', statusCode: 412 }))).toBe(true);
  });

  it('is false for the answers that mean something else', () => {
    // 404: the record is gone. 409: a record with that id already exists.
    for (const code of [404, 409, 500, 0]) {
      expect(isPreconditionFailed(errorWith({ code }))).toBe(false);
      expect(isPreconditionFailed(errorWith({ statusCode: code }))).toBe(false);
    }
  });

  it('reads the number only: not text that looks like it, not the message, not `status`', () => {
    expect(isPreconditionFailed(errorWith({ code: '412' }))).toBe(false);
    expect(isPreconditionFailed(new Error('412 Precondition Failed'))).toBe(false);
    expect(isPreconditionFailed(errorWith({ status: 412 }))).toBe(false);
  });

  it('is false, and does not throw, for something that is not an error at all', () => {
    for (const value of [null, undefined, '', 0, 412, 'precondition failed', {}]) {
      expect(isPreconditionFailed(value)).toBe(false);
    }
  });
});

describe('isDatabasePreconditionFailed', () => {
  it("is true for the database's 412 in `code` only, not file storage's 412 in `statusCode`", () => {
    expect(shared.isDatabasePreconditionFailed(errorWith({ code: 412 }))).toBe(true);
    expect(shared.isDatabasePreconditionFailed(errorWith({ code: 'LeaseIdMissing', statusCode: 412 }))).toBe(false);
    expect(shared.isDatabasePreconditionFailed(errorWith({ statusCode: 412 }))).toBe(false);
    expect(shared.isDatabasePreconditionFailed(errorWith({ code: 409 }))).toBe(false);
    expect(shared.isDatabasePreconditionFailed(undefined)).toBe(false);
  });
});

describe('isAlreadyExists', () => {
  it('is true for 409 in `code` or `statusCode`, and for nothing else', () => {
    expect(isAlreadyExists(errorWith({ code: 409 }))).toBe(true);
    expect(isAlreadyExists(errorWith({ statusCode: 409 }))).toBe(true);
    // 412 is not "already there": a create-only caller stays as narrow as it was.
    for (const code of [412, 404, 500, 0, '409']) expect(isAlreadyExists(errorWith({ code })), String(code)).toBe(false);
    for (const value of [null, undefined, 409, {}]) expect(isAlreadyExists(value)).toBe(false);
  });

  it("recognises the tests' shared store refusing a create whose id is already taken", async () => {
    const store = memoryStore({ 'content/record-1': { id: 'record-1', title: 'first' } });
    const taken = await store.createDoc('content', { id: 'record-1', title: 'second' }).catch((error) => error);
    expect(isAlreadyExists(taken)).toBe(true);
  });
});

describe('isLostWriteRace', () => {
  it('is true for 412 (changed since the read) and 409 (created since a read that found none), in either field', () => {
    for (const status of [412, 409]) {
      expect(isLostWriteRace(errorWith({ code: status })), `code ${status}`).toBe(true);
      expect(isLostWriteRace(errorWith({ statusCode: status })), `statusCode ${status}`).toBe(true);
    }
  });

  it('is false for the answers that mean something else', () => {
    // 404: the record is gone, which a caller that cares names beside its call.
    for (const code of [404, 424, 500, 0]) {
      expect(isLostWriteRace(errorWith({ code }))).toBe(false);
      expect(isLostWriteRace(errorWith({ statusCode: code }))).toBe(false);
    }
  });

  it('reads the number only, like isPreconditionFailed', () => {
    expect(isLostWriteRace(errorWith({ code: '409' }))).toBe(false);
    expect(isLostWriteRace(new Error('409 Conflict'))).toBe(false);
    expect(isLostWriteRace(errorWith({ status: 409 }))).toBe(false);
    for (const value of [null, undefined, '', 409, {}]) expect(isLostWriteRace(value)).toBe(false);
  });

  it("recognises the tests' shared store refusing a create whose id is already taken", async () => {
    const store = memoryStore({ 'content/record-1': { id: 'record-1', title: 'first' } });
    const taken = await store.createDoc('content', { id: 'record-1', title: 'second' }).catch((error) => error);
    expect(taken).toBeInstanceOf(Error);
    expect(isLostWriteRace(taken)).toBe(true);
    expect(isPreconditionFailed(taken)).toBe(false);
  });
});

describe('the refusals the code really meets', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.COSMOS_ENDPOINT = 'https://example.documents.azure.com';
  });

  it("recognises the database client's own refusal of a record that changed", async () => {
    // More than ten fields sends patchDoc down its read-then-replace path,
    // where the client compares the ETag itself and makes the 412.
    const updates = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`field${i}`, i]));
    const refused = await patchDoc('content', 'record-1', updates, { ifMatch: '"read-earlier"' }).catch(
      (error) => error
    );
    expect(refused).toBeInstanceOf(Error);
    expect(isPreconditionFailed(refused)).toBe(true);
    expect(item.replace).not.toHaveBeenCalled();
  });

  it("does not mistake the client's 'the record is gone' for a refused write", async () => {
    item.read.mockResolvedValueOnce({ resource: undefined });
    const gone = await patchDoc('content', 'record-1', { removed: undefined }, { ifMatch: '"stored"' }).catch(
      (error) => error
    );
    expect(gone).toMatchObject({ code: 404 });
    expect(isPreconditionFailed(gone)).toBe(false);
  });

  it("recognises the refusal of the tests' shared store, which stands in for the database", async () => {
    const store = memoryStore({ 'content/record-1': { id: 'record-1', title: 'first' } });
    const refused = await store
      .replaceDocIfMatch('content', { id: 'record-1', title: 'second', _etag: '"not-the-stored-stamp"' })
      .catch((error) => error);
    expect(refused).toBeInstanceOf(Error);
    expect(isPreconditionFailed(refused)).toBe(true);
  });
});
