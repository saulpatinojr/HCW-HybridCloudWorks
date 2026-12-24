/**
 * doc-vault/scan-docx.js — the text of a Word file (.docx), read without a
 * parser. scan-text.js says why a Word file is read this way and what is
 * refused; this file is the reading itself. Nothing here logs or stores.
 */
import { inflateRawSync } from 'node:zlib';
import { hasControlCharacter } from './limits.js';
import { MAX_SCAN_CHARS } from './scan-limits.js';
import { readZipEntries } from './zip-entries.js';

/** The most a Word file's main part may unpack to. 60,000 characters of plain text is far below it. */
export const MAX_DOCX_XML_BYTES = 8 * 1024 * 1024;

const DOCX_MAIN_PART = 'word/document.xml';
const STORED = 0;
const DEFLATED = 8;
/** A size field of all ones marks the ZIP64 format, which is not read. */
const ZIP64_SIZE = 0xffffffff;

/** The unpacked bytes of one entry, or null when it is packed in a way a Word file does not use or unpacks past the cap. */
function unpacked(entry, packed) {
  if (entry.method === STORED) return packed.length <= MAX_DOCX_XML_BYTES ? packed : null;
  if (entry.method !== DEFLATED) return null;
  try {
    // maxOutputLength stops the unpacking at the cap, whatever the archive says its size is.
    return inflateRawSync(packed, { maxOutputLength: MAX_DOCX_XML_BYTES });
  } catch {
    return null;
  }
}

/** Can this entry be read safely: not encrypted, and not in the ZIP64 format? */
const readable = (entry) =>
  !entry.encrypted && entry.statedBytes !== ZIP64_SIZE && entry.packedBytes !== ZIP64_SIZE;

/** The unpacked bytes of the main part of a Word file, or null when it cannot be read safely. */
export function readDocxMainPart(bytes) {
  const found = readZipEntries(bytes)?.filter((entry) => entry.name === DOCX_MAIN_PART) ?? [];
  // Listed once, and only once: two main parts is an archive built to confuse.
  if (found.length !== 1 || !readable(found[0])) return null;
  const [entry] = found;
  return unpacked(entry, bytes.subarray(entry.dataStart, entry.dataStart + entry.packedBytes));
}

const NAMED_ENTITIES = Object.freeze({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" });

/** A numbered entity's character, or nothing for a number that is no character or is a control character. */
function numbered(code) {
  if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) return '';
  if (code >= 0xd800 && code <= 0xdfff) return '';
  const char = String.fromCodePoint(code);
  return hasControlCharacter(char, { allowLayout: true }) ? '' : char;
}

/** The five XML entities and numbered ones, decoded; anything else is left as written. */
export const decodeXmlEntities = (text) =>
  text.replace(/&(?:#x([0-9a-fA-F]{1,6})|#([0-9]{1,7})|(amp|lt|gt|quot|apos));/g, (_all, hex, dec, name) => {
    if (name) return NAMED_ENTITIES[name];
    return numbered(hex ? Number.parseInt(hex, 16) : Number.parseInt(dec, 10));
  });

/**
 * Typed text, a tab, a line break or the end of a paragraph. `<w:t` must be
 * followed by a space or `>`, so `<w:tab/>` and `<w:tbl>` are not taken for
 * text. Every piece is a run with no `<` or `>` inside it, so the pattern
 * cannot backtrack over a long part.
 */
const DOCX_PIECE = /<w:t(?:\s[^<>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr)(?:\s[^<>]*)?\/>|<\/w:(p)>/g;

/** How much text is taken out of a Word file before the reading stops: well past what is kept, so cutting is still noticed. */
const DOCX_TEXT_STOP = MAX_SCAN_CHARS * 4;

/**
 * A line without the spaces and tabs at its end. A loop on purpose: the
 * pattern this replaces (`/[ \t]+\n/`) took time that grew with the square
 * of a long run of spaces, so a Word file of a few hundred bytes could hold
 * the server for minutes.
 */
function withoutTrailingBlanks(line) {
  let end = line.length;
  while (end > 0 && (line[end - 1] === ' ' || line[end - 1] === '\t')) end -= 1;
  return end === line.length ? line : line.slice(0, end);
}

/** The plain text of a Word main part. */
export function docxXmlToText(xml) {
  let out = '';
  for (const [, typed, mark, paragraph] of xml.matchAll(DOCX_PIECE)) {
    if (typed !== undefined) out += decodeXmlEntities(typed);
    else if (mark === 'tab') out += '\t';
    else if (mark || paragraph) out += '\n';
    // Enough to know the text is longer than what is kept; the rest is never used.
    if (out.length > DOCX_TEXT_STOP) break;
  }
  return out.split('\n').map(withoutTrailingBlanks).join('\n').replace(/\n{3,}/g, '\n\n');
}
