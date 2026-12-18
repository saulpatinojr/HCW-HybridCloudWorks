/**
 * speaker-event-lists.js: the two lists a talk carries, its sessions and its
 * evidence links, and the web address test they share with the talk's own
 * address fields. Split out of speaker-event-rules.js; no line of either
 * rule changed.
 */
import { sessionStatus } from './speaker-event-statuses.js';

export const isHttpUrl = (value) => typeof value === 'string' && /^https?:\/\/\S+$/i.test(value.trim());
const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

/**
 * A talk's sessions as stored: title, abstract, the two links and, when the
 * session has one of its own, a `status` from the talk's list (accepted,
 * declined, delivered and so on). A session with no status, or with a value
 * that is not on the list, is stored without the field (sessionStatus).
 */
export function cleanSessions(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((s) => s && typeof s === 'object')
    .map((s) => {
      const status = sessionStatus(s.status);
      return {
        title: text(s.title, 300),
        abstract: text(s.abstract, 8000),
        slidesUrl: isHttpUrl(s.slidesUrl) ? s.slidesUrl.trim() : null,
        videoUrl: isHttpUrl(s.videoUrl) ? s.videoUrl.trim() : null,
        ...(status ? { status } : {}),
      };
    })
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

/**
 * The web addresses inside `sessions` (slidesUrl, videoUrl) and `evidence`
 * (url) are held to the same limit as the talk's own addresses, and an
 * address over it is refused with a sentence rather than cut or dropped
 * (#2016). Anything that is not a web address is left to the cleaners above,
 * which drop it as before. The sentence names the list, never the address.
 */
const LIST_URL_KEYS = { sessions: ['slidesUrl', 'videoUrl'], evidence: ['url'] };

const isLongUrl = (value, maxChars) => isHttpUrl(value) && value.trim().length > maxChars;

export function checkListUrls(out, maxChars) {
  for (const [list, keys] of Object.entries(LIST_URL_KEYS)) {
    const rows = Array.isArray(out[list]) ? out[list] : [];
    const tooLong = rows.some((row) => row && typeof row === 'object' && keys.some((key) => isLongUrl(row[key], maxChars)));
    if (tooLong) return `${list} takes web addresses of at most ${maxChars} characters`;
  }
  return null;
}
