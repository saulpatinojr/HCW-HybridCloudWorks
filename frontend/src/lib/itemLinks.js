/**
 * Where an admin item opens (#1013, #1014).
 *
 * The single place that maps a content item's pipeline stage to the page it
 * is worked on, and the names of the deep-link parameters the other admin
 * pages read to focus one item. The stage comes from lib/status.js
 * (`contentStatusInfo`), so a status moves stage in one table and its links
 * follow.
 *
 * The API builds the same links for the Decision Center
 * (functions/src/lib/decision-center/links.js). itemLinks.test.js imports
 * that module and fails when the two disagree for any status, or when a link
 * it builds names a parameter no page reads.
 */
import { ADMIN_ROUTES } from '@/config/admin';
import { contentStatusInfo } from '@/lib/status';

const enc = encodeURIComponent;

/** The review board: every stage but Drafts and the Editor is decided there. */
const reviewPath = (id) => `${ADMIN_ROUTES.REVIEW.replace(':id', enc(id))}?source=content`;

/** Each pipeline stage (lib/status.js CONTENT_STATUS `stage`) and the page that works one item at it. */
export const CONTENT_STAGE_PATHS = Object.freeze({
  drafts: () => '/admin/drafts',
  review: reviewPath,
  editor: (id) => ADMIN_ROUTES.EDITOR.replace(':id', enc(id)),
  publish: reviewPath,
  live: reviewPath,
  off: reviewPath,
});

/** The page that opens one content item (`{ id, contentStatus, Live }`) at its stage. */
export function contentItemHref(item) {
  const { stage } = contentStatusInfo(item);
  const path = Object.hasOwn(CONTENT_STAGE_PATHS, stage) ? CONTENT_STAGE_PATHS[stage] : reviewPath;
  return path(String(item?.id ?? ''));
}

/**
 * The query parameters admin pages read to open or highlight one item, by
 * what they name. Each page reads its parameter through hooks/useLinkedItem.
 *
 *   transcript   Recording hub → Transcripts
 *   issue        Newsletter hub → Newsletter, Drafts and Published
 *   alert        Health Hub → Alerts
 *   check        Health Hub → Checks, with that check marked
 *   reminder     Platform settings → Alerts and reminders
 *   chapter      Listen & Learn → Review, with the book's `platform` and `exam`
 *   application  Ambassador Hub → Applications
 *   program      Ambassador Hub → Programs, with the program's details open (#1886)
 *   evidence     Ambassador Hub → Evidence, with that evidence row marked
 *   talk         Speaking → the stored talk's edit form open, on Upcoming or Past (#1886)
 *   certification  Certifications → the certification's editor open (#1886)
 *   zone         Networking → every tab acts on that managed zone (#1911)
 *   event        Events → that event open (#2228)
 *   session      Session catalog → that entry open (#2228)
 *   tracker      Cert tracker → that record open (#2436)
 *   service      Integrations → Services, with that service's card marked (with its `group`)
 *   subscription  Cost → Services, with that row of the subscriptions ledger open to fill in
 */
const LINK_PARAM_NAMES = [
  'transcript',
  'issue',
  'alert',
  'check',
  'reminder',
  'chapter',
  'platform',
  'exam',
  'application',
  'program',
  'evidence',
  'talk',
  'certification',
  'recording',
  'zone',
  // One event on the Events page (#2228), opened from the Calendar.
  'event',
  // One entry in the Session catalog (#2228), opened from an event or a talk.
  'session',
  // One record on the owner's Cert tracker (#2436), from the Dashboard box and the calendar file.
  'tracker',
  // One service's card on Integrations → Services, marked and scrolled to.
  'service',
  // One row of the subscriptions ledger on Cost → Services, open to fill in.
  'subscription',
  // One exam date or voucher on the Dates tab of Certifications, opened from the Calendar.
  'plan',
  // One document open in the owner's private document store, from a record
  // that uses one of its files. The link itself is made beside that store's
  // shared code (vault-files/vaultFiles.js), which may name its address.
  'document',
];

/** Each parameter under its own name, so code writes `LINK_PARAMS.program` and never the bare word. */
export const LINK_PARAMS = Object.freeze(
  Object.fromEntries(LINK_PARAM_NAMES.map((name) => [name, name]))
);

/**
 * One service's card on Integrations → Services: the tab opened on the card's
 * group, with the card marked and scrolled to. `service` is a card from the
 * service registry (its `id` and `group`).
 */
export function serviceCardHref(service) {
  return `/admin/integrations?tab=services&group=${enc(String(service.group))}&${LINK_PARAMS.service}=${enc(String(service.id))}`;
}

/** One row of the subscriptions ledger on the Cost page's Services tab, open to fill in. */
export const subscriptionHref = (id) =>
  `/admin/cost?tab=services&${LINK_PARAMS.subscription}=${enc(String(id))}`;

