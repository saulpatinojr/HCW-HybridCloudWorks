/**
 * Where a live piece is (its address) is worked out twice (#1976): on the
 * server (pieceAddress, functions/src/lib/cms/piece-address.js, the source
 * of the rule) for the record picker's rows and the evidence import, and in
 * the browser (getLiveUrl, lib/livePages.js, this build's copy) for Live
 * Pages, the Link Hub's push list and the other screens that list live
 * pages. The two must give the same answer for every shape a stored piece
 * can have. When they did not, a piece had a link on Live Pages and none in
 * a picker, and the Link Hub knew one piece by two addresses.
 *
 * Four things are held here:
 *
 *   1. the lists the two halves are built from are the same;
 *   2. the two halves answer alike over every combination of the fields;
 *   3. the browser's answer did not change for a piece whose fields hold
 *      whole web addresses (the rule it had before #1976 is kept below, as
 *      it was, to compare against), and Live Pages lists exactly the pieces
 *      it listed before;
 *   4. the Link Hub's two ways of making a post now name a piece by one
 *      address, and what happens while the server is still the older one.
 *
 * The server file is in functions/src/lib/cms/, a folder the frontend row
 * of .github/workflows/ci.yml already lists whole, so a change to it runs
 * this test.
 */
import { describe, it, expect } from 'vitest';
import {
  ADDRESS_FIELDS,
  PROVIDER_TOKENS,
  SECTION_BY_KIND,
  SITE_ORIGIN as SERVER_SITE_ORIGIN,
  canonicalProvider,
  pieceAddress,
  publicSection,
  wholeAddress as serverWholeAddress,
} from '../../../functions/src/lib/cms/piece-address.js';
// The server's reader for live pieces: what a picker's row is made by.
import { IMPORT_READERS } from '../../../functions/src/lib/ambassador/import-readers.js';
import {
  CONTENT_TYPES,
  getContentPublicPath,
  getPublicSectionForTarget,
  getPublishTargetForItem,
} from '@/lib/contentModel';
import { buildPostPayload, contentItemPostPayload } from '@/lib/linkie';
import {
  LIVE_URL_FIELDS,
  SITE_ORIGIN,
  getLiveUrl,
  hasAnyAddressValue,
  wholeAddress,
} from '@/lib/livePages';
import { PROVIDER_ALIASES, canonicalizeProvider, isCanonicalProvider } from '@/lib/providers';
import { recordLink } from '@/lib/recordSources';
import { isPosted, pickBlocker, pushBlocker } from '@/components/admin/linkie/linkieView';

// ── The table: every combination of what the fields may hold ────────────────

/** A different whole address for each of the four address fields. */
const WHOLE = Object.freeze({
  slugPageUrl: 'https://example.com/from-slug-page-url',
  publishedUrl: 'https://example.com/from-published-url',
  blogUrl: 'https://example.com/from-blog-url',
  publicUrl: 'https://example.com/from-public-url',
});

/** One address every field may share, as a publish writes them. */
const SHARED = 'https://hybridcloudworks.com/azure/blog/example-piece';

/**
 * What one address field may hold. The first four are what well-kept data
 * has: nothing, an empty value, its own address, or the address the other
 * fields have too. The rest are the odd values the rule must not hand on.
 */
const fieldChoices = (field) => [
  { kind: 'absent' },
  { kind: 'well', value: '' },
  { kind: 'well', value: WHOLE[field] },
  { kind: 'well', value: SHARED },
  { kind: 'odd', value: '/azure/blog/a-path-not-an-address' },
  { kind: 'odd', value: 'words that are not an address' },
  { kind: 'odd', value: `  ${WHOLE[field]}  ` },
  { kind: 'odd', value: 42 },
];

/** A curated path that holds a whole address, which the rule must not join to the site (#1991). */
const WHOLE_CURATED = 'https://hybridcloudworks.com/azure/blog/example-curated-whole';

const CURATED_CHOICES = [
  { kind: 'absent' },
  { kind: 'well', value: '/azure/blog/example-curated' },
  { kind: 'well', value: 'azure/blog/example-curated-no-slash' },
  { kind: 'odd', value: '/azure/blog/two words' },
  { kind: 'odd', value: WHOLE_CURATED },
];

