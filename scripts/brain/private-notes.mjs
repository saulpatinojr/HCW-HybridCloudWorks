/**
 * private-notes.mjs: is a note outreach or private material (#2476, Part B)?
 *
 * The owner's rule is that such a note stays outside every automated tool, so
 * the inventory counts it and never names it. When it is not clear, the note
 * is taken as private: a note left out by mistake costs a look by hand, and a
 * private title written into a list cannot be taken back.
 *
 * It looks at the folders the note is in, every property except the ones that
 * hold ordinary text or an address (a note about "Azure Private Link" is not
 * private), and the tags in the text.
 */

/** The word on its own, so "privately" and "PrivateLink" are not it, and "private-letters" and "work/outreach" are. */
const WORD = /(?<![\p{L}\p{N}])(?:outreach|private)(?![\p{L}\p{N}])/iu;

/** `#private`, `#outreach` and nested ones such as `#work/outreach`, in the text of a note. */
const TAG_IN_TEXT = /(?<![\p{L}\p{N}/#&])#(?:[\p{L}\p{N}_-]+\/)*(?:outreach|private)(?![\p{L}\p{N}])/iu;

/** Properties whose value is a title, a sentence or an address, where the word says nothing about the note. */
const PLAIN_TEXT = /^(?:title|name|alias(?:es)?|description|summary|excerpt|source|url|link|href|slug|hcw_(?:title|url|href|links?|source_url|source_label))$/i;

const PROPERTY = /^["']?([^\s"':#-][^:"']*?)["']?\s*:(?:\s+(.*))?$/u;
const SAYS_NO = /^["']?(?:false|no|off|0)["']?$/i;

/** True when any folder of a path inside the vault is an outreach or private one. */
export const isPrivateFolder = (path) => path.split('/').slice(0, -1).some((folder) => WORD.test(folder.normalize('NFKC')));

/** The properties block as `[name, everything under it]`, however it is written; null when it is never closed. */
function propertiesOf(lines) {
  const end = lines.findIndex((line, index) => index > 0 && /^(?:---|\.\.\.)\s*$/.test(line));
  if (end === -1) return null;
  const found = [];
  for (const line of lines.slice(1, end)) {
    const [, name, value = ''] = PROPERTY.exec(line) || [];
    if (name) found.push([name.trim(), value.trim()]);
    // A list item, a continued line or one that is not understood belongs to the property above it.
    else if (found.length) found.at(-1)[1] += `\n${line}`;
    else found.push(['', line]);
  }
  return found;
}

/** `private: true` and `private:` say it by their name; any other property says it by its value. */
function saysPrivate([name, value]) {
  if (/outreach|private/i.test(name)) return !SAYS_NO.test(value.trim());
  return !PLAIN_TEXT.test(name) && WORD.test(value);
}

/** True when a note's own properties or text say it is outreach or private, or when its properties cannot be told from its text. */
export function isPrivateText(text) {
  const lines = text.normalize('NFKC').replace(/^\uFEFF/, '').trimStart().split(/\r\n?|\n/);
  if (TAG_IN_TEXT.test(lines.join('\n'))) return true;
  if (lines[0].trimEnd() !== '---') return false;
  const properties = propertiesOf(lines);
  return !properties || properties.some(saysPrivate);
}
