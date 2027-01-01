/**
 * old-record.js: what the check needs to know about one record of the older
 * article store. Pure: no store, no clock.
 *
 * Nobody has read these records, so the names of the fields that hold their
 * text are not known. Every field is looked at, and any field that holds
 * sentences is kept as text, whatever it is called. A list of known names
 * alone would call a record empty when its text sits under another name.
 */
import { trustedDate } from '../../brain/reference-shape.js';
import { BEE_NOTE } from '../../brain/model.js';
import { COVER_FIELDS, coverUrlsOf } from '../../gallery/cover-field.js';
import { isPublicDocument } from '../../public-read-rules.js';
import { addressesOf, isSentence, nameKey, picturesOf, wordsOf } from './compare-text.js';

/** The fields that are known to hold an article's text. */
export const BODY_FIELDS = Object.freeze([
  'Content',
  'content',
  'blogDraft',
  'postContent',
  'body',
  'contentMarkdown',
  'contentHtml',
  'contentPlainText',
  'draft',
  'code',
  'codeSnippet',
  'terraformCode',
]);

/** Short text beside an article, compared too, so a copy of it is recognised. */
export const SHORT_TEXT_FIELDS = Object.freeze(['Summary', 'summary', 'description', 'excerpt', 'sidebarContent']);

/**
 * Fields that describe a record and are not its text. Their short values (a
 * status, a tag) and their web addresses are not counted. A sentence in one
 * of them still is.
 */
const LABEL_FIELDS = new Set([
  ...['status', 'contentStatus', 'Status', 'Live', 'live', 'visibility', 'type', 'contentType', 'Content Type'],
  ...['category', 'categories', 'Category', 'tags', 'Tags', 'keywords', 'topics', 'cloudProvider', 'Cloud Provider'],
  ...['provider', 'Provider', 'author', 'Author', 'slug', 'Slug', 'sourceContentId', 'publishedContentId', 'pageId'],
  ...['url', 'URL', 'sourceUrl', 'originalUrl', 'canonicalUrl', 'publishedUrl', 'liveUrl', '_createdBy', '_updatedBy'],
]);

const PUBLISHED_FIELDS = ['publishedDate', 'datePublished', 'Published At', 'blogPublishedAt', 'publishedAt'];
const CREATED_FIELDS = ['createdAt', 'Created At', 'created_at', 'ingestedAt'];
const CHANGED_FIELDS = ['updatedAt', 'Updated At', 'updated_at', 'lastModified'];
const PICTURE_FIELDS = ['imageUrl', 'ImageUrl', 'thumbnail', 'coverImageUrl', 'contentImages', 'orderedImageUrls', 'aiImageUrls'];

/** How deep a nested value is followed. The database allows 128 levels. */
const MAX_DEPTH = 128;

/** Every text inside a value, at any depth. */
function textsIn(value, found = [], depth = 0) {
  if (typeof value === 'string') found.push(value);
  else if (value && typeof value === 'object' && depth < MAX_DEPTH) {
    for (const nested of Object.values(value)) textsIn(nested, found, depth + 1);
  }
  return found;
}

/** The names of a record's own fields: not the title, and none the database adds. */
const ownFields = (doc) =>
  Object.keys(doc).filter((name) => name !== 'id' && !/^title$/i.test(name) && !/^_(rid|self|etag|attachments|ts)$/.test(name));

const DATE_OR_ID = /^(?:\d{4}-\d\d-\d\d[T\d:.Z+ -]{0,30}|[\da-f]{8}-[\da-f-]{27})$/i;

/**
 * The text of each field. `lists` holds its sentences as lists of words.
 * `pieces` holds what is too short to be a sentence, each as one phrase: an
 * article may be kept line by line, or as many short values. `addresses`
 * holds the web addresses it links to. Left out are dates, ids, the
 * short values of `LABEL_FIELDS`, and the attributes of HTML tags other than
 * a picture's description.
 */
export function textFieldsOf(doc) {
  return ownFields(doc)
    .map((name) => {
      const isLabel = LABEL_FIELDS.has(name);
      const texts = textsIn(doc[name]);
      const short = isLabel ? [] : texts.filter((text) => !isSentence(text) && !DATE_OR_ID.test(text.trim()));
      const lists = texts.filter(isSentence).map(wordsOf).filter((words) => words.length > 0);
      return {
        name,
        lists,
        words: lists.reduce((sum, list) => sum + list.length, 0),
        pieces: short.map((text) => wordsOf(text).join(' ')).filter(Boolean),
        addresses: isLabel || isPictureField(name) ? [] : texts.flatMap(addressesOf),
      };
    })
    .filter((field) => field.words || field.pieces.length || field.addresses.length);
}

/** How many words the short pieces of a field hold. */
export const pieceWords = (pieces) => pieces.reduce((sum, piece) => sum + piece.split(' ').length, 0);

const isoOf = (value) => {
  const date = trustedDate(value);
  return date ? new Date(date).toISOString() : null;
};

const firstDate = (doc, fields) => fields.map((name) => isoOf(doc[name])).find(Boolean) || null;