/**
 * The Editor, open at one piece. This is where a LIVE piece is opened from a
 * list of live pieces (Live pages' own "Open Editor", Social's Published tab,
 * the Link hub), with the id livePages/liveItems.js `editorTargetId` gives.
 * `contentItemHref` above answers a different question: the page that works
 * a piece at its pipeline stage.
 */
export const editorHref = (id) => ADMIN_ROUTES.EDITOR.replace(':id', enc(String(id)));

/**
 * One record open on the owner's Cert tracker (#2436), on a tab when given
 * (the Portal checks line of the Dashboard box opens that tab).
 */
export function trackerHref(id, { tab = null } = {}) {
  const at = tab ? `tab=${enc(tab)}` : '';
  if (id === null || id === undefined || id === '')
    return `/admin/cert-tracker${at ? `?${at}` : ''}`;
  return `/admin/cert-tracker?${at ? `${at}&` : ''}${LINK_PARAMS.tracker}=${enc(String(id))}`;
}

/**
 * One certification's editor open on the Certifications page. `tab` keeps
 * the tab the link was on behind the editor, so closing it returns there.
 */
export function certificationHref(id, { tab = null } = {}) {
  const at = tab ? `tab=${enc(tab)}&` : '';
  return `/admin/certifications?${at}${LINK_PARAMS.certification}=${enc(String(id))}`;
}

/** One draft lesson on the Audio library's Review tab, with its book open and the lesson marked. */
export function episodeReviewHref({ platform, examCode, id }) {
  return `/admin/listen-and-learn?tab=review&${LINK_PARAMS.platform}=${enc(String(platform))}&${LINK_PARAMS.exam}=${enc(String(examCode))}&${LINK_PARAMS.chapter}=${enc(String(id))}`;
}

/** One image set open on the Image prompts page. */
export const imageSetHref = (name) => `/admin/image-prompts?set=${enc(String(name))}`;

/** One application (or, once it is Accepted or Denied, the program's profile) open on the Ambassador Hub. */
export function applicationHref(id) {
  return `/admin/ambassador?tab=applications&${LINK_PARAMS.application}=${enc(String(id))}`;
}

/** One program's details open on the Ambassador Hub's Programs tab. */
export function programHref(id) {
  return `/admin/ambassador?tab=programs&${LINK_PARAMS.program}=${enc(String(id))}`;
}

/** One evidence row on the Ambassador Hub's Evidence tab: its card is marked and scrolled to. */
export function evidenceRowHref(id) {
  return `/admin/ambassador?tab=evidence&${LINK_PARAMS.evidence}=${enc(String(id))}`;
}

/**
 * Where the record an evidence row was recorded from opens: the talk on
 * Speaking, the certification on Certifications, or the live piece in the
 * Pipeline. Null for a row entered by hand or made from a pasted file (its
 * `sourceId` names no record), and for a source with no page of its own.
 */
const EVIDENCE_SOURCE_PATHS = Object.freeze({
  speaking: (id) => `/admin/speaking?${LINK_PARAMS.talk}=${enc(id)}`,
  certifications: (id) => `/admin/certifications?${LINK_PARAMS.certification}=${enc(id)}`,
  content: (id) => contentItemHref({ id, Live: true }),
});

export function evidenceSourceHref(item) {
  const build = Object.hasOwn(EVIDENCE_SOURCE_PATHS, item?.sourceModule)
    ? EVIDENCE_SOURCE_PATHS[item.sourceModule]
    : null;
  return build && item.sourceId ? build(String(item.sourceId)) : null;
}

/** An address inside the admin, and nothing that could leave it. */
export const isAdminPath = (href) =>
  typeof href === 'string' && /^\/admin(?:[/?#]|$)/.test(href) && !/[\s\\]/.test(href);

/**
 * The one page outside the admin a Decision Center item may open: the server
 * deploy workflow on GitHub, where the owner starts and approves the deploy
 * the "Server changes are waiting for a deploy" item asks for (#1971). The
 * server's copy is functions/src/lib/server-deploy/attention.js
 * (DEPLOY_WORKFLOW_URL); itemLinks.test.js holds the two together.
 */
export const DEPLOY_WORKFLOW_URL =
  'https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/deploy-functions.yml';

/** An address outside the admin that a Decision Center item may open: exactly the list above. */
export const isAllowedOutsideLink = (href) => href === DEPLOY_WORKFLOW_URL;

/**
 * Where a Decision Center item opens. A content item's link is built here
 * from its status, so it follows lib/status.js; every other kind's is the
 * one the API sent, provided it stays inside the admin or is one of the
 * outside pages named above.
 */
export function decisionHref(item) {
  if (item?.source?.collection === 'content') {
    return contentItemHref({
      id: item.source.id,
      contentStatus: item.status,
      Live: item.source.Live === true,
    });
  }
  if (isAllowedOutsideLink(item?.href)) return item.href;
  return isAdminPath(item?.href) ? item.href : '/admin';
}
