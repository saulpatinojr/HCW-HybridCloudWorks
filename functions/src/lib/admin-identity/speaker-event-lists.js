/**
 * speaker-event-lists.js: the two lists a talk carries, its sessions and its
 * evidence links, and the web address test they share with the talk's own
 * address fields. Split out of speaker-event-rules.js; no line of either
 * rule changed.
 */

export const isHttpUrl = (value) => typeof value === 'string' && /^https?:\/\/\S+$/i.test(value.trim());
const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

export function cleanSessions(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((s) => s && typeof s === 'object')
    .map((s) => ({
      title: text(s.title, 300),
      abstract: text(s.abstract, 8000),
      slidesUrl: isHttpUrl(s.slidesUrl) ? s.slidesUrl.trim() : null,
      videoUrl: isHttpUrl(s.videoUrl) ? s.videoUrl.trim() : null,
    }))
    .filter((s) => s.title)
    .slice(0, 50);
}

export function cleanEvidence(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((e) => e && typeof e === 'object' && isHttpUrl(e.url))
    .map((e) => ({ label: text(e.label, 200) || e.url.trim(), url: e.url.trim() }))
    .slice(0, 50);
}