function datesOf(doc) {
  return {
    published: firstDate(doc, PUBLISHED_FIELDS),
    created: firstDate(doc, CREATED_FIELDS) || isoOf(doc._createdBy?.timestamp),
    changed: firstDate(doc, CHANGED_FIELDS) || isoOf(doc._updatedBy?.timestamp),
    // The moment this database last wrote the record. The move from the previous database set it too.
    written: Number.isFinite(doc._ts) && doc._ts > 0 ? new Date(doc._ts * 1000).toISOString() : null,
  };
}

const isPictureField = (name) => COVER_FIELDS.includes(name) || PICTURE_FIELDS.includes(name);

/** The addresses of all its pictures, each once: its picture fields, and those in its text. */
function picturesIn(doc) {
  const inFields = [
    ...COVER_FIELDS.flatMap((name) => coverUrlsOf(doc[name])),
    ...PICTURE_FIELDS.flatMap((name) => textsIn(doc[name]).filter((text) => !isSentence(text) && text.trim())),
  ].map((address) => String(address).trim().toLowerCase());
  const inText = ownFields(doc).flatMap((name) => textsIn(doc[name]).flatMap(picturesOf));
  return new Set([...inFields, ...inText]);
}

// ------------------------------------------------------------------ notes

/** Text with its code taken out: `[[ -f file ]]` in a script is not a link between notes. */
const withoutCode = (text) =>
  text
    .split(/^[ \t]*(?:```|~~~)/m)
    .filter((_, at) => at % 2 === 0)
    .join('\n')
    .split('`')
    .filter((_, at) => at % 2 === 0)
    .join(' ');

const FRONT_MATTER = /^\uFEFF?\s{0,20}---[ \t]*\r?\n[ \t]*[\w-]{1,60}[ \t]*:/;
const WIKI_LINK = /\[\[[\p{L}\p{N}_][^[\]\n]{0,200}\]\]/u;
const VAULT_FIELD = /^(?:hcw_|vault|obsidian|note_?path)/i;
const PATH_FIELD = /(?:path|file|folder|location)/i;
const NOTE_FILE = /^[^\n]{1,300}\.md$/i;
/** The id the Second Brain gives a reference to another record (brain/model.js sourceKey). */
const BRAIN_REFERENCE = /^ref_[0-9a-f]{40}$/;

const opensWithFrontMatter = (text) => FRONT_MATTER.test(text) && /\n---[ \t]*(?:\r?\n|$)/.test(text);

const isVaultPath = (doc, name) =>
  VAULT_FIELD.test(name) || (PATH_FIELD.test(name) && textsIn(doc[name]).some((text) => NOTE_FILE.test(text.trim()) && !text.includes('://')));

/** The marks of a note in the record itself, each as a short phrase; none for an ordinary article. */
export function noteMarksOf(doc) {
  const names = ownFields(doc);
  const texts = names.flatMap((name) => textsIn(doc[name]));
  const id = String(doc.id || '');
  return [
    (BRAIN_REFERENCE.test(id) || BEE_NOTE.test(id)) && 'its id is a Second Brain id',
    names.some((name) => isVaultPath(doc, name)) && 'it names a Markdown (.md) file or a vault property',
    texts.some((text) => /^obsidian:\/\//i.test(text.trim())) && 'it holds an Obsidian address',
    texts.some(opensWithFrontMatter) && 'its text opens with note properties (front matter)',
    texts.some((text) => WIKI_LINK.test(withoutCode(text))) && 'it has [[links]] between notes',
  ].filter(Boolean);
}

// ----------------------------------------------------------------- record

const firstText = (...values) => values.find((value) => typeof value === 'string' && value.trim())?.trim() || '';

/** A web name as it is compared: lower case, with no slash at either end. */
export const slugKey = (value) =>
  typeof value === 'string' ? value.trim().toLowerCase().split('/').filter(Boolean).join('/') : '';

/** The characters of all its text, for the size limit of one check. */
const sizeOf = (doc) => ownFields(doc).flatMap((name) => textsIn(doc[name])).reduce((sum, text) => sum + text.length, 0);

/** What the check keeps of one old record. Its words stay in memory and are never answered. */
export function oldRecordFacts(doc) {
  const dates = datesOf(doc);
  const title = firstText(doc.Title, doc.title);
  const fields = textFieldsOf(doc);
  const isPublic = isPublicDocument(doc);
  const pictures = picturesIn(doc).size;
  return {
    id: doc.id,
    version: doc._etag,
    title: title.replace(/\s+/g, ' ').slice(0, 200),
    titleKey: nameKey(title),
    slugs: [...new Set([slugKey(doc.slug), slugKey(doc.Slug)].filter(Boolean))],
    names: [...new Set([doc.sourceContentId, doc.publishedContentId].filter((id) => typeof id === 'string' && id))],
    fields,
    words: fields.reduce((sum, field) => sum + field.words, 0),
    shortWords: fields.reduce((sum, field) => sum + pieceWords(field.pieces), 0),
    addresses: new Set(fields.flatMap((field) => field.addresses)).size,
    size: sizeOf(doc),
    noteMarks: noteMarksOf(doc),
    dates,
    isPublic,
    wasPublished: isPublic || Boolean(dates.published),
    picture: pictures > 0,
    pictures,
  };
}
