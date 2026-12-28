/** Saves `text` as a file on the reader's disk, through a link that points at memory. */
export function downloadText(text, filename, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // After the click has been handled; revoking at once can cancel the save.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