/** What the provider, kind and slug of a piece may be; `well` when they are absent or give a usable path. */
const NAMED_CHOICES = [
  { kind: 'absent', fields: {} },
  { kind: 'well', fields: { cloudProvider: 'Azure', slug: 'example-slug', type: 'blog' } },
  {
    kind: 'well',
    fields: {
      'Cloud Provider': 'Amazon Web Services',
      Slug: 'example-slug',
      publishTarget: 'framework',
    },
  },
  { kind: 'odd', fields: { provider: 'Example Cloud', slug: 'two words', contentType: 'news' } },
];

/** Every way to choose one entry from each list, as lists of the chosen entries. */
function combinations(lists) {
  return lists.reduce(
    (found, list) => found.flatMap((chosen) => list.map((entry) => [...chosen, entry])),
    [[]]
  );
}

/** One row of the table: the piece, and whether every part of it is well-kept data. */
function tableRow(chosen) {
  const [named, curated, ...fields] = chosen;
  const piece = { id: 'piece-1', ...named.fields };
  if (curated.kind !== 'absent') piece.curatedSubpagePath = curated.value;
  LIVE_URL_FIELDS.forEach((field, index) => {
    if (fields[index].kind !== 'absent') piece[field] = fields[index].value;
  });
  return { piece, wellKept: chosen.every((entry) => entry.kind !== 'odd') };
}

const TABLE = combinations([
  NAMED_CHOICES,
  CURATED_CHOICES,
  ...LIVE_URL_FIELDS.map(fieldChoices),
]).map(tableRow);

const show = (piece) => JSON.stringify(piece);

/**
 * Every kind of piece either half knows, each once: the browser's own list
 * (CONTENT_TYPES) and the kinds the server gives a section of their own,
 * then three neither lists. Both lists are read, so a kind added to one half
 * only is tried against the other and the two then disagree here.
 */
const KINDS = [
  ...new Set([...CONTENT_TYPES, ...Object.keys(SECTION_BY_KIND), 'rss', 'example-kind', '']),
];

// ── 1. The lists ────────────────────────────────────────────────────────────

describe('the lists the two halves are built from', () => {
  it('name the same address fields, in the same order, on the same site', () => {
    expect([...LIVE_URL_FIELDS]).toEqual([...ADDRESS_FIELDS]);
    expect(SITE_ORIGIN).toBe(SERVER_SITE_ORIGIN);
  });

  it('know the same providers by the same words, in the same order', () => {
    const browser = PROVIDER_ALIASES.map(({ provider, squashed }) => [provider, [...squashed]]);
    expect(PROVIDER_TOKENS.map(([provider, words]) => [provider, [...words]])).toEqual(browser);
  });

  it('put each kind of piece under the same section of the site', () => {
    for (const known of [...CONTENT_TYPES, ...Object.keys(SECTION_BY_KIND)]) {
      expect(KINDS, known).toContain(known);
    }
    for (const kind of KINDS) {
      expect(publicSection({ publishTarget: kind }), kind).toBe(getPublicSectionForTarget(kind));
    }
  });
});

// ── 2. The two halves answer alike ──────────────────────────────────────────

