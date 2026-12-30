/**
 * What a published piece covers, as a visitor may be told it
 * (relations-public.js). What must hold: only a record that is itself
 * public is answered; a record that is not is left out without a word; a
 * talk's slides link is never used; and a source that cannot be read leaves
 * its records out and the page whole.
 */
import { describe, it, expect } from 'vitest';
import { RELATION_SOURCE_IDS } from './relation-rules.js';
import { PUBLIC_SOURCES, publicOfSource, publicRelationsOf } from './relations-public.js';
import {
  CLOSED_LAB_REF,
  DESIGN_FACTS,
  DESIGN_REF,
  OPEN_LAB_FACTS,
  OPEN_LAB_REF,
  SNAPSHOTS,
  storeOf,
} from './relations.test-helper.js';

const piece = (relations) => ({ id: 'piece-1', relations });

describe('publicRelationsOf', () => {
  it('answers the public records with their public name and link', async () => {
    const out = await publicRelationsOf(
      storeOf(),
      piece([
        { source: 'content', id: 'piece-live' },
        DESIGN_REF,
        OPEN_LAB_REF,
        { source: 'certifications', id: 'cert-shown' },
        { source: 'speaking', id: 'talk-shown' },
      ])
    );
    expect(out).toEqual([
      {
        source: 'content',
        id: 'piece-live',
        title: 'Example live piece',
        url: 'https://hybridcloudworks.com/azure/blog/example-live-piece',
      },
      { ...DESIGN_REF, ...DESIGN_FACTS },
      { ...OPEN_LAB_REF, ...OPEN_LAB_FACTS },
      {
        source: 'certifications',
        id: 'cert-shown',
        title: 'Example Certification',
        url: 'https://example.com/verify/shown',
      },
      // The event page. The slides link is never used here.
      { source: 'speaking', id: 'talk-shown', title: 'Example Talk', url: 'https://example.com/event' },
    ]);
  });

  it('leaves out every record that is not public, and says nothing of it', async () => {
    const out = await publicRelationsOf(
      storeOf(),
      piece([
        { source: 'content', id: 'piece-draft' },
        CLOSED_LAB_REF,
        { source: 'certifications', id: 'cert-hidden' },
        { source: 'speaking', id: 'talk-hidden' },
        { source: 'designs', id: 'example:no-such-design' },
        { source: 'certifications', id: 'cert-gone' },
      ])
    );
    expect(out).toEqual([]);
  });

  it('never answers what the stored list carried beside the reference', async () => {
    const stored = [{ source: 'certifications', id: 'cert-hidden', title: 'A copied name', url: 'https://example.com/x' }];
    expect(await publicRelationsOf(storeOf(), piece(stored))).toEqual([]);
  });

  it('leaves out a source that cannot be read, and keeps the rest', async () => {
    const store = storeOf({ failing: ['_snapshots'] });
    const out = await publicRelationsOf(
      store,
      piece([
        { source: 'certifications', id: 'cert-shown' },
        OPEN_LAB_REF,
      ])
    );
    expect(out.map((ref) => ref.source)).toEqual(['labs']);
  });

  it('reads nothing for a piece with no relations', async () => {
    const store = storeOf();
    for (const doc of [null, {}, piece(null), piece([]), piece('labs'), piece([{ source: 'recordings', id: 'rec-1' }])]) {
      expect(await publicRelationsOf(store, doc)).toEqual([]);
    }
    expect(store.queryDocs).not.toHaveBeenCalled();
  });

  it('reads a certification from the published list, with one point read and no query', async () => {
    const store = storeOf();
    await publicRelationsOf(store, piece([{ source: 'certifications', id: 'cert-shown' }]));
    expect(store.readDoc.mock.calls).toEqual([['_snapshots', 'certifications', 'certifications']]);
    expect(store.queryDocs).not.toHaveBeenCalled();
  });

  it('reads a live piece by id, and never the whole list of live pieces', async () => {
    const store = storeOf();
    await publicRelationsOf(store, piece([{ source: 'content', id: 'piece-live' }]));
    expect(store.readDoc.mock.calls).toEqual([['content', 'piece-live', 'piece-live']]);
    expect(store.queryDocs).not.toHaveBeenCalled();
  });
});

describe('a certification or a talk is public only once it is published', () => {
  const CERT = { source: 'certifications', id: 'cert-new' };
  const TALK = { source: 'speaking', id: 'talk-new' };
  // Ticked for display in the admin, and not yet in the published lists.
  const rows = {
    certifications: [{ id: 'cert-new', name: 'Example New Certification', display: true, verifyUrl: 'https://example.com/verify/new' }],
    speakerevents: [{ id: 'talk-new', name: 'Example New Talk', display: true, status: 'delivered', eventUrl: 'https://example.com/new' }],
  };

  it('does not name a record whose live copy is ticked for display but which the published list does not hold', async () => {
    const out = await publicRelationsOf(storeOf({ rows }), piece([CERT, TALK]));
    expect(out).toEqual([]);
  });

  it('names it once the published list holds it, by the name published there', async () => {
    const snapshots = {
      certifications: { id: 'certifications', items: [{ id: 'cert-new', name: 'Example Published Name', verifyUrl: 'https://example.com/verify/new', display: true }] },
      speakerevents: { id: 'speakerevents', items: [{ id: 'talk-new', name: 'Example Published Talk', eventUrl: 'https://example.com/new', display: true }] },
    };
    // The live records have been renamed since; the rename is not public yet.
    const out = await publicRelationsOf(storeOf({ rows, snapshots }), piece([CERT, TALK]));
    expect(out.map((ref) => ref.title)).toEqual(['Example Published Name', 'Example Published Talk']);
  });

  it('answers nothing when nothing has been published yet', async () => {
    const out = await publicRelationsOf(storeOf({ rows, snapshots: {} }), piece([CERT, TALK]));
    expect(out).toEqual([]);
  });

  it('never names a hidden talk’s marker, or an item that does not say it is displayed', async () => {
    const snapshots = {
      ...SNAPSHOTS,
      certifications: { id: 'certifications', items: [{ id: 'cert-odd', name: 'Example Odd Row' }] },
    };
    const out = await publicRelationsOf(
      storeOf({ snapshots }),
      piece([{ source: 'speaking', id: 'talk-hidden' }, { source: 'certifications', id: 'cert-odd' }])
    );
    expect(out).toEqual([]);
  });
});

describe('nothing is public unless this file says how', () => {
  it('has an entry for every relation source, and for nothing else', () => {
    expect(Object.keys(PUBLIC_SOURCES).sort()).toEqual([...RELATION_SOURCE_IDS].sort());
    for (const id of RELATION_SOURCE_IDS) expect(typeof PUBLIC_SOURCES[id], id).toBe('function');
  });

  it('answers nothing for a source with no entry, and reads nothing for it', async () => {
    const store = storeOf();
    for (const source of ['workshops', 'recordings', 'constructor', '__proto__', '']) {
      expect((await publicOfSource(store, source, ['example-1'])).size, source).toBe(0);
    }
    // A relation source that someone forgot to give an entry answers nothing either.
    const withoutLabs = { ...PUBLIC_SOURCES };
    delete withoutLabs.labs;
    expect((await publicOfSource(store, 'labs', [OPEN_LAB_REF.id], withoutLabs)).size).toBe(0);
    expect(store.queryDocs).not.toHaveBeenCalled();
    expect(store.readDoc).not.toHaveBeenCalled();
  });
});
