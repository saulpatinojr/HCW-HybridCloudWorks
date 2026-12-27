/** What one card on the Speaking page shows for an event, worked out from the merged row. */
import { parseDateValue } from '@/lib/speakingEvents';
import {
  COORD_PAIR,
  eventDate,
  formatDateLabel,
  normalizeLocationLabel,
  parseCoords,
} from './sessionizeEvents';

/** The location as text: coordinates become "lat, lng"; labels are normalised. */
export function locationText(location) {
  const coords = typeof location === 'string' ? null : parseCoords(location);
  const text = coords ? `${coords.lat}, ${coords.lng}` : location;
  return typeof text === 'string' ? normalizeLocationLabel(text) : text;
}

const MAPS = 'https://www.google.com/maps/search/';

/** A Google Maps search for a place name or a coordinate pair; none for a virtual event. */
export function locationLink(location) {
  if (!location) return null;
  if (typeof location === 'string') {
    return location.toLowerCase().includes('virtual')
      ? null
      : `${MAPS}${encodeURIComponent(location)}`;
  }
  const coords = parseCoords(location);
  return coords ? `${MAPS}${encodeURIComponent(`${coords.lat},${coords.lng}`)}` : null;
}

/** What a card calls an event whose name was never filled in: its site, or a plain word. */
function nameless(session) {
  try {
    return new URL(session.eventUrl).hostname.replace(/^www\./, '');
  } catch {
    return 'Speaking engagement';
  }
}

/** Everything a card shows for one session, derived once. */
export function sessionView(session, index, currentYear) {
  const date = eventDate(session);
  const parsed = parseDateValue(date);
  const location = locationText(session.location);
  return {
    key: session.id || `${session.name || 'session'}-${index}`,
    name: session.name || session.title || nameless(session),
    description: session.description || 'Event description not available',
    date,
    dateLabel: formatDateLabel(date),
    // Bare coordinates mean nothing to a reader, so the link to the map says what it is.
    location: COORD_PAIR.test(location || '') ? 'See the map' : location,
    locationLink: locationLink(location),
    imageUrl: session.image || session.eventImageUrl,
    imageFallback: session.eventImageUrl || null,
    presentationUrl: session.presentationUrl,
    eventUrl: session.eventUrl,
    isPreviousYear: Boolean(parsed) && parsed.getFullYear() === currentYear - 1,
  };
}
