/**
 * Hands a file made or fetched in the browser to the browser's own download.
 * Its own small module so the page can save an attached file without loading
 * the Word and PDF code (docExport.js), which is loaded only on its button.
 * The file is given an address inside this browser tab only (a blob: URL),
 * clicked, and the address let go a moment later; nothing is sent anywhere.
 */
const MAX_NAME_CHARS = 100;

/**
 * A file name the browser saves as given: the characters Windows and macOS
 * refuse, control characters and Unicode format characters (a bidi override
 * that would show `fdp.docx` as `xcod.pdf`) are dropped, spaces are squeezed,
 * leading and trailing dots go, and an empty result is "document". The
 * extension is added after the cleaning, so it is always the one asked for.
 * @param {string} base the name without its extension
 * @param {'docx'|'pdf'} extension
 */
export function safeFileName(base, extension) {
  const clean = String(base ?? '')
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}\\/:*?"<>|]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME_CHARS)
    .replace(/^[.\s]+|[.\s]+$/g, '');
  return `${clean || 'document'}.${extension}`;
}

/**
 * The name to save an attached file as, from the list the server answered
 * (never from the download's own headers): its stored name, cleaned as above,
 * with the extension of its kind.
 * @param {{ name?: string, kind?: string }} attachment
 */
export function attachmentFileName(attachment) {
  const extension = attachment?.kind === 'pdf' ? 'pdf' : 'docx';
  const name = String(attachment?.name ?? '');
  const base = name.toLowerCase().endsWith(`.${extension}`)
    ? name.slice(0, -(extension.length + 1))
    : name;
  return safeFileName(base, extension);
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
