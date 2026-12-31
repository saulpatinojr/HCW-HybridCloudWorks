/**
 * piece-address.js: the one rule that says where a live piece is (#1976).
 *
 * A live piece is a published page a visitor can open. Its address is the
 * link to it. Two sides ask for that address: the browser (the Live Pages
 * report, the Link Hub's push list and the other screens that list live
 * pages) and the server (the rows the record picker lists and the evidence
 * import, both through ambassador/import-readers.js). Until #1976 each side
 * had its own answer. They read the stored fields in a different order, and
 * the server stopped two steps earlier than the browser, so an older piece
 * could have an address on Live Pages and none in a picker, and the Link Hub
 * could know one piece by two addresses.
 *
 * THE RULE. The first of these that gives a whole web address is the answer:
 *
 *   1. the four fields that may already hold the address, in this order:
 *      `slugPageUrl`, `publishedUrl`, `blogUrl`, `publicUrl`
 *   2. the curated path (`curatedSubpagePath`, the path a publish stores),
 *      on the site; one that already holds a whole web address is taken as
 *      it is, never joined to the site's address (#1991)
 *   3. the path the piece's provider, kind and slug give
 *      (`/<provider>/<section>/<slug>`), on the site, only for a provider
 *      the site has pages for (PROVIDER_TOKENS, #1991)
 *
 * A whole web address starts with http:// or https://, has no space in it
 * and can be read as an address. The answer is one of those or '': nothing
 * else ever comes back, so a form or an outside service is never handed half
 * an address. Spaces around a stored value do not count. One of the four
 * fields that holds a path on the site instead (it starts with one `/`) is
 * read as that page on the site; any other value in them is passed over.
 *
 * WHY THIS ORDER. It is the order the browser has always used, so the
 * address the owner sees on Live Pages does not change, and neither does the
 * address the Link Hub compares against a post to say "already posted". A
 * publish writes the curated path and three of the four fields to one value
 * (publish-pipeline.js urlFields), so the order matters only for an older or
 * moved piece whose fields differ.
 *
 * THIS FILE IS THE SOURCE; THE BROWSER KEEPS A COPY. The browser cannot
 * load a server file, so `getLiveUrl` in frontend/src/lib/livePages.js is
 * the same rule written again. frontend/src/lib/pieceAddressMirror.test.js
 * runs both over every combination of the fields and fails when they
 * differ. Step 3 goes the other way round: the browser's provider names
 * (frontend/src/lib/providers.js) and sections
 * (frontend/src/lib/contentModel.js) are the ones the site's own routes are
 * built from, so PROVIDER_TOKENS and SECTION_BY_KIND below copy those, and
 * the same test holds them equal.
 *
 * It imports nothing, so anything on the server can use it, and the
 * browser's test can load it without loading the rest of the server.
 */

/** The site every path below belongs to. */
export const SITE_ORIGIN = 'https://hybridcloudworks.com';

/** The fields that may already hold the whole address, in the order they are trusted. */
export const ADDRESS_FIELDS = Object.freeze(['slugPageUrl', 'publishedUrl', 'blogUrl', 'publicUrl']);

/**
 * Every field of a stored piece the rule reads. A query whose rows are given
 * to `pieceAddress` selects all of them (import-readers.test.js holds the
 * live content query to this list), or the rule would answer differently for
 * a row than for the whole record.
 */
export const ADDRESS_READS = Object.freeze([
  ...ADDRESS_FIELDS,
  'curatedSubpagePath',
  // Step 3: the provider, in the three spellings a piece may store it under,
  'Cloud Provider',
  'cloudProvider',
  'provider',
  // the slug, in its two spellings,
  'slug',
  'Slug',
  // and what kind of piece it is, which names its section of the site.
  'publishTarget',
  'contentType',
  'type',
]);

/**
 * ADDRESS_READS as a Cosmos projection (`c["slugPageUrl"], ...`), for a query
 * whose rows are handed to `pieceAddress`. A query that uses it lists none of
 * these fields again: Cosmos refuses a projection that names one twice.
 */
export const ADDRESS_SELECT = ADDRESS_READS.map((field) => `c["${field}"]`).join(', ');

/** Whether text can be read as an address at all. */
function parses(text) {
  try {
    return Boolean(new URL(text));
  } catch {
    return false;
  }
}

/**
 * A value as a whole web address, without the spaces around it, or '' when
 * it is not one: not text, not http:// or https://, a space inside, or
 * something that cannot be read as an address.
 */
export function wholeAddress(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  return /^https?:\/\/\S+$/i.test(text) && parses(text) ? text : '';
}

