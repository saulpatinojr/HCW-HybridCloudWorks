/**
 * snapshots-values.js: the small value helpers the public snapshot's
 * sanitizers share (snapshots-publish.js for certifications,
 * snapshots-speaker-event.js for talks). Moved out of snapshots-publish.js
 * unchanged.
 */
export function serializeValue(value) {
  // null, undefined and every non-object value pass through as they are.
  if (value === null || value === undefined || typeof value !== 'object') return value;
  if (typeof value.toDate === 'function') {
    return value.toDate().toISOString();
  }
  if (typeof value.latitude === 'number' && typeof value.longitude === 'number') {
    return { latitude: value.latitude, longitude: value.longitude };
  }
  if (Array.isArray(value)) return value.map(serializeValue);
  const out = {};
  for (const [k, v] of Object.entries(value)) out[k] = serializeValue(v);
  return out;
}

export function getFirst(data, keys) {
  for (const key of keys) {
    if (data[key] !== undefined && data[key] !== null) return data[key];
  }
  return undefined;
}

export function compactObject(obj) {
  return Object.fromEntries(
    Object.entries(obj).filter(([, value]) => value !== undefined && value !== null)
  );
}

export function sanitizeImageValue(value) {
  if (!value) return value;
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(sanitizeImageValue).filter(Boolean);
  if (typeof value === 'object') {
    return compactObject({
      downloadURL: getFirst(value, ['downloadURL', 'downloadUrl']),
      url: value.url,
      src: value.src,
      link: value.link,
    });
  }
  return undefined;
}
