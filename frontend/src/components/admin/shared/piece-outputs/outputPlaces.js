/**
 * What was made from a piece of content, or points at it: the browser's half.
 *
 * The server asks each place that keeps a link to the piece
 * (functions/src/lib/cms/piece-outputs/) and answers its records. This file
 * gives each place its words and says where one of its records opens. The two
 * lists of ids are the server's (its sources.js); outputPlaces.test.js fails
 * when they differ, so change the server's first.
 */
import { pieceHref } from '@/components/admin/shared/pipeline/PipelinePieces';
import { getJSON } from '@/lib/api';
import { LINK_PARAMS, editorHref, episodeReviewHref, evidenceRowHref } from '@/lib/itemLinks';
import { ORIGIN_RECORD_PATHS } from '@/lib/pageLinks';
import { isMissingRoute } from '@/lib/serverRoute';

const enc = encodeURIComponent;

const composeHref = (contentId) => `/admin/social-hub?tab=compose&contentId=${enc(contentId)}`;

/** A post opens on the tab that lists it; one that was never sent opens in Compose, as the Dashboard opens it. */
function socialHref(row, contentId) {
  if (row.status === 'scheduled') return '/admin/social-hub?tab=queue';
  if (row.status === 'published') return '/admin/social-hub?tab=published';
  return composeHref(contentId);
}

const WITH_PUBLISHED = new Set(['sent', 'scheduled', 'failed']);

function issueHref(row) {
  const draftTab = row.kept ? 'drafts' : 'newsletter';
  const tab = WITH_PUBLISHED.has(row.status) ? 'published' : draftTab;
  return `/admin/newsletter-hub?tab=${tab}&${LINK_PARAMS.issue}=${enc(row.id)}`;
}

const bookHref = (row) =>
  `/admin/listen-and-learn?${LINK_PARAMS.platform}=${enc(row.provider)}&${LINK_PARAMS.exam}=${enc(row.examCode)}`;

/** A lesson waiting for review opens on the Review tab; any other opens its book. */
const lessonHref = (row) =>
  row.status === 'draft' ? episodeReviewHref({ ...row, platform: row.provider }) : bookHref(row);

/**
 * Each place, in the server's order: what its records are called, and where
 * one opens (`href(row, contentId)`; none for a record no page shows).
 */
export const OUTPUT_PLACES = Object.freeze({
  social: { label: 'Social posts', href: socialHref },
  newsletter: { label: 'Newsletters', href: issueHref },
  lessons: { label: 'Audio lessons', href: lessonHref },
  books: { label: 'Audio books', href: bookHref },
  podcast: {
    label: 'Podcast transcripts',
    href: (row) => `/admin/recording-hub?tab=transcripts&${LINK_PARAMS.transcript}=${enc(row.id)}`,
  },
  evidence: { label: 'Evidence', href: (row) => evidenceRowHref(row.id) },
  pieces: { label: 'Pieces that name this one', href: pieceHref },
  recordings: { label: 'Recordings', href: ORIGIN_RECORD_PATHS['recording-hub'] },
  images: {
    label: 'Generated images',
    href: (_row, contentId) => `/admin/image-gallery?q=${enc(contentId)}`,
  },
  older: { label: 'Older article records' },
});

/** Each line of the checklist: its words, and the page where it is done when that is another page. */
export const CHECKLIST_LINES = Object.freeze({
  summary: { label: 'Summary' },
  cover: { label: 'Cover image' },
  topic: { label: 'Address topic' },
  address: { label: 'Web address' },
  audio: { label: 'Article audio', href: editorHref },
  social: { label: 'Social post', href: composeHref },
  newsletter: { label: 'Newsletter', href: () => '/admin/newsletter-hub?tab=newsletter' },
});

const TONES = Object.freeze({ published: 'ok', sent: 'ok', scheduled: 'warn', failed: 'bad' });

/** A record's status for the shared badge, or null when it has none. */
export function outputStatus({ status }) {
  if (!status) return null;
  const label = status.charAt(0).toUpperCase() + status.slice(1).replaceAll('_', ' ');
  return { id: status, label, tone: TONES[status] || 'muted' };
}

/** What a screen holds before anything is read. */
export const NO_OUTPUTS = Object.freeze({ supported: true, sources: [], checklist: [] });

const knownOnly = (list, known) =>
  (Array.isArray(list) ? list : []).filter((entry) => Object.hasOwn(known, entry?.id));

/**
 * Read one piece's outputs. A server from before the route answers
 * `{ supported: false }`; any other failure throws. A place or a line this
 * build has no words for (a newer server) is left out.
 *
 * @param {string} contentId
 * @returns {Promise<{ supported: boolean, sources: object[], checklist: object[] }>}
 */
export async function loadPieceOutputs(contentId) {
  try {
    const body = await getJSON(`cms/content/${enc(contentId)}/outputs`);
    return {
      supported: true,
      sources: knownOnly(body?.sources, OUTPUT_PLACES),
      checklist: knownOnly(body?.checklist, CHECKLIST_LINES),
    };
  } catch (error) {
    if (isMissingRoute(error)) return { ...NO_OUTPUTS, supported: false };
    throw error;
  }
}
