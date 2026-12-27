/**
 * "The Hybrid Lab right now" (#664 Phase 4, frontend half): the public view
 * of the Arc-enrolled lab host, from `GET public/labs/estate`.
 *
 * EVERY STATE IS A SENTENCE. Loading, a failed read, a route that is not
 * published yet, a host that is not provisioned yet, and a live host are five
 * different facts, and each gets words a visitor can read (owner direction
 * 2026-09-28: no vendor, no setting, nothing an admin fixes). Nothing is
 * inferred from an absence. In particular `{ configured: false }` renders
 * the exact sentence "The lab host isn't available yet." and no field — a
 * card that showed "Unknown" for a status and "—" for a version would be
 * describing a host that does not exist.
 *
 * NOTHING HERE IS PRE-RENDERED WITH DATA. The estate arrives through
 * `usePublicData` in an effect, so the build and the first client render both
 * show the loading sentence. Every age is measured against the server's
 * `asOf` rather than the viewer's clock, so the render is pure and two
 * viewers reading the same snapshot see the same words.
 *
 * TWO TIMES, NAMED FOR WHAT THEY ARE (#1009). "Arc status since" is when
 * Arc's status last changed, which for a host connected without a break is
 * days ago; until #1009 it was labelled "Last heartbeat" and a healthy host
 * read as silent for days. "Job runner heartbeat" is the runner's own, and is
 * shown only while it is online.
 */
import React from 'react';
import { formatLocalDateTime } from '@/lib/cloudPricing';
import {
  agentWords,
  arcStatusWord,
  capacityWords,
  policyWords,
  runnerHeartbeatWords,
  sinceWords,
} from './labsWords';
import StatusCard, { MUTED } from './StatusCard';

export const NOT_PROVISIONED_SENTENCE = "The lab host isn't available yet.";
export const ESTATE_ROUTE_MISSING_SENTENCE = "The lab host's status isn't available right now.";
export const ESTATE_LOADING_SENTENCE = 'Reading the lab host status…';

/** The states with nothing to enumerate, first match wins (see CoderStatusCard). */
const NOTICES = Object.freeze([
  {
    when: (estate, loading) => loading && estate === undefined,
    text: () => ESTATE_LOADING_SENTENCE,
    muted: true,
  },
  { when: (estate) => estate === null, text: () => ESTATE_ROUTE_MISSING_SENTENCE, muted: true },
  { when: (estate) => !estate?.configured, text: () => NOT_PROVISIONED_SENTENCE },
]);

function Row({ label, value, testId }) {
  return (
    <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-3">
      <dt className={`text-xs sm:w-44 sm:shrink-0 ${MUTED}`}>{label}</dt>
      <dd className="text-sm text-ink" data-testid={testId}>
        {value}
      </dd>
    </div>
  );
}

/** "reachable, 1 of 5 workspaces running" / "unreachable" / "unavailable". */
function coderWords(coder) {
  if (!coder || typeof coder.reachable !== 'boolean') return 'unavailable';
  return coder.reachable ? `reachable, ${capacityWords(coder)}` : 'unreachable';
}

/** The configured host, every fact in words. */
function EstateFacts({ estate }) {
  const arc = estate.arc ?? {};
  // Ages are measured from the server's snapshot time, `asOf`, which is data,
  // not a clock: a render that read `Date.now()` would be impure, and the
  // snapshot is what the card is describing anyway — the sentence under the
  // list says when it was taken, and it is at most a minute old. An
  // unparseable `asOf` lets the helper fall back to now.
  const snapshotMs = Date.parse(estate.asOf);
  return (
    <>
      <dl className="flex flex-col gap-2" data-testid="estate-facts">
        <Row label="Azure Arc" value={arcStatusWord(arc.status)} testId="estate-arc-status" />
        <Row
          label="Arc status since"
          value={sinceWords(arc.statusSince, snapshotMs)}
          testId="estate-arc-since"
        />
        <Row label="Arc agent" value={arc.agentVersion || 'version unknown'} />
        <Row label="Operating system" value={arc.osName || 'unknown'} />
        <Row label="Policy" value={policyWords(estate.policy)} testId="estate-policy" />
        <Row label="Job runner" value={agentWords(estate.agent)} testId="estate-agent" />
        <Row
          label="Job runner heartbeat"
          value={runnerHeartbeatWords(estate.agent, snapshotMs)}
          testId="estate-runner-heartbeat"
        />
        <Row label="Coder" value={coderWords(estate.coder)} testId="estate-coder" />
      </dl>
      {estate.asOf ? (
        <p className={`mt-3 text-xs ${MUTED}`} data-testid="estate-as-of">
          As of {formatLocalDateTime(estate.asOf)}; the ages above are measured from that moment,
          and the reading is refreshed about once a minute.
        </p>
      ) : null}
    </>
  );
}

/** The card's fixed words and ids; the shell renders them around the body. */
const CARD = Object.freeze({
  id: 'estate',
  testId: 'labs-estate-card',
  title: 'The Hybrid Lab right now',
  intro:
    "This card shows what Azure Arc reports for the lab host right now: its connection, its Arc agent and its policy compliance, and whether the lab's job runner is answering.",
  errorText: "The lab host's status couldn't be loaded. Please try again later.",
  noticeTestId: 'estate-status',
  notices: NOTICES,
});

/**
 * @param {object} props
 * @param {object|null|undefined} props.estate `undefined` while nothing has
 *   arrived, `null` when the route answered 404, otherwise the body.
 * @param {boolean} props.loading
 * @param {Error|null} props.error
 */
export default function LabsEstateCard({ estate, loading, error }) {
  return (
    <StatusCard {...CARD} subject={estate} loading={loading} error={error}>
      {(body) => <EstateFacts estate={body} />}
    </StatusCard>
  );
}
