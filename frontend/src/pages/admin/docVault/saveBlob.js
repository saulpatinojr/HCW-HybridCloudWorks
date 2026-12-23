/**
 * Hands a file made or fetched in the browser to the browser's own download.
 * Its own small module so the page can save an attached file without loading
 * the Word and PDF code (docExport.js), which is loaded only on its button.
 * The file is given an address inside this browser tab only (a blob: URL),
 * clicked, and the address let go a moment later; nothing is sent anywhere.
 */
import { FILE_KINDS } from './attachmentsModel';

const MAX_NAME_CHARS = 100;
/** A name Windows keeps for a device (CON, NUL, COM1 and the like), before any dot: it gets a `_`. */
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?=\.|$)/i;

/**
 * A file name the browser saves as given: the characters Windows and macOS
 * refuse, control characters and Unicode format characters (a bidi override
 * that would show `fdp.docx` as `xcod.pdf`) are dropped, spaces are squeezed,
 * leading and trailing dots go, a name Windows keeps for a device gets a
 * `_` (`CON` becomes `CON_`), and an empty result is "document". The
 * extension is added after the cleaning, so it is always the one asked for.
 * @param {string} base the name without its extension
 * @param {string} extension the one it is saved with, without its dot
 */
export function safeFileName(base, extension) {
  const clean = String(base ?? '')
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}\\/:*?"<>|]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Cut by characters, not UTF-16 units, so an emoji is never cut in half.
  const cut = [...clean]
    .slice(0, MAX_NAME_CHARS)
    .join('')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .replace(WINDOWS_RESERVED, '$1_');
  return `${cut || 'document'}.${extension}`;
}

/**
 * The name to save an attached file as, from the list the server answered
 * (never from the download's own headers): its stored name, cleaned as above,
 * with the extension of its kind.
 * @param {{ name?: string, kind?: string }} attachment
 */
export function attachmentFileName(attachment) {
  const name = String(attachment?.name ?? '');
  // The spelling the file came with (.jpeg) is kept when it is one of its kind's.
  const extensions = FILE_KINDS[attachment?.kind]?.extensions ?? ['bin'];
  const given = extensions.find((extension) => name.toLowerCase().endsWith(`.${extension}`));
  const base = given ? name.slice(0, -(given.length + 1)) : name;
  return safeFileName(base, given ?? extensions[0]);
}

export function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Kept a moment: some browsers read the address after click() returns.
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
