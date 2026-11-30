/**
 * What Live Pages lists (PR #841): live records that hold something an
 * address could come from, one row per URL, minus the ones archived since
 * load, matching the search, newest first.
 *
 * Since #1976 a row's address is a whole web address or nothing. A live page
 * whose record holds something else where its address should be is still
 * open to visitors, so it stays listed, as one row of its own with no link.
 */
import { describe, it, expect } from 'vitest';
import { getLiveUrl } from '@/lib/livePages';
import {
  editorTargetId,
  getTypeLabel,
  liveRecordKey,
  liveRowKey,
  liveUrlKey,
  selectLiveItems,
} from './liveItems';

const live = (id, url, extra = {}) => ({ id, Live: true, publishedUrl: url, ...extra });

describe('selectLiveItems', () => {
  const contentItems = [
    live('c1', 'https://hybridcloudworks.com/azure/blog/one', {
      title: 'One',
      publishedAt: '2026-01-01T00:00:00Z',
    }),
    live('c2', 'https://hybridcloudworks.com/aws/blog/two', {
      title: 'Two',
      publishedAt: '2026-03-01T00:00:00Z',
    }),
    { id: 'draft', title: 'Draft', publishedUrl: 'https://hybridcloudworks.com/x' },
    live('nourl', ''),
  ];
  const blogItems = [
    live('b1', 'https://hybridcloudworks.com/azure/blog/one', { title: 'One (legacy)' }),
    live('b2', 'https://hybridcloudworks.com/gcp/blog/three', { title: 'Three' }),
  ];

  it('keeps only live records that hold an address, newest first, tagged with their source', () => {
    // `draft` is not live; `nourl` is live and holds nothing an address could come from.
    const out = selectLiveItems({
      contentItems,
      blogItems,
      includeLegacyPages: false,
      locallyDeletedKeys: {},
      query: '',
    });
    expect(out.map((i) => i.id)).toEqual(['c2', 'c1']);
    expect(out.every((i) => i.__source === 'content')).toBe(true);
  });

  it('merges legacy blogs when asked and dedupes by URL, content first', () => {
    const out = selectLiveItems({
      contentItems,
      blogItems,
      includeLegacyPages: true,
      locallyDeletedKeys: {},
      query: '',
    });
    expect(out.map((i) => i.id)).toEqual(['c2', 'c1', 'b2']);
    expect(out.find((i) => i.id === 'b2').__source).toBe('blogs');
  });

  it('drops a URL deleted since load, and filters by title, provider, type or URL', () => {
    const deleted = selectLiveItems({
      contentItems,
      blogItems: [],
      includeLegacyPages: false,
      locallyDeletedKeys: { 'https://hybridcloudworks.com/aws/blog/two': true },
      query: '',
    });
    expect(deleted.map((i) => i.id)).toEqual(['c1']);

    const searched = selectLiveItems({
      contentItems,
      blogItems,
      includeLegacyPages: true,
      locallyDeletedKeys: {},
      query: '  GCP/BLOG ',
    });
    expect(searched.map((i) => i.id)).toEqual(['b2']);
  });
});

