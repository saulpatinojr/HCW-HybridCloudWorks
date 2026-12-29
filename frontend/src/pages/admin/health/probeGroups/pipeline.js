/** The Pipeline hub's probes (ADR 0033 §1 Platform, §8): feeds, inspection, scheduling, links, covers. */
import {
  ALERTS,
  GALLERY,
  LIVE_PAGES,
  QUEUE,
  liveProbe,
  sessionProbe,
  snapshotProbe,
} from '../probeKit';
import {
  evaluateLinkRot,
  evaluatePublishingFailures,
  evaluateQueueSla,
  evaluateScheduledPublishing,
  smokeEvaluator,
} from '../probeEvaluators';
import { runBrokenRelationships } from '../probeRunners';

/** A pipeline smoke test: it writes real data, so it runs from its own card only. */
const smokeProbe = (actionId, entry) =>
  sessionProbe({
    hub: 'pipeline',
    safe: false,
    evaluate: smokeEvaluator(actionId, 'Not run in this session.'),
    run: (ctx) => ctx.actions.runSmoke(actionId),
    ...entry,
  });

export const PIPELINE_PROBES = [
  smokeProbe('rss', {
    id: 'rss-fetch',
    label: 'RSS fetch job',
    covers: 'Reads every feed and adds what is new to the Review queue.',
    impact: 'Without it the Review queue stops receiving new items.',
    action:
      'Run it from the Pipeline Smoke Tests card below; a failed feed is named in the result.',
    href: QUEUE,
    costNote: 'It adds real items, so it runs only from its own button.',
  }),
  smokeProbe('inspect', {
    id: 'batch-inspect',
    label: 'Batch inspect job',
    covers: 'Has the AI check up to ten new items.',
    impact: 'Items reach review without a summary or details.',
    action: 'Run it below. If the AI refuses, the AI providers check shows it too.',
    href: QUEUE,
    costNote: 'It uses paid AI calls and changes the items.',
  }),
  smokeProbe('digest', {
    id: 'reviewer-digest',
    label: 'Reviewer digest',
    covers: 'Writes the daily summary of what waits for review and what is new in the feeds.',
    impact: 'The summary on Overview and on Telegram gets out of date.',
    action: 'Run it below. An index error means the Cosmos DB indexing policy needs a change.',
    href: ALERTS,
    costNote: 'Writes a digest document.',
  }),
  snapshotProbe({
    id: 'scheduled-publishing',
    label: 'Scheduled publishing',
    hub: 'pipeline',
    covers:
      'The scheduler that publishes what is due every 15 minutes, and the check on it every 6 hours.',
    impact: 'Scheduled items don’t go live on time.',
    action: 'Open Alerts for the failure; the Publish page lists what is due.',
    href: { to: '/admin/publish', label: 'Publish' },
    evaluate: evaluateScheduledPublishing,
  }),
  snapshotProbe({
    id: 'publishing-failures',
    label: 'Publishing failures',
    hub: 'pipeline',
    covers: 'Open scheduled_publish_failures alerts.',
    impact: 'Each one is a scheduled item that did not go live.',
    action: 'Resolve the alert once the item is republished.',
    href: ALERTS,
    evaluate: evaluatePublishingFailures,
  }),
  snapshotProbe({
    id: 'queue-sla',
    label: 'Review queue age',
    hub: 'pipeline',
    covers: 'Items waiting in review for more than 24 hours, and the oldest staged item.',
    impact: 'Items get old before anyone sees them.',
    action: 'Work the Review queue oldest first.',
    href: QUEUE,
    evaluate: evaluateQueueSla,
  }),
  snapshotProbe({
    id: 'link-rot',
    label: 'Live page links',
    hub: 'pipeline',
    covers: 'The weekly check for broken links on every live page.',
    impact: 'Visitors follow links to pages that are gone.',
    action: 'Fix or unpublish the broken pages listed in the detail.',
    href: LIVE_PAGES,
    evaluate: evaluateLinkRot,
  }),
  liveProbe({
    id: 'broken-relationships',
    label: 'Cover images of published items',
    hub: 'pipeline',
    covers: 'Whether the covers of the 20 newest published items open.',
    impact: 'Published pages show a broken image.',
    action: 'Regenerate or replace the cover from the Editor.',
    href: GALLERY,
    run: runBrokenRelationships,
  }),
];
