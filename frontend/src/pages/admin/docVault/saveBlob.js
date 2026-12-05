/**
 * Hands a file made or fetched in the browser to the browser's own download.
 * Its own small module so the page can save an attached file without loading
 * the Word and PDF code (docExport.js), which is loaded only on its button.
 * The file is given an address inside this browser tab only (a blob: URL),
 * clicked, and the address let go a moment later; nothing is sent anywhere.
 */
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