describe('the server and the browser give a live piece the same address', () => {
  it('over every combination of what the fields may hold', () => {
    // Eight choices for each of the four address fields, five for the
    // curated path and four for the provider and slug: 8 x 8 x 8 x 8 x 5 x 4.
    expect(TABLE.length).toBe(8 ** 4 * 5 * 4);
    expect(TABLE.length).toBe(81920);
    const differing = TABLE.filter(({ piece }) => getLiveUrl(piece) !== pieceAddress(piece));
    expect(differing.slice(0, 5).map(({ piece }) => show(piece))).toEqual([]);
  });

  it('for a piece that is not there at all', () => {
    for (const nothing of [null, undefined, 0, '']) {
      expect(getLiveUrl(nothing)).toBe('');
      expect(pieceAddress(nothing)).toBe('');
    }
  });

  it('read a provider name the same way', () => {
    const names = [
      ...PROVIDER_ALIASES.flatMap(({ provider, squashed }) => [provider, ...squashed]),
      'Microsoft Azure',
      'Amazon Web Services',
      'AWS Lambda',
      'Google Cloud',
      'Red Hat',
      'Docker on Azure',
      'Example Cloud',
      '  ',
      '',
      null,
      undefined,
      42,
    ];
    for (const name of names) {
      expect(canonicalProvider(name), String(name)).toBe(canonicalizeProvider(name));
    }
  });

  it('build the same path from a provider, a kind and a slug, however each is spelled', () => {
    const kindChoices = [undefined, ' Framework ', 7, ...KINDS];
    const pieces = combinations([
      [
        { 'Cloud Provider': 'Microsoft Azure' },
        { cloudProvider: 'aws' },
        { provider: 'Example Cloud' },
        {},
      ],
      [
        { slug: 'example-slug' },
        { Slug: 'Example-Slug' },
        { slug: '', Slug: 'second-spelling' },
        {},
      ],
      kindChoices.map((publishTarget) => ({ publishTarget })),
      kindChoices.map((contentType) => ({ contentType })),
      kindChoices.map((type) => ({ type })),
    ]).map((parts) => Object.assign({}, ...parts));
    // Only a provider the site has pages for gives a path (#1991).
    const onSite = (piece) =>
      isCanonicalProvider(
        canonicalizeProvider(piece['Cloud Provider'] || piece.cloudProvider || piece.provider || '')
      );
    const differing = pieces.filter((piece) => {
      const path = onSite(piece) ? getContentPublicPath(piece) : '';
      const expected = path ? `${SITE_ORIGIN}${path}` : '';
      const sectionsAgree =
        publicSection(piece) === getPublicSectionForTarget(getPublishTargetForItem(piece));
      return !sectionsAgree || pieceAddress(piece) !== expected || getLiveUrl(piece) !== expected;
    });
    expect(pieces.length).toBeGreaterThan(20000);
    expect(differing.slice(0, 5).map(show)).toEqual([]);
  });

  it('accept the same values as a whole web address', () => {
    const values = [
      'https://example.com/a',
      ' http://example.com/a ',
      'HTTPS://example.com/A',
      'https://',
      'https://example.com/a b',
      'http://[',
      '/azure/blog/example-piece',
      'example.com/a',
      'javascript:alert(1)',
      '',
      null,
      42,
    ];
    for (const value of values) {
      expect(wholeAddress(value), String(value)).toBe(serverWholeAddress(value));
    }
  });
});

// ── 3. What the browser answered before #1976, and what it answers now ──────

/**
 * What getLiveUrl answered before #1976 (lib/livePages.js at 899861e3, its
 * helper for the curated path written out in place): the first filled-in
 * field as it was stored, then the curated path, then the path from the
 * provider and the slug. Kept only to compare against.
 */
function liveUrlBefore1976(item) {
  if (!item) return '';
  const explicit = LIVE_URL_FIELDS.map((field) => item[field]).find(Boolean);
  if (explicit) return explicit;
  if (item.curatedSubpagePath) {
    const path = item.curatedSubpagePath;
    return `${SITE_ORIGIN}${String(path).startsWith('/') ? path : `/${path}`}`;
  }
  const derived = getContentPublicPath(item);
  return derived ? `${SITE_ORIGIN}${derived}` : '';
}

