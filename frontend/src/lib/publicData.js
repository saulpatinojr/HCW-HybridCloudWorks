export async function loadPublicDataSnapshot(path) {
  try {
    const response = await fetch(path, {
      headers: { Accept: 'application/json' },
      cache: 'default',
    });

    const contentType = response.headers.get('content-type') || '';
    if (!response.ok || !contentType.toLowerCase().includes('application/json')) {
      return [];
    }

    const payload = await response.json();
    return Array.isArray(payload?.items) ? payload.items : [];
  } catch {
    return [];
  }
}

/**
 * The names of the build-time copies this build shipped, as the build wrote
 * them (`VITE_PUBLIC_DATA_FILES`, set in vite.config.js from what was in
 * `public/data`). Empty when the build had none, which is every deploy while
 * its data step is turned away (issue #175).
 */
export function shippedDataFiles(listed = import.meta.env.VITE_PUBLIC_DATA_FILES) {
  return String(listed || '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
}

/**
 * The build-time copy of a published list, whole: the rows AND the stamp, so
 * a page can compare it with the live publish and show the newer (ADR 0033
 * §1). `loadPublicDataSnapshot` above answers only the rows.
 *
 * Null when the build shipped no such file, and then nothing is requested:
 * asking anyway cost every visitor a 404 per list. Null too when the file
 * does not answer or is not JSON with a list of rows. The live list then
 * stands alone.
 *
 * @param {string} name the list's name, such as `certifications`
 * @param {string[]} [shipped] the names this build shipped
 */
export async function loadStaticSnapshot(name, shipped = shippedDataFiles()) {
  if (!shipped.includes(name)) return null;
  try {
    const response = await fetch(`/data/${name}.json`, {
      headers: { Accept: 'application/json' },
      cache: 'default',
    });
    const contentType = response.headers.get('content-type') || '';
    if (!response.ok || !contentType.toLowerCase().includes('application/json')) return null;
    const payload = await response.json();
    return Array.isArray(payload?.items) ? payload : null;
  } catch {
    return null;
  }
}