/**
 * A path on the site, with or without its leading slash, as a whole web
 * address; '' for no path. A value that is already a whole web address is
 * taken as it is and never joined to the site's address (#1991): a curated
 * path that holds `https://hybridcloudworks.com/azure/blog/x` used to come
 * back as `https://hybridcloudworks.com/https://hybridcloudworks.com/...`.
 */
export function siteAddress(path) {
  const text = path ? String(path).trim() : '';
  if (!text) return '';
  if (/^https?:\/\//i.test(text)) return wholeAddress(text);
  return wholeAddress(`${SITE_ORIGIN}${text.startsWith('/') ? text : `/${text}`}`);
}

/**
 * What one of the four address fields gives: the whole address it holds, or
 * the page on the site when it holds a path that starts with one slash, or
 * '' for anything else.
 */
function storedAddress(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  return /^\/(?!\/)/.test(text) ? siteAddress(text) : wholeAddress(text);
}

/**
 * Each provider the site has pages for, with the words that mean it once a
 * name is lower-cased and stripped to letters and digits ("Google Cloud" is
 * read as "googlecloud"). The first entry with a word inside the name wins,
 * which is why Docker is last: a piece about containers on another provider
 * belongs to that provider. A copy of the `squashed` words of
 * PROVIDER_ALIASES in frontend/src/lib/providers.js, in the same order.
 */
export const PROVIDER_TOKENS = Object.freeze([
  ['github', ['github']],
  ['terraform', ['terraform']],
  ['finops', ['finops']],
  ['azure', ['azure', 'microsoft']],
  ['gcp', ['gcp', 'googlecloud']],
  ['aws', ['aws', 'amazon']],
  ['vmware', ['vmware', 'broadcom']],
  ['ansible', ['ansible', 'redhat']],
  ['docker', ['docker']],
]);

/**
 * A stored provider name as the word the site's addresses use for it. A
 * name none of the words match comes back lower-cased and stripped, as the
 * browser has it (canonicalizeProvider, frontend/src/lib/providers.js).
 */
export function canonicalProvider(value) {
  const squashed = String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  const known = PROVIDER_TOKENS.find(([, words]) => words.some((word) => squashed.includes(word)));
  return known ? known[0] : squashed;
}

/**
 * The section of the site each kind of piece lives under. A kind that is
 * not here, a blog post and a news item among them, lives under `blog`.
 */
export const SECTION_BY_KIND = Object.freeze({
  framework: 'frameworks',
  architecture: 'architecture-designs',
  coder_corner: 'code',
  interview: 'interviews',
});

/**
 * The section a piece lives under, from the first of `publishTarget`,
 * `contentType` and `type` that is filled in. The browser reaches the same
 * answer in more steps (getPublicSectionForTarget and getPublishTargetForItem,
 * frontend/src/lib/contentModel.js).
 */
export function publicSection(doc) {
  const kind = String(doc.publishTarget || doc.contentType || doc.type || '')
    .trim()
    .toLowerCase();
  return Object.hasOwn(SECTION_BY_KIND, kind) ? SECTION_BY_KIND[kind] : 'blog';
}

/** Whether the site has pages for a provider, as canonicalProvider names it. */
export function isSiteProvider(provider) {
  return PROVIDER_TOKENS.some(([known]) => known === provider);
}

/**
 * Step 3: the path a piece's provider, kind and slug give, or '' when it has
 * no slug or no provider the site has pages for. A provider not on the list
 * gives no path (#1991): `/examplecloud/blog/<slug>` is served by no route.
 * Exported because it is also where the page is built, whatever address the
 * piece has stored (former-addresses.js).
 */
export function sitePath(doc) {
  const provider = canonicalProvider(doc['Cloud Provider'] || doc.cloudProvider || doc.provider || '');
  const slug = doc.slug || doc.Slug || '';
  return isSiteProvider(provider) && slug ? `/${provider}/${publicSection(doc)}/${slug}` : '';
}

/**
 * Where a live piece is: a whole web address, or '' when the piece has
 * none. The header of this file has the rule.
 *
 * @param {object|null|undefined} doc a stored piece, or a row that holds every ADDRESS_READS field
 * @returns {string}
 */
export function pieceAddress(doc) {
  if (!doc) return '';
  const candidates = [
    ...ADDRESS_FIELDS.map((field) => storedAddress(doc[field])),
    siteAddress(doc.curatedSubpagePath),
    siteAddress(sitePath(doc)),
  ];
  return candidates.find(Boolean) || '';
}
