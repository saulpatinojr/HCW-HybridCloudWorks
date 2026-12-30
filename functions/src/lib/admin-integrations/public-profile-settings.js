/**
 * public-profile-settings.js: the checks for the settings a publish copies
 * to the public pages (snapshots-publish.js `speakerMeta`): the speaker
 * profile and the booking link. integration-settings.js saves them.
 *
 * Each check answers `{ value }`, or `{ error }` naming the bad field.
 */
const HTTP_URL = /^https?:\/\//i;

/** Plain text, trimmed; a missing value becomes the empty string. */
const profileText = (raw) => ({ value: String(raw || '').trim() });

function cleanHeadshotUrl(raw) {
  const u = String(raw || '').trim();
  if (u && !HTTP_URL.test(u)) return { error: 'headshotUrl must be http(s) URL' };
  return { value: u || null };
}

/** Links without an http(s) url are dropped, not refused. */
function cleanProfileLinks(raw) {
  if (!Array.isArray(raw)) return { error: 'speakerProfile.links must be an array' };
  return {
    value: raw
      .filter((l) => l && typeof l === 'object' && HTTP_URL.test(String(l.url || '')))
      .map((l) => ({ label: String(l.label || l.url).trim(), url: String(l.url).trim() })),
  };
}

/** The speaker profile fields, in the order they are checked and written. */
const PROFILE_CLEANERS = [
  ['name', profileText],
  ['bio', profileText],
  ['headshotUrl', cleanHeadshotUrl],
  ['links', cleanProfileLinks],
];

/** The speaker profile as `{ value }`, or `{ error }` naming the first bad field. */
export function cleanSpeakerProfile(raw) {
  if (typeof raw !== 'object' || Array.isArray(raw) || raw === null) {
    return { error: 'speakerProfile must be an object' };
  }
  const profile = {};
  for (const [key, clean] of PROFILE_CLEANERS) {
    if (raw[key] === undefined) continue;
    const cleaned = clean(raw[key]);
    if (cleaned.error) return cleaned;
    profile[key] = cleaned.value;
  }
  return { value: profile };
}

/** Longer than any booking address, short enough for a link. */
const BOOKING_URL_MAX = 2000;

/**
 * The page visitors book time on, or null when it is taken off. https only,
 * because Publish puts it on the public site as a button; an address with a
 * user name or password in it is refused for the same reason.
 */
export function cleanBookingUrl(raw) {
  const text = raw === null ? '' : raw;
  if (typeof text !== 'string') return { error: 'bookingUrl must be text' };
  const trimmed = text.trim();
  if (!trimmed) return { value: null };
  const parsed = URL.canParse(trimmed) ? new URL(trimmed) : null;
  if (trimmed.length > BOOKING_URL_MAX || parsed?.protocol !== 'https:' || parsed.username || parsed.password) {
    return { error: 'bookingUrl must be a full https address' };
  }
  return { value: parsed.href };
}