describe('the address Live Pages and the Link Hub show, before and after', () => {
  const isWhole = (value) => value !== '' && wholeAddress(value) === value;
  /** The site's address joined to a whole address: `https://site/https://...`. */
  const isDoubled = (value) => /^https?:\/\/[^/]+\/https?:/i.test(String(value));

  it('is the same for every piece whose fields are well kept', () => {
    const wellKept = TABLE.filter((row) => row.wellKept);
    expect(wellKept.length).toBeGreaterThan(2000);
    const changed = wellKept.filter(({ piece }) => getLiveUrl(piece) !== liveUrlBefore1976(piece));
    expect(changed.slice(0, 5).map(({ piece }) => show(piece))).toEqual([]);
  });

  it('is the same whenever the earlier answer was a whole web address or nothing, but a doubled one', () => {
    const changed = TABLE.filter(({ piece }) => {
      const before = liveUrlBefore1976(piece);
      return (
        (before === '' || isWhole(before)) && !isDoubled(before) && getLiveUrl(piece) !== before
      );
    });
    expect(changed.slice(0, 5).map(({ piece }) => show(piece))).toEqual([]);
  });

  it('never joins the site to a value that is already a whole address (#1991)', () => {
    // The earlier rule did, for a curated path holding a whole address.
    expect(TABLE.some(({ piece }) => isDoubled(liveUrlBefore1976(piece)))).toBe(true);
    const doubledNow = TABLE.filter(({ piece }) => isDoubled(getLiveUrl(piece)));
    expect(doubledNow.slice(0, 5).map(({ piece }) => show(piece))).toEqual([]);
    expect(getLiveUrl({ curatedSubpagePath: WHOLE_CURATED })).toBe(WHOLE_CURATED);
    expect(pieceAddress({ curatedSubpagePath: WHOLE_CURATED })).toBe(WHOLE_CURATED);
  });

  it('gives a piece filed under a provider the site has no pages for no address from its slug (#1991)', () => {
    const piece = { provider: 'Example Cloud', slug: 'example-slug' };
    expect(liveUrlBefore1976(piece)).toBe(`${SITE_ORIGIN}/examplecloud/blog/example-slug`);
    expect(getLiveUrl(piece)).toBe('');
    expect(pieceAddress(piece)).toBe('');
  });

  it('is now always a whole web address or nothing, which it was not before', () => {
    const notWholeNow = TABLE.filter(({ piece }) => {
      const now = getLiveUrl(piece);
      return now !== '' && !isWhole(now);
    });
    expect(notWholeNow.slice(0, 5).map(({ piece }) => show(piece))).toEqual([]);
    // The table does hold pieces the earlier rule answered with something else.
    expect(
      TABLE.some(
        ({ piece }) => !isWhole(liveUrlBefore1976(piece)) && liveUrlBefore1976(piece) !== ''
      )
    ).toBe(true);
  });

  it('leaves Live Pages listing exactly the pieces it listed: the ones the earlier rule gave any answer', () => {
    // Live Pages lists a live piece when hasAnyAddressValue says so (liveItems.js).
    const differing = TABLE.filter(
      ({ piece }) => hasAnyAddressValue(piece) !== Boolean(liveUrlBefore1976(piece))
    );
    expect(differing.slice(0, 5).map(({ piece }) => show(piece))).toEqual([]);
    // Some of those pieces have no address now; they are listed all the same.
    const listedWithoutAddress = TABLE.filter(
      ({ piece }) => hasAnyAddressValue(piece) && !getLiveUrl(piece)
    );
    expect(listedWithoutAddress.length).toBeGreaterThan(0);
    // And a piece with an address is always one that is listed.
    expect(TABLE.some(({ piece }) => getLiveUrl(piece) && !hasAnyAddressValue(piece))).toBe(false);
    for (const nothing of [null, undefined, {}]) expect(hasAnyAddressValue(nothing)).toBe(false);
  });
});

// ── 4. The Link Hub: one piece, one address ─────────────────────────────────

/** The fields the server's query for live pieces selects, read from the query itself. */
const SELECTED = [
  ...IMPORT_READERS.content.listQuery.split(' FROM c ')[0].matchAll(/c\.(\w+)|c\["([^"]+)"\]/g),
].map(([, plain, quoted]) => plain || quoted);

/** A stored piece as the server's query answers it: only the fields it selects. */
const asQueried = (piece) =>
  Object.fromEntries(Object.entries(piece).filter(([field]) => SELECTED.includes(field)));

/** The address the Add a Post form's Pick button takes from the server's row for a piece. */
const pickedAddress = (piece) =>
  recordLink({ url: IMPORT_READERS.content.toEvidence(asQueried(piece)).url });

/**
 * The server's link for a piece before #1976 (import-readers.js at
 * 899861e3), for the weeks the website is newer than the server: the site
 * is published on a merge, the server by hand afterwards.
 */
