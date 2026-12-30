/**
 * What a published piece covers, as a visitor may be told it
 * (relations-public.js). What must hold: only a record that is itself
 * public is answered; a record that is not is left out without a word; a
 * talk's slides link is never used; and a source that cannot be read leaves
 * its records out and the page whole.
 */
import { describe, it, expect } from 'vitest';
import { publicRelationsOf } from './relations-public.js';
import {
  CLOSED_LAB_REF,
  DESIGN_FACTS,
  DESIGN_REF,
  OPEN_LAB_FACTS,
  OPEN_LAB_REF,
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
    const store = storeOf({ failing: ['certifications'] });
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

  it('asks the database only for the ids named, by id', async () => {
    const store = storeOf();
    await publicRelationsOf(store, piece([{ source: 'certifications', id: 'cert-shown' }]));
    const [container, query, parameters] = store.queryDocs.mock.calls[0];
    expect(container).toBe('certifications');
    expect(query).toContain('ARRAY_CONTAINS(@ids, c.id)');
    expect(parameters).toEqual([{ name: '@ids', value: ['cert-shown'] }]);
  });
});