describe('a live page whose record holds no web address (#1976)', () => {
  /** Live, with words where the address should be: listed before #1976, and still. */
  const oddOne = (id, extra = {}) => ({
    id,
    Live: true,
    title: `Example Piece ${id}`,
    publicUrl: 'see the notes',
    ...extra,
  });
  const select = (contentItems, more = {}) =>
    selectLiveItems({
      contentItems,
      blogItems: [],
      includeLegacyPages: false,
      locallyDeletedKeys: {},
      query: '',
      ...more,
    });

  it('stays on the list, with no address', () => {
    const out = select([oddOne('odd-1')]);
    expect(out.map((i) => i.id)).toEqual(['odd-1']);
    expect(getLiveUrl(out[0])).toBe('');
  });

  it('is its own row: two of them do not collapse into one', () => {
    const out = select([oddOne('odd-1'), oddOne('odd-2'), oddOne('odd-3', { publicUrl: 42 })]);
    expect(out.map((i) => i.id).sort()).toEqual(['odd-1', 'odd-2', 'odd-3']);
    // The same id in the legacy blogs is another record, so another row.
    const both = selectLiveItems({
      contentItems: [oddOne('same-id')],
      blogItems: [oddOne('same-id')],
      includeLegacyPages: true,
      locallyDeletedKeys: {},
      query: '',
    });
    expect(both.map((i) => i.__source).sort()).toEqual(['blogs', 'content']);
  });

  it('leaves the list when it is archived here, and takes no other row with it', () => {
    const out = select([oddOne('odd-1'), oddOne('odd-2')], {
      locallyDeletedKeys: { 'content:odd-1': true },
    });
    expect(out.map((i) => i.id)).toEqual(['odd-2']);
    // And comes back when the archive is undone.
    const back = select([oddOne('odd-1'), oddOne('odd-2')], {
      locallyDeletedKeys: { 'content:odd-1': false },
    });
    expect(back.map((i) => i.id).sort()).toEqual(['odd-1', 'odd-2']);
  });

  it('is found by its title, as any row is', () => {
    const out = select([oddOne('odd-1'), oddOne('odd-2')], { query: 'piece odd-2' });
    expect(out.map((i) => i.id)).toEqual(['odd-2']);
  });

  it('is every shape the earlier rule listed: a field, a curated path or a slug that cannot be an address', () => {
    const shapes = [
      { id: 'a', Live: true, slugPageUrl: 'words that are not an address' },
      { id: 'b', Live: true, blogUrl: 42 },
      { id: 'c', Live: true, curatedSubpagePath: '/azure/blog/two words' },
      { id: 'd', Live: true, cloudProvider: 'Azure', slug: 'two words' },
    ];
    const out = select(shapes);
    expect(out.map((i) => i.id).sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(out.map(getLiveUrl)).toEqual(['', '', '', '']);
  });

  it('is not a live record that holds nothing an address could come from: that one was never listed', () => {
    const nothing = [
      { id: 'n1', Live: true, title: 'Example Piece' },
      { id: 'n2', Live: true, publishedUrl: '', curatedSubpagePath: '' },
      { id: 'n3', Live: true, cloudProvider: 'Azure' },
      { id: 'n4', Live: true, slug: 'example-slug' },
    ];
    expect(select(nothing)).toEqual([]);
  });

  it('is never a record that is not live', () => {
    expect(select([{ ...oddOne('odd-1'), Live: false }])).toEqual([]);
  });
});

describe('record helpers', () => {
  it('normalises the live URL as a dedupe key', () => {
    expect(liveUrlKey(live('x', '  https://Example.com/A '))).toBe('https://example.com/a');
    expect(liveUrlKey({ id: 'none' })).toBe('');
  });

  it('tells rows apart by the live URL, or by source and id for a row with no web address', () => {
    expect(liveRowKey({ ...live('x', 'https://Example.com/A'), __source: 'content' })).toBe(
      'https://example.com/a'
    );
    expect(liveRowKey({ id: 'Piece-1', __source: 'content', publicUrl: 'see the notes' })).toBe(
      'content:Piece-1'
    );
    expect(liveRowKey({ id: 'Piece-1', __source: 'blogs' })).toBe('blogs:Piece-1');
  });

  it('labels the canonical type, Blog by default', () => {
    expect(getTypeLabel({ contentType: 'framework' })).toBe('Framework');
    expect(getTypeLabel({ publishTarget: 'coder_corner' })).toBe('Coder Corner');
    expect(getTypeLabel({ publishTarget: 'rss' })).toBe('News');
    expect(getTypeLabel({})).toBe('Blog');
  });

  it('opens the editor on the source record when the live one points at it', () => {
    expect(editorTargetId({ id: 'live', sourceContentId: 'src' })).toBe('src');
    expect(editorTargetId({ id: 'live', publishedContentId: 'pub' })).toBe('pub');
    expect(editorTargetId({ id: 'live' })).toBe('live');
  });
});

describe('liveRecordKey', () => {
  it('tells two records with the same id apart by the store each came from', () => {
    const fromContent = { id: 'shared-1', __source: 'content' };
    const fromBlogs = { id: 'shared-1', __source: 'blogs' };
    expect(liveRecordKey(fromContent)).toBe('content:shared-1');
    expect(liveRecordKey(fromBlogs)).toBe('blogs:shared-1');
    // A row with no web address is told apart the same way.
    expect(liveRowKey(fromContent)).toBe(liveRecordKey(fromContent));
  });
});
