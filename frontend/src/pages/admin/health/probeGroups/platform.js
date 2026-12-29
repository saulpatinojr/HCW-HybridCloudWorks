/** The Platform hub's probes (ADR 0033 §1 Platform, §8): Cosmos, Blob, configuration, Key Vault, Qlty, Aikido, Cloudflare, pricing, the session. */
import {
  GALLERY,
  IDENTITY,
  KEYS,
  KODA,
  SETTINGS,
  fromService,
  liveProbe,
  result,
  sessionProbe,
  snapshotProbe,
} from '../probeKit';
import {
  RATE_LIMIT_RUNBOOK_URL,
  checkRateLimit,
} from '@/components/admin/cloudflare/rateLimitCheck';
import { tabHref as cloudflareTabHref } from '@/components/admin/cloudflare/tabs';
import { navItemById } from '@/config/adminNav';
import {
  evaluateContentAgent,
  evaluateCosmos,
  evaluateIdentitySession,
  evaluateNightlyExport,
  evaluateRegistrySession,
  evaluateRuntimeConfig,
  evaluateStorage,
} from '../probeEvaluators';
import { runBlob, runUnresolvedSecrets } from '../probeRunners';

/** The name of the Page that administers the Cloudflare zone, from the nav registry (Networking, #1951). */
const NETWORKING_PAGE = navItemById('networking').label;

/** The daily rate limit check's result stays evidence until two hours after the next run is due (#1918). */
export const RATE_LIMIT_FRESH_MS = 26 * 60 * 60 * 1000;

/**
 * A probe of this session's identity; its Test re-runs the page's identity
 * check. Its result is evidence for as long as the token it read: about
 * ninety minutes, the life of an Entra access token, not the day other
 * session checks keep (lib/status.js FRESHNESS_MS).
 */
const identityProbe = (entry) =>
  sessionProbe({
    hub: 'platform',
    href: IDENTITY,
    safe: true,
    freshForMs: 90 * 60 * 1000,
    run: (ctx) => ctx.actions.rerunIdentity(),
    ...entry,
  });