function serverLinkBefore1976(piece) {
  const first = ['publishedUrl', 'publicUrl', 'slugPageUrl']
    .map((field) => piece[field])
    .find((value) => typeof value === 'string' && value.trim());
  if (first && URL.canParse(first.trim()) && /^https?:$/.test(new URL(first.trim()).protocol)) {
    return first.trim();
  }
  if (!piece.curatedSubpagePath) return null;
  return `${SITE_ORIGIN}/${String(piece.curatedSubpagePath).replace(/^\//, '')}`;
}

/** The pieces #1976 is about: older ones whose fields do not all hold one address. */
const AT_RISK = Object.freeze({
  'only the blog address': { id: 'piece-1', title: 'Example Piece', blogUrl: WHOLE.blogUrl },
  'only a provider and a slug': {
    id: 'piece-2',
    title: 'Example Piece',
    cloudProvider: 'Azure',
    slug: 'example-slug',
    type: 'blog',
  },
  'two address fields that differ': {
    id: 'piece-3',
    title: 'Example Piece',
    slugPageUrl: WHOLE.slugPageUrl,
    publishedUrl: WHOLE.publishedUrl,
  },
});

describe('the Link Hub names a piece by one address, whichever way the post is made', () => {
  const read = { canWrite: true, loading: false, error: '', pushing: false };

  it('reads from the server every field the rule needs', () => {
    for (const field of [...ADDRESS_FIELDS, 'curatedSubpagePath', 'slug', 'Slug']) {
      expect(SELECTED, field).toContain(field);
    }
  });

  it('gives Pick and Push the same address for every piece', () => {
    const differing = TABLE.filter(({ piece }) => pickedAddress(piece) !== getLiveUrl(piece));
    expect(differing.slice(0, 5).map(({ piece }) => show(piece))).toEqual([]);
  });

  it.each(Object.entries(AT_RISK))(
    'a post made with Pick is "already posted" to Push, and the other way round: %s',
    (_name, piece) => {
      const address = getLiveUrl(piece);
      expect(address).not.toBe('');
      expect(pickedAddress(piece)).toBe(address);

      // Made with Pick: the form sends the picked address as the post's url.
      const picked = [buildPostPayload({ url: pickedAddress(piece), text: piece.title })];
      expect(isPosted(picked, address)).toBe(true);
      expect(pushBlocker({ ...read, url: address, alreadyLinked: isPosted(picked, address) })).toBe(
        'Already on this Linkie profile'
      );

      // Made with Push: the piece can then no longer be picked.
      const pushed = [contentItemPostPayload({ title: piece.title, url: address })];
      expect(pickBlocker({ ...read, url: pickedAddress(piece), posts: pushed })).toBe(
        'already posted'
      );
    }
  );

  describe('while the server is still the one from before #1976', () => {
    const rowBefore = (piece) => ({
      id: piece.id,
      title: piece.title,
      url: serverLinkBefore1976(piece),
    });

    it('a piece the older server gives no link is shown without one, as it is today', () => {
      for (const name of ['only the blog address', 'only a provider and a slug']) {
        expect(recordLink(rowBefore(AT_RISK[name])), name).toBe('');
      }
    });

    it('a piece whose fields differ is still known by two addresses until the server is updated', () => {
      const piece = AT_RISK['two address fields that differ'];
      const picked = recordLink(rowBefore(piece));
      expect(picked).toBe(WHOLE.publishedUrl);
      expect(getLiveUrl(piece)).toBe(WHOLE.slugPageUrl);
      expect(isPosted([buildPostPayload({ url: picked })], getLiveUrl(piece))).toBe(false);
    });

    it('a piece published the way a publish writes it has one address on either server', () => {
      const piece = {
        id: 'piece-4',
        title: 'Example Piece',
        curatedSubpagePath: '/azure/blog/example-piece',
        slugPageUrl: SHARED,
        publishedUrl: SHARED,
        publicUrl: SHARED,
      };
      expect(recordLink(rowBefore(piece))).toBe(SHARED);
      expect(pickedAddress(piece)).toBe(SHARED);
      expect(getLiveUrl(piece)).toBe(SHARED);
    });
  });
});