export const PLATFORM_PROBES = [
  snapshotProbe({
    id: 'cosmos',
    label: 'Cosmos DB',
    hub: 'platform',
    covers: 'Whether the database answers when the site asks how it is doing.',
    impact: 'Admin can’t read or save anything.',
    action: 'Check the Cosmos account and the Function App identity.',
    href: { to: '/admin/health?tab=overview', label: 'Overview' },
    evaluate: evaluateCosmos,
  }),
  liveProbe({
    id: 'blob',
    label: 'Blob storage',
    hub: 'platform',
    covers: 'One default cover fetched through /api/public/media.',
    impact: 'Covers and audio do not load on the public site.',
    action: 'Check the storage account and the media route.',
    href: SETTINGS('content'),
    run: runBlob,
  }),
  snapshotProbe({
    id: 'storage',
    label: 'Storage usage',
    hub: 'platform',
    covers: 'How many generated images the site keeps.',
    impact: 'Informational.',
    action: 'Archive from the Image gallery when it grows.',
    href: GALLERY,
    evaluate: evaluateStorage,
  }),
  snapshotProbe({
    id: 'runtime-config',
    label: 'Runtime configuration',
    hub: 'platform',
    covers: 'Whether the server could read all its keys from Key Vault.',
    impact: 'A key it can’t read turns a feature off without a message.',
    action: 'Add the key it names on Keys, or check who may read the vault, and its firewall.',
    href: KEYS,
    evaluate: evaluateRuntimeConfig,
  }),
  snapshotProbe({
    id: 'content-agent',
    label: 'Content agent (Koda)',
    hub: 'platform',
    covers:
      'Koda’s key and when it was last used, the switches that are off, and what it was refused in the last day. With no key, or a revoked one that nothing uses, this reads Unknown, because there is nothing to check.',
    impact:
      'Refusals mean Koda asked for something it may not have. If a revoked key is still used, an old copy is in use somewhere. Having no key is not a fault: Koda just can’t reach the site.',
    action:
      'Open Koda’s tab on the Agents page: rotate or revoke the key, turn a switch back on, or generate a key when Koda should reach the site again.',
    href: KODA,
    evaluate: evaluateContentAgent,
  }),
  snapshotProbe({
    id: 'nightly-export',
    label: 'Nightly export',
    hub: 'platform',
    covers:
      'Whether last night’s backup of the database finished, how old the newest one is, and whether everything you wrote is in it, your Second Brain included.',
    impact:
      'If a backup is missing or late, a restore would lose what was written since the last one. Anything it names as missing has no backup at all.',
    action:
      'Look at the failed platform jobs on Overview, then follow the Cosmos restore runbook (docs/runbooks/cosmos-restore.md).',
    href: { to: '/admin/health?tab=overview', label: 'Overview' },
    evaluate: evaluateNightlyExport,
  }),
  liveProbe({
    id: 'unresolved-secrets',
    label: 'Unresolved Key Vault references',
    hub: 'platform',
    covers: 'Keys the server could not read, by name.',
    impact: 'Each one is a service that is off without a message.',
    action: 'Seed the key on Keys.',
    href: KEYS,
    run: runUnresolvedSecrets,
  }),
  fromService('qlty', {
    hub: 'platform',
    covers: 'The Code and security tab.',
    impact: 'That tab says Qlty is not configured.',
    action: 'Rotate the token on Keys.',
  }),
  fromService('aikido', {
    hub: 'platform',
    covers: 'The Security findings tab.',
    impact: 'That tab says Aikido is not configured.',
    action: 'Replace the client ID and client secret on Keys.',
  }),
  // The admin token behind the Networking page and Claude Network Guy (#1905):
  // a read of the zone, which changes nothing and costs nothing.
  fromService('cloudflare', {
    hub: 'platform',
    covers: 'Whether the Cloudflare admin token can read the site’s zone.',
    impact: `The ${NETWORKING_PAGE} page and Claude Network Guy cannot read or change the zone. The site itself keeps running: visitors do not go through this token.`,
    action: 'Paste a new admin token on Keys, or check it is still limited to the right zone.',
  }),
  // #1909: the API rate limit rule lives only in Cloudflare, so this is what
  // notices it going. Same verdict as the Networking page's Overview, and as
  // the daily checkCloudflareRateLimit timer (#1918), which records its
  // answer here. A day and two hours of freshness, so the daily answer does
  // not turn stale minutes before the next run lands; a run missed by more
  // than that does.
  liveProbe({
    id: 'cloudflare-rate-limit',
    label: 'Cloudflare API rate limit',
    hub: 'platform',
    freshForMs: RATE_LIMIT_FRESH_MS,
    covers: `Whether the zone’s rate limiting phase (http_ratelimit) has a rule switched on, read through the ${NETWORKING_PAGE} page’s own route and, once the daily check is switched on, by the server every day. It changes nothing.`,
    impact:
      'With no rule on, one address can send the API as many requests as it likes. The site keeps running.',
    action: `Make the rule, or switch it back on, on the ${NETWORKING_PAGE} page’s Rules tab; Part 4 of the Cloudflare admin runbook has the values.`,
    href: { to: cloudflareTabHref('rules'), label: `${NETWORKING_PAGE} → Rules` },
    docs: { href: RATE_LIMIT_RUNBOOK_URL, label: 'Runbook, part 4' },
    run: async () => {
      const check = await checkRateLimit();
      return result(check.status, check.sentence);
    },
  }),
  fromService('cloud-pricing', {
    hub: 'platform',
    covers: 'The daily prices behind the public comparison page.',
    impact: 'The comparison shows old prices or none.',
    action: 'Press Refresh now on the Cloud pricing card; check the AWS and GCP keys.',
  }),
  identityProbe({
    id: 'identity-token',
    label: 'Session token',
    covers: 'Whether your sign-in carries what the server asks for.',
    impact: 'Every API call from this browser is refused.',
    action: 'Sign out and in; if it persists, check the app registrations on Identity.',
    evaluate: evaluateIdentitySession,
  }),
  identityProbe({
    id: 'admin-registry',
    label: 'Admin registry lookup',
    covers: 'Whether you are on the site’s list of admins.',
    impact: 'Saving is refused even though you are signed in.',
    action: 'Add yourself to the admin list again, or switch your entry back on.',
    evaluate: evaluateRegistrySession,
  }),
];
