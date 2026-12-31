/**
 * The Integrations Hub's registry: every service, the group it sits under, and
 * the browser-side test that asks it whether it works.
 *
 * Moved unchanged out of pages/admin/IntegrationsPage.jsx (#570), which is now
 * only the tab bar. Every tab reads this one list, so the Overview grid, the
 * Services cards and the Keys tab's "used by" line cannot disagree about which
 * service owns which key. The Health page's probe registry reads it too
 * (pages/admin/health/probeRegistry.js), so a service tested here is a service
 * probed there, by the same function.
 *
 * ADR 0033 (Platform) added a card for every AI key that until then appeared
 * only as a loose key on the Keys tab — Gemini, Anthropic, OpenAI, NVIDIA,
 * ElevenLabs, Azure Speech, Firecrawl, Replicate (and Perplexity, until #1029
 * retired the key nothing read) — and one for the
 * Hybrid Lab's three values, each saying what the service is for, what it can
 * do, which hubs use it, which way data flows and what the key can reach.
 */

import React from 'react';
import {
  ArrowRightLeft,
  AudioLines,
  Award,
  BookOpen,
  Bot,
  CalendarSearch,
  CalendarSync,
  Cloud,
  CloudCog,
  Coins,
  FlaskConical,
  Globe,
  Image as ImageIcon,
  Link2,
  Mail,
  Mic,
  Network,
  NotebookPen,
  Podcast,
  Radio,
  ScanText,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { getJSON, postJSON } from '@/lib/api';
import { fetchCloudPricing } from '@/lib/publicApi';
import { DEFAULT_PRICING_REGION, describeAge, describeCounts } from '@/lib/cloudPricing';
import { countList, unwrapProxy } from '@/lib/proxyEnvelope';
import { extractProfiles } from '@/lib/linkie';
import { DEFAULT_SESSIONIZE_SPEAKER_ID } from '@/lib/adminSettings';
import { AGENT_KEY_TABS, agentKeyTab } from '@/components/admin/ai-engine/agentKeys';
import { navItemById } from '@/config/adminNav';
import { testAgentNotes } from './agentNotesTest';
import { testBee } from './beeTest';
import { testTailscale } from './tailscaleTest';
import { describeVisitorPlaces } from './visitorPlacesTest';

/**
 * The pages the Cloudflare and agent key cards name, from the nav registry.
 * The Page that administers the Cloudflare zone is Networking (#1951).
 */
const AGENTS_PAGE = navItemById('agents').label;
const CLOUDFLARE_PAGE = navItemById('networking').label;
/** The Page that works with the Linkie profile is Link hub (#1951). */
const LINK_HUB_PAGE = navItemById('link-hub').label;
const NETWORK_AGENT = agentKeyTab('claude-network').displayName;

// lucide-react v1.x dropped brand icons — inline YouTube glyph (same as SocialHubPage).
const Youtube = ({ className }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    focusable="false"
  >
    <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
  </svg>
);

// ── Service test runners ──────────────────────────────────────────────────────
// Each returns a human-readable success string or throws.

// EVERY ONE OF THESE MUST READ `ok`. The three REST proxies answer HTTP 200
// for every outcome, so `authedFetch` does not throw and a refused credential
// arrives as a resolved envelope. `testPubler` used to read
// `Array.isArray(accounts)` on that envelope — an object, never an array — so
// it computed zero and said "Connected:  0 social account(s)" for a 403.
// The button reported Connected while the timer beside it had been failing for
// hours. `unwrapProxy` throws instead, with the upstream's own sentence.

async function testPubler() {
  const body = unwrapProxy(
    await postJSON('publerProxy', { path: '/accounts', method: 'GET' }),
    'Publer'
  );
  const count = countList(body, 'accounts');
  return count === null ? 'Connected to Publer.' : `Connected:  ${count} social account(s).`;
}

async function testPlaud() {
  // Same path the Recording hub's Plaud tab uses — credentials stay server-side in mcpProxy.
  // mcpProxy answers `{ ok: false, error }` with HTTP 200 for a tool or upstream
  // refusal (lib/ai/mcp.js), so the envelope's `ok` is the verdict, as above.
  unwrapProxy(
    await postJSON('mcpProxy', {
      serverId: 'plaud',
      tool: 'list_files',
      arguments: { limit: 1 },
    }),
    'Plaud'
  );
  return 'Connected:  Plaud MCP responded.';
}

async function testSessionize(speakerId) {
  const id = speakerId || DEFAULT_SESSIONIZE_SPEAKER_ID;
  const res = await fetch(`https://sessionize.com/api/speaker/json/${id}`);
  if (!res.ok) throw new Error(`Sessionize HTTP ${res.status}`);
  const data = await res.json();
  return `Connected:  ${(data.events || []).length} event(s) for speaker ${id}.`;
}

async function testLinkie() {
  const res = await postJSON('linkieProxy', { path: '/pages', method: 'GET' });
  // `unwrapProxy` for the verdict, `extractProfiles` for the count. Linkie
  // answers `{ data: { pages: [...] } }` and `lib/linkie.js` already knows
  // that - counting it again here would be the second copy that drifts.
  unwrapProxy(res, 'Linkie');
  const pages = extractProfiles(res);
  return `Connected:  ${pages.length} page(s).`;
}

// The services whose credentials never reach a browser (#483). Each posts a NAME
// to `connectionProbe`, which builds the whole outbound call server-side; none
// of them names a URL, a path or a method, because the caller supplying one is
// the confused deputy `rest-proxy.js` spends its header on. The envelope is the
// proxies' own, so `unwrapProxy` reads a refusal here exactly as it does there.

async function testTelegram() {
  const body = unwrapProxy(await postJSON('connectionProbe', { probe: 'telegram' }), 'Telegram');
  // getMe answers `{ ok, result: { username, ... } }`. The username is the
  // useful half: it says WHICH bot the token belongs to, which is the question
  // an operator holding two tokens actually has.
  const username = body?.result?.username;
  return username ? `Connected:  @${username}.` : 'Connected to Telegram.';
}

/**
 * The Podbean card's Test: the `podbean` connection probe, which exchanges the
 * stored client ID and secret for a token on the server and reads the show.
 *
 * @returns {Promise<string>} "Connected:  <show title>." on success; throws
 *   with the probe's error otherwise, as every service test here does.
 */
async function testPodbean() {
  // The server exchanges the client ID and secret for a token and reads the
  // show with it (ADR 0029 §1c); neither the token nor the secret comes back.
  // The title says WHICH show the app is for, which is the question an
  // operator with more than one Podbean podcast actually has.
  const body = unwrapProxy(await postJSON('connectionProbe', { probe: 'podbean' }), 'Podbean');
  const title = body?.podcast?.title;
  return typeof title === 'string' && title.trim()
    ? `Connected:  ${title.trim()}.`
    : 'Connected to Podbean.';
}

async function testStreamYard() {
  const res = await getJSON('cms/streamyard/status');
  if (!res?.configured) {
    throw new Error('StreamYard On-Air is not configured: STREAMYARD_API_KEY is not set.');
  }
  const registrants = Number.isInteger(res.totalRegistrants) ? res.totalRegistrants : 0;
  const attended = Number.isInteger(res.totalAttended) ? res.totalAttended : 0;
  const channels = [
    res.newsletterConfigured ? 'newsletter sync ready' : 'newsletter key missing',
    res.telegramConfigured ? 'Telegram alerts ready' : 'Telegram not configured',
  ].join(', ');
  return `Connected:  ${registrants} registrant(s), ${attended} attended (${channels}).`;
}

async function testYouTube() {
  unwrapProxy(await postJSON('connectionProbe', { probe: 'youtube' }), 'YouTube');
  // No count: the probe asks for one result and discards it, so any number
  // here would describe the probe rather than the account. The quota cost is
  // said out loud because pressing this button spends it — about 100 of the
  // 10,000 units a day that Listen & Learn draws on for real episodes.
  return 'Connected:  the Data API answered. This check costs ~100 of 10,000 daily quota units.';
}

async function testResend() {
  // GET /domains, server-side. A sending-access-only key is refused here with
  // Resend's own sentence, which `unwrapProxy` surfaces, so a pass means the
  // key can manage contacts and broadcasts (ADR 0030).
  const body = unwrapProxy(await postJSON('connectionProbe', { probe: 'resend' }), 'Resend');
  const count = countList(body);
  if (count === null) return 'Connected to Resend.';
  // Zero is worth its own sentence: the key works, and nothing can be sent
  // until a domain is added and verified.
  return count === 0
    ? 'Connected, but no sending domain has been added to Resend yet.'
    : `Connected:  ${count} sending domain(s).`;
}

async function testQlty() {
  // GET https://api.qlty.sh/user, server-side. The envelope's `data` is Qlty's
  // user object; its login says whose token this is.
  const body = unwrapProxy(await postJSON('connectionProbe', { probe: 'qlty' }), 'Qlty');
  const login = body?.login;
  return typeof login === 'string' && login.trim()
    ? `Connected as ${login.trim()}.`
    : 'Connected to Qlty.';
}

/**
 * The Aikido card's Test: the `aikido` connection probe, which exchanges the
 * stored client ID and secret for a token on the server and reads the
 * workspace. Neither the token nor the secret comes back; the workspace's
 * name says which Aikido workspace the app belongs to.
 */
async function testAikido() {
  const body = unwrapProxy(await postJSON('connectionProbe', { probe: 'aikido' }), 'Aikido');
  const name = body?.name;
  return typeof name === 'string' && name.trim()
    ? `Connected:  ${name.trim()}.`
    : 'Connected to Aikido.';
}

async function testReplicate() {
  // GET /v1/account, server-side (ADR 0033): whose account the token is, with
  // no prediction started and nothing billed.
  const body = unwrapProxy(await postJSON('connectionProbe', { probe: 'replicate' }), 'Replicate');
  const who = body?.username;
  return typeof who === 'string' && who.trim()
    ? `Connected as ${who.trim()}.`
    : 'Connected to Replicate.';
}

async function testFirecrawl() {
  // GET /v2/team/credit-usage, server-side (ADR 0033): free, and the count
  // says how close the blog listings timer is to running dry. Version 2 of
  // Firecrawl's API names the field `remainingCredits`; version 1 called it
  // `remaining_credits` and stops answering on 2026-12-10 (#1848,
  // https://docs.firecrawl.dev/api-reference/endpoint/credit-usage).
  const body = unwrapProxy(await postJSON('connectionProbe', { probe: 'firecrawl' }), 'Firecrawl');
  const credits = body?.data?.remainingCredits;
  if (!Number.isFinite(credits)) return 'Connected to Firecrawl.';
  // Firecrawl's page does not say what a count below zero means, so the card
  // does not guess: it says the key works and that no usable count came
  // back. It read "-1 credits remaining" before (#2064).
  if (credits < 0) return 'Connected to Firecrawl, but no usable credit count came back.';
  return `Connected:  ${credits} credits remaining.`;
}

/**
 * The Cloudflare card's Test: the `cloudflare` connection probe, which reads
 * the site's zone on the server with the admin token (GET /zones/{zone}).
 * It changes nothing and costs nothing, and the zone's name and status say
 * the token reaches the right zone.
 *
 * @returns {Promise<string>} "Connected:  the zone <name> is <status>." on
 *   success; throws with the probe's sentence otherwise, as every service
 *   test here does.
 */
async function testCloudflare() {
  const body = unwrapProxy(
    await postJSON('connectionProbe', { probe: 'cloudflare' }),
    'Cloudflare'
  );
  // Cloudflare answers `{ success, result: { name, status, ... } }`; accept
  // the zone itself too, in case the probe hands back `result` alone.
  const zone = body?.result ?? body;
  const name = typeof zone?.name === 'string' ? zone.name.trim() : '';
  const status = typeof zone?.status === 'string' ? zone.status.trim() : '';
  if (name && status) return `Connected:  the zone ${name} is ${status}.`;
  return name ? `Connected:  the zone ${name}.` : 'Connected to Cloudflare.';
}

/**
 * The Community Days card's Test: the `communityDays` connection probe, which
 * reads one public event on the server with the stored key. The server's
 * sentences are complete and are shown as they are: "No key yet…" while the
 * key has not been pasted, and one each for a key that was not accepted, API
 * access that is not approved yet, and too many requests.
 *
 * @returns {Promise<string>} "Connected:  …" on success; throws with the
 *   probe's sentence otherwise, as every service test here does.
 */
async function testCommunityDays() {
  const body = unwrapProxy(
    await postJSON('connectionProbe', { probe: 'communityDays' }),
    'Community Days'
  );
  const total = body?.total;
  return Number.isInteger(total)
    ? `Connected:  the key works and API access is approved (${total} event(s) published there).`
    : 'Connected:  the key works and API access is approved.';
}

/**
 * The AI engine's own Test, by route: `testAiProvider` sends the one-word
 * prompt the portal button sends and the weekly probe repeats, and writes the
 * outcome onto the provider document. It answers `{ status, latencyMs, error }`
 * with HTTP 200 whatever the model said, so `status` is the verdict.
 */
const testAiProvider = (providerId, label) => async () => {
  const outcome = await postJSON('testAiProvider', { providerId });
  if (outcome?.status !== 'connected') {
    throw new Error(outcome?.error || `${label} did not answer the test prompt.`);
  }
  return Number.isFinite(outcome.latencyMs)
    ? `Connected:  answered in ${outcome.latencyMs} ms.`
    : `Connected to ${label}.`;
};

async function testElevenLabs() {
  // The Audio tab's status read (cms/podcast/elevenlabs): plan and credits,
  // no synthesis. `configured: false` and `subscriptionError` are both the
  // server's own sentences.
  const res = await getJSON('cms/podcast/elevenlabs');
  if (!res?.configured) {
    throw new Error(res?.reason || 'ElevenLabs is not configured: ELEVENLABS_API_KEY is not set');
  }
  if (res.subscriptionError) throw new Error(res.subscriptionError);
  const sub = res.subscription || {};
  const tier = typeof sub.tier === 'string' && sub.tier ? ` on the ${sub.tier} plan` : '';
  const credits =
    Number.isFinite(sub.creditsLeft) && Number.isFinite(sub.creditLimit)
      ? `, with ${sub.creditsLeft} of ${sub.creditLimit} credits left`
      : '';
  return `Connected${tier}${credits}.`;
}

/**
 * The status token's expiry, as a sentence to append, or an Error to throw
 * (#763): the token is made with a one-year lifetime and nothing renews it,
 * so the card is the reminder. `renewSoon` (inside the server's warning
 * window) turns the card critical with the renewal steps named; an unknown
 * expiry says why — the token lacks the `api_key:read` scope that lets it
 * read its own record (Coder answers that read 403, or 404 since v2.38), or
 * it is not set. A token without the scope still serves the card, so that
 * sentence stays healthy and names the fix: re-issue it with the scope.
 */
export function describeTokenExpiry(read) {
  const token = read?.token;
  if (!read?.configured || !token) return '';
  if (token.known) {
    const day = String(token.expiresAt).slice(0, 10);
    const left = `${token.daysLeft} day${token.daysLeft === 1 ? '' : 's'}`;
    if (token.renewSoon) {
      throw new Error(
        `Status token expires on ${day} (${left}). Renew it: the steps are in lab-host/README.md, under "The status token for the site".`
      );
    }
    return ` Status token expires on ${day} (${left}).`;
  }
  if (token.reason === 'refused') {
    throw new Error(
      'Coder refused the status token: it has expired or been revoked. Renew it: the steps are in lab-host/README.md, under "The status token for the site".'
    );
  }
  if (token.reason === 'scope') {
    return ` Status token expiry unknown: Coder will not show the token its own record without the ${token.scope} scope. Make the token again with ${token.scope} added, and the card will show its expiry. The steps are in lab-host/README.md, under "The status token for the site".`;
  }
  if (token.reason === 'unset') return ' No status token is set.';
  return '';
}

async function testHybridLab() {
  // The public labs card's own read (public/labs/coder-status), which the
  // server answers from CODER_URL and CODER_STATUS_TOKEN and caches.
  const res = await getJSON('public/labs/coder-status');
  if (!res?.configured) throw new Error('Coder is not configured: CODER_URL is not set');
  if (!res.reachable) throw new Error('Coder is configured but did not answer within 5 s.');
  const templates = Array.isArray(res.templates) ? res.templates.length : 0;
  const running = res.capacity?.running ?? 'unknown';
  const max = res.capacity?.max ?? 'unknown';
  const base = `Connected:  ${templates} template(s), ${running} of ${max} workspaces running.`;
  // The token's own expiry (cms/labs/coder-token, editor); a failed read
  // leaves the sentence as it was rather than hiding a working Coder.
  const expiry = await getJSON('cms/labs/coder-token').catch(() => null);
  return `${base}${describeTokenExpiry(expiry)}${await describeVisitorPlaces()}`;
}

/** Read the migration add-on's status through the site's own proxy; configured and reachable is a pass. */
async function testMigrationAddon() {
  // The pane page's own read (public/addons/migration/status), which the
  // server answers from ADDON_MIGRATION_URL and caches for a minute. The
  // body is a six-field projection; version and edition are what an
  // operator wants to read here.
  const res = await getJSON('public/addons/migration/status');
  if (!res?.configured) {
    throw new Error('The migration add-on is not configured: ADDON_MIGRATION_URL is not set.');
  }
  if (!res.reachable) {
    throw new Error(
      'The migration add-on is configured but did not answer its health read within 5 s.'
    );
  }
  return `Connected: version ${res.version ?? 'unknown'}, edition ${res.edition ?? 'unknown'}.`;
}

async function testCloudPricing() {
  // The public read the comparison page makes, for the default region, and
  // always FRESH: a diagnostic that could answer from the browser's copy would
  // report the cache as it was before "Refresh now" for fifteen minutes.
  const pricing = await fetchCloudPricing(DEFAULT_PRICING_REGION, { fresh: true });
  if (!pricing) throw new Error('The pricing route is missing (HTTP 404).');
  if (!pricing.refreshedAt) {
    // Not a credential failure, but the public page shows no prices until
    // the first refresh — which is the rejected light this card exists to show.
    throw new Error('No prices cached yet. Press Refresh now to fill the cache.');
  }
  const age = describeAge(pricing.ageMinutes) ?? 'an unknown time ago';
  const counts = describeCounts(pricing.counts);
  if (pricing.stale) {
    throw new Error(`Stale: last refreshed ${age} (${counts}). The daily refresh has missed.`);
  }
  return `Fresh: refreshed ${age} (${counts}).`;
}

// ── Groups and services ───────────────────────────────────────────────────────

/**
 * The groups everything on this page is sorted into — services AND the
 * credentials underneath them.
 *
 * ONE TAXONOMY, not two. The page used to show a flat list of service cards
 * and then a separate "Other credentials" bucket organised on different lines,
 * so Publer’s card and Publer’s keys could sit under different words. These
 * ids match `SECRET_SECTIONS` in `functions/src/lib/secret-catalog.js`, which
 * is what lets a group show its services and its loose keys together.
 *
 * `education` is the one id with no secrets behind it — those services are
 * public profiles with nothing to store — and the catalogue deliberately does
 * not declare it, because a section there with no secrets renders as an empty
 * heading and its own test refuses that.
 */
export const SERVICE_GROUPS = Object.freeze([
  {
    id: 'communication',
    title: 'Communication',
    blurb: 'Anything that speaks to an audience: posts, newsletters, links and alerts.',
  },
  {
    id: 'content',
    title: 'Content',
    blurb: 'Where episodes, videos and recordings are published and read from.',
  },
  {
    id: 'education',
    title: 'Education',
    blurb: 'The public profiles behind the certifications and Learn pages. Nothing to store here.',
  },
  {
    id: 'gen-ai',
    title: 'Gen AI',
    blurb:
      'Language models. The site tries them in order when something needs writing. Each row says what it is used for.',
  },
  {
    id: 'ai-services',
    title: 'AI services',
    blurb:
      'Each does one job: narration, cover images, or reading a web page well enough to sum it up.',
  },
  {
    id: 'cloud',
    title: 'Cloud',
    blurb: 'Public price lists for the cost comparison tools. None of these bills this site.',
  },
  {
    id: 'code-quality',
    title: 'Code quality',
    blurb: 'Read-only access to the repository’s scanner results, shown on the Health page.',
  },
  {
    id: 'platform',
    title: 'Site platform',
    blurb:
      'What the site itself runs on: the values it reads, and the sign-ins that reach its Azure estate. Each one says what changing it breaks.',
  },
  {
    id: 'labs',
    title: 'Hybrid Lab',
    blurb:
      'The browser workspaces learners open from the labs page, and the check that lets the Landing Zone Builder send the lab a job.',
  },
  {
    id: 'addons',
    title: 'Tool add-ons',
    blurb:
      'Independently built tools the site shows in a pane under Tools, each with its own status read.',
  },
]);

/** The sentence every key-based card shows about disconnecting (ADR 0033). */
export const DISCONNECT_NOTE =
  'This hub writes to Key Vault but cannot delete from it, so disconnecting a key-based service means pasting a replacement key, or revoking the key at the provider and leaving the light to show "Rejected".';

/** What a LLM provider card says the key can reach. */
const LLM_SECURITY_NOTE =
  'The key never reaches a browser: every call is made server-side through the AI router, and a rejected key is shown as "Error" on the Keys tab.';

/** The panel name of one agent key's box on the Agent keys card (IntegrationsServices draws it). */
export const agentKeyPanel = (id) => `agentKey:${id}`;

/**
 * Every service, and the credentials that belong to it.
 *
 * `secrets` names entries in the catalogue. A name that is not there renders
 * nothing — the catalogue is the source of truth for what exists.
 *
 * THREE FIELDS DRIVE THE CARD, and each may be absent for a reason:
 *
 *   `url`   Where this service lives, as specifically as possible: the page
 *           that holds the credential when there is one, and the owner’s own
 *           profile when there is not. EVERY service has one, and a test says
 *           so — a card with no key, no test and no link is a dead end.
 *   `test`  A GET that proves the credential works, or `null` where no cheap
 *           read exists. `null` is honest rather than lazy, and since ADR 0033
 *           it comes with `untestedReason` saying why, shown on the card: the
 *           education profiles are public HTML a browser cannot fetch from
 *           another origin; Azure Speech is unprovisioned on purpose.
 *
 *           NO BEAKER MEANS THE GLOBE HAS TO WORK HARDER. When a service holds
 *           credentials and offers no test, the only thing this page can do
 *           about a rejected light is send you where the credential is managed — so
 *           `url` must be that page, not the vendor’s front door. A test below
 *           holds it: such a service must point at a specific page rather
 *           than a bare host.
 *   `group` Which heading it sits under.
 *
 * FOUR MORE SAY WHAT THE SERVICE IS (ADR 0033 Platform), for a reader who has
 * never seen this repository: `capabilities` (what it can do here), `usedIn`
 * (which hubs call it), `dataDirection` (which way data flows) and
 * `securityNote` (what the key can reach and where it lives).
 *
 * Two optional fields put something the card can DO beneath the key lines,
 * and IntegrationsServices maps each to a component: `setting` for the one
 * service configured rather than credentialed (Sessionize’s speaker id), and
 * `action` for the one the site fills itself (the pricing cache’s Refresh
 * now). `reconnectHref` names the page holding a service's own sign-in flow
 * (Plaud's OAuth connect, in the Recording hub). `keyGroups` splits a card's
 * keys into titled boxes, each of which may name a `panel` drawn inside it:
 * the Hybrid Lab card's Coder box carries the lab host's automatic renewal
 * (CoderAutomation). `testedSecrets` names the keys a card's Test actually
 * reads, when that is fewer than all of them (the Cloudflare card's reads
 * only the admin token), so the Keys tab does not say the others are checked
 * by it. All are names, not components, so this file stays free
 * of React state and the registry test can read them as data.
 *
 * `cost` says what using the service costs, in words, on every card (owner
 * instruction 2026-11-22): a bill per call, a plan, a free allowance, or
 * nothing. It names the KIND of bill, never an amount the owner pays, because
 * the plan and its price are the owner's to keep and already have a home: the
 * subscriptions ledger on the Cost page (Cost → Services, ADR 0039).
 * `costOnLedger: true` marks a card whose bill is a subscription, and the card
 * then links that ledger after the sentence.
 *
 * DESCRIPTIONS ARE FOR SOMEONE WHO HAS NEVER SEEN THIS REPOSITORY. One line,
 * saying what the service is and what it does for the site. No issue numbers,
 * no function names, no file paths.
 */
export const SERVICES = Object.freeze([
  // ── Communication ────────────────────────────────────────────────────────
  {
    id: 'publer',
    group: 'communication',
    icon: Share2,
    name: 'Publer',
    description: 'Schedules and publishes posts to LinkedIn, X, Facebook, Instagram and YouTube.',
    url: 'https://app.publer.com/#/settings/access',
    test: testPubler,
    secrets: ['PUBLER-API-KEY', 'PUBLER-WORKSPACE-ID'],
    capabilities: ['List connected social accounts', 'Schedule and publish posts'],
    usedIn: ['Social hub', 'Platform settings (Social automation)'],
    cost: 'A subscription on the Publer account, billed by the month or the year.',
    costOnLedger: true,
    dataDirection: 'Outbound: captions and links for live content go to Publer.',
    securityNote:
      'Both values are read on the server only. Publer answers 403 for a wrong key and 401 for a wrong workspace id, and each has its own light.',
  },
  {
    id: 'resend',
    group: 'communication',
    icon: Mail,
    name: 'Resend',
    description: 'Holds the newsletter mailing list and sends the newsletter.',
    // Where the key is minted. It must be created with Full access.
    url: 'https://resend.com/api-keys',
    // Server-side: GET /domains, which a sending-only key cannot pass.
    test: testResend,
    secrets: ['RESEND-API-KEY'],
    capabilities: [
      'Manage contacts',
      'Create and send broadcasts',
      'Send the confirmation email',
      'Send the Speaking email intake receipt (when switched on)',
    ],
    usedIn: ['Newsletter hub', 'Speaking'],
    cost: 'Free up to 1,000 newsletter contacts. Above that, a monthly plan (USD 40 for 5,000 when the provider was chosen).',
    costOnLedger: true,
    dataDirection:
      "Outbound: subscriber addresses and issue HTML go to Resend, and, when Speaking receipts are on, a listed sender's address and a one-line receipt.",
    securityNote:
      'A Full access key, read on the server only; the test refuses a key minted with sending access alone.',
  },
  {
    id: 'linkie',
    group: 'communication',
    icon: Link2,
    name: 'Linkie',
    description: 'The link-in-bio page and the links on it.',
    url: 'https://app.linkie.bio',
    test: testLinkie,
    secrets: ['LINKIE-API-KEY'],
    capabilities: ['List pages', 'Add, reorder and remove links'],
    usedIn: [LINK_HUB_PAGE],
    cost: 'A plan on the Linkie account.',
    costOnLedger: true,
    dataDirection: 'Outbound: live page titles and URLs go to Linkie.',
    securityNote: 'Read on the server only, through the Linkie proxy.',
  },
  {
    id: 'telegram',
    group: 'communication',
    icon: Send,
    name: 'Telegram',
    description: 'Sends the approve-or-reject message when new content is ready.',
    // Where the token is minted and re-minted.
    url: 'https://t.me/BotFather',
    // getMe runs on the SERVER (#483), which is how the token is tested
    // without ever reaching a browser. It judges the token alone — getMe does
    // not read the chat id, so a live light here says nothing about it.
    test: testTelegram,
    secrets: ['TELEGRAM-BOT-TOKEN', 'TELEGRAM-CHAT-ID'],
    capabilities: ['Send review notices', 'Answer approve / reject replies', 'Alert on failures'],
    usedIn: ['Review queue', 'Health (alerts)', 'Forge Studio'],
    cost: 'Nothing: bot messages are free.',
    dataDirection: 'Two-way: notices go out; approve / reject commands come back on the webhook.',
    securityNote:
      'The token sits in the request path, so no probe ever quotes its URL; the chat id is never tested, only used.',
  },

  {
    id: 'outlook-calendar',
    group: 'communication',
    icon: CalendarSync,
    name: 'Outlook calendar',
    description:
      'Blocks time in your own Outlook for your talks, exams and dates, in a calendar named HCW.',
    // The page that connects it, chooses what goes out and disconnects it.
    url: 'https://hybridcloudworks.com/admin/calendar?tab=outside',
    test: null,
    untestedReason:
      'It is checked every 15 minutes while it is connected, and you get a message if Outlook signs it out. The Calendar page, under Your other calendars, says when it was last checked, and can check it now.',
    secrets: [],
    credentialNote:
      'There is no key to paste. You sign in at Microsoft yourself, and the sign-in renews itself.',
    capabilities: [
      'Make, move and remove its own blocks in the calendar named HCW',
      'Invite your work address to talks and exams, only if you switch that on',
    ],
    usedIn: ['Calendar (Your other calendars)'],
    cost: 'Nothing: writing to your own calendar is free.',
    dataDirection: 'Outbound: a short title and the time. Nothing on your other calendars is read.',
    securityNote:
      'The permission you give covers all your calendars; the site uses only the one named HCW. The sign-in is kept in the private database and never sent to a browser.',
  },

  // #2163: the shared secret an inbound mail service sends when it forwards a
  // speaking email. Not a vendor's key: the owner makes the value and types it
  // into two places, so nothing can test it but the mail service itself.
  {
    id: 'speaking-email-intake',
    group: 'communication',
    icon: Mail,
    name: 'Speaking email intake',
    description:
      'Takes in speaking emails your mail service forwards, from senders you list on Speaking → Settings.',
    // The page that manages it: the secret is pasted on the Keys tab, and the
    // senders it lets through are listed on Speaking → Settings.
    url: 'https://hybridcloudworks.com/admin/integrations?tab=keys',
    test: null,
    untestedReason:
      'Only the mail service that forwards the emails can prove the value matches. The Keys tab shows whether a value is stored; until one is, every forwarded email is refused automatically.',
    secrets: ['SPEAKING-INTAKE-SECRET'],
    credentialNote:
      'Not tested here (see above). Expires: never; nothing issues it. Replaced when you choose, in two places at once.',
    rotateNote:
      'Make a new random value (openssl rand -hex 32 in Git Bash), paste it here, then put the same value in the mail service’s x-hcw-intake-secret header. Emails are refused between the two steps.',
    capabilities: [
      'Create a hidden Idea talk from a listed sender’s email',
      'Mark a stored talk Accepted when the email says so',
    ],
    usedIn: ['Speaking'],
    cost: 'Nothing: it is a value you make. The mail service you choose may have its own plan.',
    dataDirection:
      'Inbound: the mail service posts each email (sender, subject, text) to the site. Nothing goes back, except the optional receipt sent through Resend.',
    securityNote:
      'Read on the server only and compared in constant time. Email from a sender who is not listed creates nothing and is never answered.',
  },

  // ── Content ──────────────────────────────────────────────────────────────
  {
    id: 'podbean',
    group: 'content',
    icon: Podcast,
    name: 'Podbean',
    description: 'Hosts the podcast and receives approved episodes.',
    // Where the developer app — and so the client ID and secret — is made.
    url: 'https://developers.podbean.com/',
    // Server-side (ADR 0029 §1c): one client-credentials token exchange, then
    // GET /v1/podcast with that token, so the test proves both values at once.
    test: testPodbean,
    secrets: ['PODBEAN-CLIENT-ID', 'PODBEAN-CLIENT-SECRET'],
    capabilities: ['Read the show', 'Publish an episode'],
    usedIn: ['Recording hub (Distribution)'],
    cost: 'A podcast hosting subscription on the Podbean account.',
    costOnLedger: true,
    dataDirection: 'Outbound: episode audio and show notes go to Podbean.',
    securityNote:
      'Read on the server only. The client ID is an identifier; the secret never leaves the server.',
  },
  {
    id: 'streamyard',
    // What this vendor is called on the Cost page's subscriptions ledger (serviceForVendor.js).
    ledgerVendors: ['StreamYard'],
    group: 'content',
    icon: Radio,
    name: 'StreamYard On-Air',
    description:
      'Webinar registrations, automatic newsletter double opt-in invites and Telegram attendance alerts.',
    url: 'https://streamyard.com/developer',
    test: testStreamYard,
    secrets: ['STREAMYARD-API-KEY'],
    action: 'streamyardOnAir',
    capabilities: [
      'Receive On-Air webinar registrants and attendance updates',
      'Send newsletter double opt-in confirmation emails to registrants',
      'Notify Telegram on new registrations and live or on-demand attendance',
    ],
    usedIn: ['Newsletter hub', 'Telegram Alerts', 'Public Webinar Registration'],
    cost: 'A subscription on the StreamYard account.',
    costOnLedger: true,
    dataDirection:
      'Two-way: webinar registrations come in from StreamYard or the site; confirmation emails and Telegram alerts go out.',
    securityNote:
      'Read on the server only. Authenticates inbound webhook relays in constant time and never exposes registrant emails in logs.',
  },
  {
    id: 'youtube',
    // What this vendor is called on the Cost page's subscriptions ledger (serviceForVendor.js).
    ledgerVendors: ['YouTube Data API'],
    group: 'content',
    icon: Youtube,
    name: 'YouTube',
    description: 'Finds the “watch next” videos shown beside each Listen & Learn episode.',
    url: 'https://console.cloud.google.com/apis/credentials',
    // Server-side (#483). COSTS ~100 OF 10,000 DAILY QUOTA UNITS per press,
    // because the Data API prices search.list per call — so this is a button
    // and must never become an automatic check.
    test: testYouTube,
    // So "Test all" on the Overview tab leaves it out: that button is one
    // press for every service, and this one spends quota each time. It is
    // still tested from its own card, where the cost is said beside the button.
    skipInTestAll: 'Costs ~100 of 10,000 daily YouTube quota units, so it is tested on its own.',
    secrets: ['YOUTUBE-API-KEY'],
    capabilities: ['Search for related videos'],
    usedIn: ['Listen & Learn'],
    cost: 'No money: the key has a free daily allowance of 10,000 units, and each lookup spends about 100.',
    dataDirection: 'Inbound: video titles and ids come from YouTube.',
    securityNote:
      'Read on the server only; the key travels in the query string, so no probe quotes its URL.',
  },
  {
    id: 'plaud',
    // What this vendor is called on the Cost page's subscriptions ledger (serviceForVendor.js).
    ledgerVendors: ['Plaud Embedded'],
    group: 'content',
    icon: Radio,
    name: 'Plaud',
    description:
      'Turns speech into text. Its recorder’s files become podcast episodes and audio classes, and it transcribes uploads and interviews.',
    url: 'https://app.plaud.ai',
    test: testPlaud,
    secrets: ['PLAUD-EMBEDDED-CLIENT-ID', 'PLAUD-EMBEDDED-API-KEY'],
    credentialNote:
      'Reading recordings from the recorder uses a separate sign-in that renews itself every 12 hours. To reconnect, open Recording hub, then Settings, and press Connect. The two values above are for turning uploaded audio and interviews into text.',
    // The one service with its own sign-in flow: Reconnect goes there.
    reconnectHref: '/admin/recording-hub?tab=settings',
    capabilities: [
      'List recordings',
      'Download audio',
      'Read a recording’s transcript and summary',
      'Transcribe an upload',
      'Transcribe an interview (up to 6 hours and 100 MB)',
    ],
    usedIn: ['Recording hub', 'Interviews'],
    cost: 'A plan on the Plaud account, separate from the recorder itself. Plaud publishes no price per minute the site can read, so the AI engine page shows its minutes and no dollars.',
    costOnLedger: true,
    dataDirection:
      'Inbound: recordings, transcripts and summaries come from Plaud. Outbound: uploads go to it for transcription, and it fetches one interview recording through a private link that stops working when the job ends, or after 6 hours at the latest.',
    securityNote:
      'The OAuth tokens live on the MCP server document and are never returned to a browser; the embedded key is read on the server only.',
  },
  {
    // ADR 0058. Its Page is the Bee view of Second Brain.
    id: 'bee',
    group: 'content',
    icon: AudioLines,
    name: 'Bee',
    description:
      'Your wearable recorder. Its voice notes come into the Second Brain Inbox, and its conversations wait there for you to keep or dismiss.',
    url: 'https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/runbooks/bee.md',
    // Server-side: asks Bee whether it accepts the token, and reads no note.
    test: testBee,
    secrets: ['BEE-API-TOKEN'],
    credentialNote:
      'You make the token by signing in with Bee’s own command-line tool; the guide has the lines. Expires: Bee does not say. The reminder here is set to 180 days, and you get one Telegram message if Bee stops accepting it sooner.',
    rotateNote:
      'Sign in again with Bee’s tool, paste the new token here, press Test, then remove the old sign-in in the Bee app.',
    capabilities: [
      'Save new voice notes in the Inbox, every 30 minutes',
      'Show conversations live, and save one when you press Keep',
      'Hold back a voice note with a name you listed',
    ],
    usedIn: ['Second Brain (Bee)', 'Health (Enhanced)'],
    cost: 'Nothing on Bee’s free plan, which keeps 14 days. Bee Pro is a subscription on your Bee account; nothing here needs it.',
    costOnLedger: true,
    dataDirection:
      'Inbound only: voice notes, and the conversations you keep. The site sends Bee nothing but the token.',
    securityNote:
      'This token is not read-only: it opens your whole Bee account, and Bee offers no narrower one. The site only reads with it, and a test fails if any other call is added. It never asks for photos, places, facts or briefs. The token is kept in Key Vault, is used on the server only and never reaches a browser.',
  },
  {
    id: 'sessionize',
    group: 'content',
    icon: Mic,
    name: 'Sessionize',
    description: 'The list of speaking events behind the Speaking Events page.',
    url: 'https://sessionize.com/app/speaker',
    test: (speakerId) => testSessionize(speakerId),
    secrets: [],
    // The one service configured rather than credentialed. Its setting is
    // rendered on this card because the setting IS its connection.
    setting: 'sessionizeSpeakerId',
    capabilities: ['Read the public speaker profile and its events'],
    usedIn: ['Speaking'],
    cost: 'Nothing for the site: it reads a public list without a key.',
    dataDirection: 'Inbound: a public JSON feed, read by the browser directly.',
    securityNote: 'No credential. The speaker id is public and stored in admin settings.',
  },
  {
    id: 'community-days',
    group: 'content',
    icon: CalendarSearch,
    name: 'Community Days',
    description:
      'A directory of community conferences. The site reads which events are taking talk proposals right now.',
    // The developers page, where the key is made and where its "Your keys"
    // tab shows when it expires.
    url: 'https://www.communitydays.org/developers',
    // Server-side: GET one public event with the stored key. Reads nothing
    // of the owner's and changes nothing.
    test: testCommunityDays,
    secrets: ['COMMUNITY-DAYS-API-KEY'],
    credentialNote:
      'Tested with the Test button, which reads one public event. Expires: Community Days says a key can expire but not after how long; the date is on the Your keys tab of its developers page, and the reminder here is set to 180 days until that date is known. The key cannot be made until Community Days has approved API access for the account.',
    rotateNote:
      'Make a new key on the Community Days developers page, paste it here, press Test, then delete the old key there the same day.',
    capabilities: [
      'Read the published events whose call for speakers is open',
      'Read your own talks as Community Days lists them',
    ],
    usedIn: ['Speaking (Events to apply to)'],
    cost: 'No charge is stated in the vendor’s documentation.',
    dataDirection:
      'Inbound only: public event listings and your talk titles come from Community Days. The site sends it nothing but the key.',
    securityNote:
      'This key is not read-only. The same key can create, change and delete your events, your speaker profile and your organization on Community Days, and the vendor offers no narrower key. The site only reads with it: its code makes two read calls and a test fails if any other is added. The key is kept in Key Vault, is read on the server only and never reaches a browser.',
  },

  // ── Education ────────────────────────────────────────────────────────────
  {
    id: 'credly',
    group: 'education',
    icon: Award,
    name: 'Credly',
    description: 'The badge wallet behind the certifications page.',
    url: 'https://www.credly.com/users/saul-patino/badges',
    test: null,
    untestedReason: 'A public profile page a browser cannot fetch from another origin.',
    secrets: [],
    usedIn: ['Certifications'],
    cost: 'Nothing: a public profile page, read without a key.',
    dataDirection: 'Inbound: badge images and links, copied by hand.',
  },
  {
    id: 'microsoft-learn',
    group: 'education',
    icon: BookOpen,
    name: 'Microsoft Learn',
    description: 'The certification transcript behind the Azure Learn pages.',
    url: 'https://learn.microsoft.com/en-us/users/saulpatinojr/transcript/d4993ir4gpz8g40',
    test: null,
    untestedReason: 'A public profile page a browser cannot fetch from another origin.',
    secrets: [],
    usedIn: ['Certifications'],
    cost: 'Nothing: a public profile page, read without a key.',
    dataDirection: 'Inbound: transcript entries, copied by hand.',
  },
  {
    id: 'aws-skill-builder',
    group: 'education',
    icon: Cloud,
    name: 'AWS Skill Builder',
    description: 'The certification badges behind the AWS Learn pages.',
    url: 'https://skillsprofile.skillbuilder.aws/user/saulpatino/certification-badges',
    test: null,
    untestedReason: 'A public profile page a browser cannot fetch from another origin.',
    secrets: [],
    usedIn: ['Certifications'],
    cost: 'Nothing: a public profile page, read without a key.',
    dataDirection: 'Inbound: badge images and links, copied by hand.',
  },
  {
    id: 'google-developer',
    group: 'education',
    icon: Globe,
    name: 'Google Developer',
    description: 'The developer profile behind the Google Cloud Learn pages.',
    url: 'https://developers.google.com/profile/u/105048864698113573023',
    test: null,
    untestedReason: 'A public profile page a browser cannot fetch from another origin.',
    secrets: [],
    usedIn: ['Certifications'],
    cost: 'Nothing: a public profile page, read without a key.',
    dataDirection: 'Inbound: profile badges, copied by hand.',
  },

  // ── Gen AI (ADR 0033) ────────────────────────────────────────────────────
  {
    id: 'gemini',
    group: 'gen-ai',
    icon: Sparkles,
    name: 'Google Gemini',
    description:
      'An extra model for writing. Nothing uses it by itself: it works only where you choose it on the AI engine page.',
    url: 'https://aistudio.google.com/app/apikey',
    test: testAiProvider('gemini', 'Gemini'),
    secrets: ['GEMINI-API-KEY'],
    capabilities: ['Write and answer in text', 'Read pictures'],
    usedIn: ['AI engine (the tasks you choose it for)'],
    dataDirection:
      'Outbound: the text or picture of a task you choose it for. Its Test and the weekly check send one word.',
    cost: 'Billed per token to the Google account: the tasks you choose it for, and a one-word check each week.',
    securityNote: LLM_SECURITY_NOTE,
  },
  {
    id: 'anthropic',
    // What this vendor is called on the Cost page's subscriptions ledger (serviceForVendor.js).
    ledgerVendors: ['Claude'],
    group: 'gen-ai',
    icon: Bot,
    name: 'Anthropic',
    description:
      'Claude: the first choice for writing, checking and web research. Microsoft Foundry is the backup for all but the web research and the Draft writer.',
    url: 'https://console.anthropic.com/settings/keys',
    // The Test is the API key's: the site holds that one and can ask.
    test: testAiProvider('anthropic', 'Anthropic'),
    secrets: ['ANTHROPIC-API-KEY'],
    // Two credentials from one vendor, so one card with a box each (owner
    // instruction 2026-11-22). The API key is the site's and is replaced on
    // the Keys tab. The Claude Code token is GitHub's alone: the site never
    // holds it, so its box lists it (stored where, cost, how to check and
    // replace it, when it expires) and has no key row and no test of its own.
    keyGroups: [
      { title: 'API key (the site writes with it)', secrets: ['ANTHROPIC-API-KEY'] },
      { title: 'Claude Code (answers @claude on GitHub)', panel: 'claudeCode' },
    ],
    capabilities: [
      'Draft, summarise and grade content (Claude Sonnet 5.6 for whole pieces, Haiku 5.5 for short jobs)',
      'Write a draft from a web page and your own answers and notes (Draft writer), with no backup',
      'Deep review, Source grounding and reference search: searches the web and opens the official pages itself, with no backup',
      'Write podcast and Listen & Learn scripts',
      'Answer the public “explain” buttons (OpenAI is the backup there)',
      // The server's notes route (owner decision 2026-12-24): the Claude API
      // first, Microsoft Foundry when it cannot serve, and nothing is saved.
      'Write short notes about a stored Doc vault file when the owner presses “Write notes with AI” (asked first; Microsoft Foundry is the backup)',
      'Answer @claude comments on GitHub (Claude Code)',
    ],
    usedIn: [
      'Forge Studio',
      'Drafts (Draft writer, Deep review)',
      'Review queue (inspector, Deep review, Source grounding)',
      'Listen & Learn (scripts)',
      'Recording hub (scripts)',
      'Doc vault (Write notes with AI)',
      'AI engine',
      'GitHub (@claude comments)',
    ],
    dataDirection:
      'Outbound: article text and prompts go to Anthropic; drafts come back. The Draft writer also sends the story answers you typed and the Second Brain notes you ticked for that draft. A Deep review or a Source grounding check sends a piece’s claims as web searches, and Anthropic opens the pages. When the owner presses “Write notes with AI” on a stored Doc vault file, the text or picture of that one private file goes to Anthropic and short notes come back. On GitHub, a run sends the repository’s code and the comment to Anthropic.',
    cost: 'The API key is billed per token against credit bought ahead on the Anthropic account, plus a charge for each web search; with no credit left, every call is refused. Type the balance on the Cost page’s AI tab to see what is left. Claude Code is separate: it uses the Claude subscription’s limits, with no bill per call.',
    costOnLedger: true,
    // The button below the boxes opens the Keys tab, which holds the API key
    // only. Said on the button and beside it, because it sits right under
    // the Claude Code box and read as if it replaced that token (owner’s
    // screenshot, 2026-11-22).
    rotateLabel: 'Rotate or replace the API key',
    rotateNote: 'For the API key only; the Claude Code token is replaced with the line in its box.',
    securityNote: `${LLM_SECURITY_NOTE} The Claude Code token is a separate credential held only by GitHub; this site cannot read or write it.`,
  },
  {
    id: 'openai',
    group: 'gen-ai',
    icon: Bot,
    name: 'OpenAI',
    description:
      'A later backup for writing, after Claude and Microsoft Foundry, and the backup for the public “explain” buttons.',
    url: 'https://platform.openai.com/api-keys',
    test: testAiProvider('openai', 'OpenAI'),
    secrets: ['OPENAI-API-KEY'],
    capabilities: [
      'Draft, summarise and grade content (backup)',
      'Answer the public “explain” buttons when Claude cannot',
    ],
    usedIn: ['Forge Studio', 'Review queue (inspector)', 'AI engine'],
    dataDirection: 'Outbound: article text and prompts go to OpenAI; drafts come back.',
    cost: 'Billed per token against prepaid credits on the OpenAI account; with no credits left, every call is refused.',
    securityNote: LLM_SECURITY_NOTE,
  },
  {
    id: 'nvidia',
    group: 'gen-ai',
    icon: Bot,
    name: 'NVIDIA API',
    description:
      'Free, rate-limited models: by default the backup writer for drafts, summaries and scripts.',
    url: 'https://build.nvidia.com/settings/api-keys',
    test: testAiProvider('nvidia', 'NVIDIA'),
    secrets: ['NVIDIA-API-KEY'],
    capabilities: ['Draft, summarise and grade content (backup)'],
    usedIn: ['Forge Studio', 'AI engine'],
    dataDirection: 'Outbound: article text and prompts go to NVIDIA; drafts come back.',
    cost: 'Free, with a limit on how many calls it takes per minute.',
    securityNote: `${LLM_SECURITY_NOTE} Locked off for the anonymous public explain routes.`,
  },
  {
    // The one language-model provider with no key (2026-11-22): the router
    // has called it since #849 and it had no card here, because every other
    // card arrived with a Key Vault secret and this one has none.
    id: 'foundry',
    group: 'gen-ai',
    icon: Cloud,
    name: 'Microsoft Foundry (Azure OpenAI)',
    description:
      'OpenAI models hosted in this site’s own Azure subscription. The backup when Claude cannot write or check, and the only one that answers questions in Second Brain or fills a form from a stored Doc vault document.',
    // The portal where the account and its model deployments are managed.
    url: 'https://ai.azure.com/',
    test: testAiProvider('foundry', 'Microsoft Foundry'),
    secrets: [],
    capabilities: [
      'Draft, summarise and grade content (the backup for Claude)',
      'Answer questions from private notes, with citations',
      // The server's scan route (2026-12-24): Foundry only, and a scan saves nothing.
      'Read a Doc vault document the owner adds to a form, and suggest values for the form’s fields',
      // The server's notes route (owner decision 2026-12-24): second, after the Claude API.
      'Write short notes about a stored Doc vault file when the Claude API cannot (the backup for “Write notes with AI”)',
    ],
    usedIn: ['Forge Studio', 'Second Brain (Ask)', 'Doc vault', 'AI engine'],
    dataDirection:
      'Outbound: article text, prompts, private note excerpts and the text or picture of one Doc vault document go to the model deployments in this Azure subscription; drafts, answers and suggested field values come back.',
    cost: 'Billed per token to the Azure subscription; the AI engine page shows what each call cost.',
    securityNote:
      'No key exists, so there is nothing to store, rotate or leak. The Function App signs in as itself (its managed identity) and holds one role on the account, set by Terraform. A refusal means a missing role, not a bad key.',
  },
  {
    // ADR 0052: a model on the owner's own computer, reached by a worker
    // there that asks the site for queued jobs. The site cannot reach that
    // computer, so there is no Test; the box below shows what the worker
    // last told the site, the engine per task, the token and the queue.
    id: 'agentic',
    group: 'gen-ai',
    icon: Bot,
    name: 'Agentic AI',
    description:
      'A model on the owner’s own computer. Tasks set to it are queued, and a worker program on that computer takes them, writes a draft and sends it back, often hours later.',
    url: 'https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/decisions/0052-agentic-ai-local-worker.md',
    test: null,
    untestedReason:
      'The site cannot reach the worker computer, so it cannot test it. Last seen in the box below is the check: it moves each time the worker asks for work.',
    secrets: [],
    keyGroups: [{ title: 'Worker computer, engine and queue', panel: 'agenticAi' }],
    capabilities: [
      'Write social caption drafts on the owner’s computer, queued until it is on',
      'Never fall back to a cloud model on its own; a person may press Run on cloud once',
    ],
    usedIn: ['Social hub (Compose)', 'Auto-posting when a blog post goes live (drafts only)'],
    dataDirection:
      'The worker computer calls the site: it takes a queued job (built only from text already live on the site) and sends back a draft. The site never calls out to it.',
    cost: 'Nothing per call: the model runs on the owner’s own computer. Asking for work uses a few Function runs and database requests.',
    securityNote:
      'The worker token is shown once when it is made and kept only as a SHA-256 hash in the site’s database, not in Key Vault. It reaches only the four worker routes, expires after 180 days and stops at once when revoked. The local model’s own key stays on the worker computer; the site never sees or stores it.',
  },

  // ── AI services (ADR 0033) ───────────────────────────────────────────────
  {
    id: 'elevenlabs',
    group: 'ai-services',
    icon: Volume2,
    name: 'ElevenLabs',
    description:
      'Reads podcast episodes, Listen & Learn classes and articles aloud, makes the intro music, and turns a YouTube source into text.',
    cost: 'A monthly plan with a credit allowance, which reading aloud and intro music spend; the Test shows how many credits are left. Turning a YouTube source into text is billed per hour of video.',
    costOnLedger: true,
    // Where a key is made and where its permissions are changed.
    url: 'https://elevenlabs.io/app/developers/api-keys',
    // The Audio tab's status read: plan and credits, no synthesis.
    test: testElevenLabs,
    secrets: ['ELEVENLABS-API-KEY'],
    capabilities: [
      'Text to speech for podcast episodes, Listen & Learn classes and articles',
      'Intro music of 3 to 10 seconds',
      'Speech to text for a YouTube source (up to 2 hours a video, 3 hours an episode)',
      'List voices',
      'Preview a voice',
    ],
    usedIn: [
      'Recording hub (Episodes)',
      'Listen & Learn',
      'Live pages (Audio)',
      'Platform settings (Audio)',
    ],
    dataDirection:
      'Outbound: episode scripts, the text of live articles, the description of the intro music (or a few seconds of your own music, when you ask for it to be described) and the address of a public YouTube video go to ElevenLabs; audio and transcripts come back.',
    securityNote:
      'Read on the server only. Create the key restricted to Text to Speech, Speech to Text (Access), Music (Access), User (Read) and Voices (Read), with a credit limit. Without Speech to Text only YouTube sources stop, and without Music only new intro music; the voices still work.',
  },
  {
    id: 'azure-speech',
    group: 'ai-services',
    icon: Volume2,
    name: 'Azure AI Speech',
    description: 'A spare narrator, ready in case the main one stops being available.',
    // The page that says where the key is read from in the portal; the portal
    // itself routes by fragment, which is a bare host to a reader of the URL.
    url: 'https://learn.microsoft.com/azure/ai-services/speech-service/overview#find-keys-and-endpoint',
    test: null,
    untestedReason:
      'Not set up on purpose: the key is deliberately unprovisioned until it is needed.',
    secrets: ['AZURE-SPEECH-KEY'],
    capabilities: ['Text to speech (standby)'],
    usedIn: [],
    cost: 'Nothing today: the spare narrator is not set up in Azure. If it is, Azure bills per character read.',
    dataDirection: 'None today.',
    securityNote: 'Read on the server only, once provisioned.',
  },
  {
    id: 'firecrawl',
    group: 'ai-services',
    icon: ScanText,
    name: 'Firecrawl',
    description:
      'Reads a web page and returns what is on it. The site uses it to find new articles on blog pages that have no feed.',
    url: 'https://www.firecrawl.dev/app/api-keys',
    test: testFirecrawl,
    secrets: ['FIRECRAWL-API-KEY'],
    capabilities: [
      'Read a blog listing page into a list of its articles',
      'Web reading tools for the AI engine’s assistant, when its tool server is switched on',
    ],
    // What calls it today (#1848): the blog listings timer, the "run intake"
    // button on the Blogs page, and the tool server on the AI engine page.
    // Nothing on New content or in the Review queue does, as this card said.
    usedIn: ['Blogs (blog listing sources)', 'AI engine (MCP servers)'],
    // The kind of bill only. It is a paid plan (owner, 2026-11-25), so the
    // plan and its price are the owner's, on the Cost page's ledger.
    cost: 'A paid plan that includes credits, and each page read spends one or more of them. The Test shows how many are left.',
    costOnLedger: true,
    dataDirection:
      'Outbound: the address of a public blog page goes to Firecrawl; the list of articles on it comes back.',
    securityNote:
      'Read on the server only, and sent only to Firecrawl’s own addresses. The test reads the credit balance and reads no page.',
  },
  {
    id: 'replicate',
    group: 'ai-services',
    icon: ImageIcon,
    name: 'Replicate',
    description:
      'Generates the cover image for a post. Without it, posts use a stock image instead.',
    url: 'https://replicate.com/account/api-tokens',
    test: testReplicate,
    secrets: ['REPLICATE-API-KEY'],
    // Two sign-ins from one vendor, so one card with a box each (the rule
    // the Anthropic card set, 2026-11-22). The MCP connection is the AI
    // Engine's own and is listed, not held as a key.
    keyGroups: [
      { title: 'API key (makes cover images)', secrets: ['REPLICATE-API-KEY'] },
      { title: 'MCP connection (tools for the AI engine’s assistant)', panel: 'replicateMcp' },
    ],
    rotateLabel: 'Rotate or replace the API key',
    rotateNote: 'For the API key only; the MCP connection is reconnected on the AI engine page.',
    capabilities: ['Run an image model for a cover'],
    usedIn: ['Image prompts', 'Image gallery', 'Editor (AI cover)'],
    cost: 'Billed per image made to the Replicate account. The Test reads the account and makes nothing.',
    dataDirection:
      'Outbound: a prompt goes to Replicate; the image comes back and is stored in Blob.',
    securityNote: 'Read on the server only. The test reads the account and starts no prediction.',
  },

  // ── Cloud ────────────────────────────────────────────────────────────────
  {
    id: 'cloud-pricing',
    group: 'cloud',
    icon: Coins,
    name: 'Cloud pricing cache',
    description:
      'The daily snapshot of AWS, Azure and Google Cloud list prices behind the public pricing comparison page.',
    // Where the cache is shown, since nothing else "lives" anywhere: the keys
    // below are minted at each provider and the Keys tab links there.
    url: 'https://hybridcloudworks.com/tools/comparison',
    // Reads what the public page reads and judges its age, not a credential.
    test: testCloudPricing,
    // The two provider keys the refresh spends. Azure's price list needs none.
    secrets: ['AWS-ACCESS-KEY-ID', 'AWS-SECRET-ACCESS-KEY', 'GCP-BILLING-API-KEY'],
    // The one service the site fills itself, so the card carries the button
    // that fills it (CloudPricingRefresh), the way Sessionize carries its id.
    action: 'refreshCloudPricing',
    capabilities: ['Read three public price lists', 'Refresh the cached comparison'],
    usedIn: ['Public pricing comparison'],
    cost: 'Nothing: these are public price lists, and none of them bills this site for reading it.',
    dataDirection: 'Inbound: list prices come from the providers; nothing of ours goes out.',
    securityNote: 'Read on the server only. Scope the AWS policy to pricing:GetProducts.',
  },

  // ── Code quality ─────────────────────────────────────────────────────────
  {
    id: 'qlty',
    group: 'code-quality',
    icon: ShieldCheck,
    name: 'Qlty',
    description:
      'Scans the repository for maintainability and security issues. Its grades feed the Health page.',
    // Where the access token is minted.
    url: 'https://qlty.sh/user/settings/tokens',
    // Server-side: GET /user with the stored token, which never reaches a browser.
    test: testQlty,
    secrets: ['QLTY-API-TOKEN'],
    capabilities: ['Read grades and open findings'],
    usedIn: ['Health (Code and security)'],
    cost: 'A plan on the Qlty account.',
    costOnLedger: true,
    dataDirection: 'Inbound: findings come from Qlty; nothing goes out.',
    securityNote: 'A personal token read on the server only.',
  },
  {
    id: 'aikido',
    group: 'code-quality',
    icon: ShieldCheck,
    name: 'Aikido',
    description:
      'Scans the code, dependencies, containers and cloud setup for security problems. Its open findings feed the Health page.',
    // Where the private API app (client ID and secret) is made.
    url: 'https://app.aikido.dev/settings/integrations/api/aikido/rest',
    // Server-side: the client ID and secret are exchanged for a one-hour token,
    // then GET /workspace. Neither reaches a browser.
    test: testAikido,
    secrets: ['AIKIDO-CLIENT-ID', 'AIKIDO-CLIENT-SECRET'],
    capabilities: ['Read open security findings and the workspace name'],
    usedIn: ['Health (Security findings)', 'Dashboard (waiting on you)', 'Telegram alerts'],
    cost: 'A plan on the Aikido account.',
    costOnLedger: true,
    dataDirection: 'Inbound: findings come from Aikido; nothing goes out.',
    securityNote:
      'One read-only API app (scopes issues:read and basics:read), held in Key Vault and used only by the server.',
  },
  {
    // Listed, not held (2026-11-22): the key is GitHub's alone. Until now
    // it showed only on the Credentials tab.
    id: 'copilot-review',
    // What this vendor is called on the Cost page's subscriptions ledger (serviceForVendor.js).
    ledgerVendors: ['GitHub Copilot'],
    group: 'code-quality',
    icon: ShieldCheck,
    name: 'GitHub Copilot code review',
    description:
      'Reviews every pull request. A small GitHub App lets it read the repository’s CI results and security alerts while it does.',
    url: 'https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/runbooks/copilot-code-review-mcp.md',
    test: null,
    untestedReason:
      'The site does not hold this key, so it cannot test it. A Copilot review on a pull request is the test.',
    secrets: [],
    keyGroups: [{ title: 'Review App key (held by GitHub)', panel: 'copilotReview' }],
    capabilities: ['Read CI results, code scanning and dependency alerts during a review'],
    usedIn: ['GitHub (pull request reviews)'],
    dataDirection:
      'Inside GitHub: the App reads this repository’s results for Copilot. Nothing comes to this site.',
    cost: 'Nothing for the key. Copilot code review comes with the GitHub Copilot subscription.',
    costOnLedger: true,
    securityNote:
      'Read-only, this repository only, and held only by GitHub. This site cannot read or write it.',
  },

  // ── Site platform ────────────────────────────────────────────────────────
  {
    // Listed, not held (2026-11-24): two sign-ins to the Azure estate that
    // showed only on the Credentials tab. No Microsoft card fitted them: the
    // Foundry card is one language model and says it has no key, Azure AI
    // Speech is a spare narrator, Microsoft Learn is a public profile. So the
    // platform itself gets a card, and later Azure sign-ins join it as boxes.
    id: 'azure',
    group: 'platform',
    icon: Cloud,
    name: 'Microsoft Azure and Entra ID',
    description:
      'The cloud the site runs in and the directory that holds its sign-ins. This card lists the sign-ins to it that this site does not hold: the read-only access given to Muse, and the one Terraform runs with.',
    // The runbook for the one stored secret here: what it reads, how to
    // rotate it and how to take it away.
    url: 'https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/runbooks/muse-azure-reader.md',
    test: null,
    untestedReason:
      'The site holds neither sign-in, so it cannot test them. Each box below says how to check its own.',
    secrets: [],
    keyGroups: [
      { title: 'Muse reader secret (read-only access for Muse)', panel: 'museReader' },
      { title: 'Terraform run identity (no stored secret)', panel: 'terraformRunIdentity' },
    ],
    capabilities: [
      'Let Muse read logs, alert rules, costs and resource health',
      'Let Terraform build the Azure resources and manage Muse’s app registration',
    ],
    usedIn: ['Muse (Koda’s alert investigations)', 'HCP Terraform (workspace hcw-azure)'],
    dataDirection:
      'Outbound to Muse: what it reads in Azure (logs can include visitor IP addresses) leaves the estate. Nothing comes to this site.',
    cost: 'Nothing for either sign-in: a directory entry and Reader grants are not billed. The Azure resources themselves are on the Cost page.',
    securityNote:
      'Muse’s secret: built-in Reader on the application, management and connectivity subscriptions; no change of any kind, and no Key Vault secret values, stored files or database documents. Terraform’s identity: the Azure resources it manages, plus the Microsoft Graph permission Application.ReadWrite.OwnedBy, which creates app registrations and changes only the ones it owns. This site can read or write neither.',
  },

  {
    // Listed, not held: the agent keys this site makes itself, one box per
    // key (ai-engine/agentKeys.js). The site keeps a hash of each, never the
    // key, so there is nothing to paste here and nothing to read back. Each
    // key's tab is on the Agents page (#1905).
    id: 'agent-keys',
    group: 'platform',
    icon: Bot,
    name: 'Agent keys (issued by this site)',
    description: `Keys this site makes for outside agents to call it, among them Claude Publisher, which creates drafts, and ${NETWORK_AGENT}, which looks after the Cloudflare zone. Each key has its own record, switches, tab and audit trail.`,
    url: 'https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/runbooks/agent-content-api.md',
    test: null,
    untestedReason: `The site keeps only a fingerprint of each key, so it cannot test one. Each key’s tab on the ${AGENTS_PAGE} page shows whether it is active and when it was last used.`,
    secrets: [],
    keyGroups: AGENT_KEY_TABS.map((agent) => ({
      title: `${agent.displayName} key (made on its ${AGENTS_PAGE} tab)`,
      panel: agentKeyPanel(agent.id),
    })),
    capabilities: [
      'Let an agent read, create and edit drafts and send them to review',
      'Let an agent reach the admin routes its own switches open, never deleting or reading a secret',
      'Let an agent put blog posts on the content calendar and publish them, only while its key has the two switches for that on (off for every key until the owner turns them on, ADR 0050)',
    ],
    usedIn: [
      `${AGENTS_PAGE} (one tab per key)`,
      'Drafts',
      CLOUDFLARE_PAGE,
      'The admin sections each key’s switches open',
    ],
    dataDirection:
      'Inbound: whoever holds a key calls this site with it. Nothing is sent out, and the key never leaves the tab that shows it once.',
    cost: 'Nothing: the site makes these keys itself, and no outside service bills for them.',
    securityNote:
      'Each key is shown once when it is made and kept only as a SHA-256 hash in the site’s database. Each reaches only what its own switches allow: Claude Publisher’s key starts with only reading and writing drafts on, Claude Network Guy’s with only reading Cloudflare, Hermes’s with only reading and writing drafts, sending them to review and back, and reading published posts, and a revoked key is refused on its next request.',
  },

  {
    // One card for everything from Cloudflare (owner instruction 2026-11-22:
    // a vendor's credentials in one place), #1905. The admin token is the
    // site's and is tested; the origin secret, the analytics token and the
    // Turnstile secret were already Key Vault keys (Turnstile's moved here
    // from the Hybrid Lab card). The zone is administered on the Networking
    // page and by Claude Network Guy, both through the admin token.
    id: 'cloudflare',
    group: 'platform',
    icon: CloudCog,
    name: 'Cloudflare',
    description:
      'The network in front of the site: it answers for the site’s addresses (DNS), passes visitors on to the site, caches pages, and runs the human check on the lab.',
    // Where the admin token is made: an account-owned token, limited to the
    // one zone.
    url: 'https://developers.cloudflare.com/fundamentals/api/get-started/account-owned-tokens/',
    test: testCloudflare,
    secrets: [
      'CLOUDFLARE-ADMIN-TOKEN',
      'CF-ORIGIN-SECRET',
      'CLOUDFLARE-ANALYTICS-TOKEN',
      'TURNSTILE-SECRET-KEY',
    ],
    // The Test reads the zone with the admin token only; the other three are
    // checked where they are used (a public form, the monthly count, the lab).
    testedSecrets: ['CLOUDFLARE-ADMIN-TOKEN'],
    keyGroups: [
      {
        title: `Admin token (the ${CLOUDFLARE_PAGE} page, ${NETWORK_AGENT} and the daily rate limit check use it)`,
        secrets: ['CLOUDFLARE-ADMIN-TOKEN'],
      },
      {
        title: 'Origin secret (proves a visitor came through Cloudflare)',
        secrets: ['CF-ORIGIN-SECRET'],
      },
      {
        title: 'Analytics token (the monthly page-view count)',
        secrets: ['CLOUDFLARE-ANALYTICS-TOKEN'],
      },
      { title: 'Turnstile (the human check on the lab)', secrets: ['TURNSTILE-SECRET-KEY'] },
      // Listed, not held: only the daily DNS audit in GitHub reads it, so it
      // has no Key Vault key and the card's Test does not read it. Its box
      // says how it is tested, replaced and when it expires.
      {
        title: 'Audit-log token (held by GitHub, for the daily DNS check)',
        panel: 'cloudflareAuditLog',
      },
    ],
    capabilities: [
      'Read the zone’s settings, change one, and empty the cache',
      'Read, add and edit DNS records (never delete one)',
      'Read the rules, and replace the rules of a phase that is not locked',
      'Read the API rate limit rule once a day, for the Health page (the daily check, once it is switched on)',
      'Prove a visitor reached the site through Cloudflare',
      'Read the site’s monthly page-view count',
      'Verify the human check on the lab',
      'Read the account’s audit log once a day, from GitHub, to check every DNS change',
    ],
    usedIn: [
      CLOUDFLARE_PAGE,
      `${AGENTS_PAGE} (${NETWORK_AGENT})`,
      'Every public form (the origin check)',
      'The monthly page-view count (a timer)',
      'Labs',
      'Landing Zone Builder',
      'GitHub (the daily DNS check)',
    ],
    cost: 'Nothing today: the zone is on Cloudflare’s Free plan, and its API, the human check and the analytics read are free. A paid plan would be a subscription.',
    costOnLedger: true,
    rotateLabel: 'Rotate or replace a Cloudflare key',
    rotateNote:
      'Change the origin secret in Cloudflare at the same moment, or public forms are refused until both match.',
    dataDirection: `Both ways: the site reads the zone’s settings, records and rules and sends the changes an admin or ${NETWORK_AGENT} makes; a human-check token goes to Cloudflare to verify; the page-view count comes back once a month.`,
    securityNote:
      'The admin token is an account-owned token limited to two zones, the site’s and the lab’s, read on the server only and never sent to a browser. It can change settings, DNS records and rules, but no route deletes anything, and the records and rules that keep the site running are locked. The origin secret and the Turnstile secret go only to Cloudflare, and the analytics token can read page views and nothing else. The audit-log token is read-only (Account Settings Read on the one account) and held only by GitHub; this site cannot read or write it.',
  },

  // ── Hybrid Lab (ADR 0033) ────────────────────────────────────────────────
  {
    id: 'hybrid-lab',
    // What this vendor is called on the Cost page's subscriptions ledger (serviceForVendor.js).
    ledgerVendors: ['Coder'],
    group: 'labs',
    icon: FlaskConical,
    name: 'Hybrid Lab (Coder)',
    description:
      'The browser workspaces behind the labs page. The human check that lets a visitor send the lab a job is Cloudflare’s, and its key is on the Cloudflare card.',
    url: 'https://coder.com/docs',
    // The public labs card's own read, cached server-side.
    test: testHybridLab,
    // Coder's two values together, with what the lab host last reported
    // about renewing the status token (2026-10-08). The Turnstile key moved
    // to the Cloudflare card in #1905, so that vendor's keys are in one place.
    secrets: ['CODER-URL', 'CODER-STATUS-TOKEN', 'CODER-BROKER-TOKEN', 'CODER-BROKER-TOKEN-2'],
    keyGroups: [
      { title: 'Coder', secrets: ['CODER-URL', 'CODER-STATUS-TOKEN'], panel: 'coderAutomation' },
      {
        title: 'Visitor places (one Coder account and one token each)',
        secrets: ['CODER-BROKER-TOKEN', 'CODER-BROKER-TOKEN-2'],
      },
    ],
    capabilities: [
      'List lab templates',
      'Count running workspaces',
      'Make and delete a visitor’s lab, once visitor sessions are switched on',
    ],
    usedIn: ['Labs', 'Public labs page', 'Landing Zone Builder'],
    cost: 'No charge per use. The workspaces run on the lab host, which is rented from Hostinger.',
    costOnLedger: true,
    dataDirection:
      'Both ways: workspace status comes from Coder, the lab host hands over a renewed status token, and the site asks Coder to make and delete visitors’ labs.',
    securityNote:
      'The status token is read-only in Coder and never reaches a browser; a renewed one from the lab host is stored only after Coder shows it is a working, read-only key of the status user. The two visitor tokens can make, change and delete the labs of their own account and nothing else in Coder: no learner’s lab, no template and no setting.',
  },
  {
    // #2140: the private network the lab host joins so the estate's machines
    // reach each other without public ports. Two boxes: the read-only OAuth
    // client the site holds (Key Vault, tested here), and the lab host's own
    // join key, which only the lab host reads and so is listed, not held.
    id: 'tailscale',
    group: 'labs',
    icon: Network,
    name: 'Tailscale',
    description:
      'A private network (a "tailnet") that lets the estate’s own machines, starting with the lab host, reach each other without opening public ports. The site only reads it.',
    // Where the OAuth client (client ID and secret) is made.
    url: 'https://console.tailscale.com/admin/settings/trust-credentials',
    // Server-side: the pair is exchanged for a one-hour token, then the
    // device list is read. Neither reaches a browser.
    test: testTailscale,
    secrets: ['TAILSCALE-CLIENT-ID', 'TAILSCALE-CLIENT-SECRET'],
    keyGroups: [
      {
        title: 'OAuth client (the site reads the device list with it)',
        secrets: ['TAILSCALE-CLIENT-ID', 'TAILSCALE-CLIENT-SECRET'],
      },
      { title: 'Lab host join key (held by the lab host)', panel: 'tailscaleAuthKey' },
    ],
    capabilities: [
      'Count the private network’s devices and how many are connected',
      'Say whether the lab host is connected',
    ],
    usedIn: [
      'Integrations (this card’s Test)',
      'Health (Enhanced)',
      'Lab host (joins the network)',
    ],
    // The owner stated the plan on 2026-12-05 (#2140): the Free plan. The
    // card links the ledger so the row is kept there, as for Cloudflare.
    cost: 'Nothing today: the account is on Tailscale’s Free plan. A paid plan would be a subscription.',
    costOnLedger: true,
    dataDirection:
      'Inbound: the device list comes from Tailscale; only the count and the lab host’s state are kept, and nothing goes out.',
    securityNote:
      'The OAuth client has one read-only scope, devices:core:read: it can list devices and read one device, and cannot add, remove or change anything. It is held in Key Vault and used only by the server. The lab host’s join key never leaves the lab host.',
  },
  {
    // ADR 0057. Its Page is Agent Vault.
    id: 'agent-notes',
    group: 'labs',
    icon: NotebookPen,
    name: 'Agent Vault',
    description:
      'The Obsidian vault your two agents, Muse Koda and Claude Duet, share. Google Gemini can be let in to read it. It is served from the lab host, where a guard decides who may write where.',
    url: 'https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/lab-host/ansible/roles/agent_notes/README.md',
    // Server-side: reads the switches on the lab host and changes nothing.
    test: testAgentNotes,
    secrets: ['AGENT-NOTES-SITE-KEY'],
    keyGroups: [
      { title: 'This site’s key to the vault', secrets: ['AGENT-NOTES-SITE-KEY'] },
      {
        title: 'Keys the lab host holds (Koda’s, Claude’s, Gemini’s and the server’s)',
        panel: 'agentVaultKeys',
      },
    ],
    capabilities: [
      'Read the notes both agents share',
      'Write your own notes in From Owner',
      'Pause an agent, or stop its writing',
    ],
    usedIn: ['Agent vault page', 'Integrations (this card’s Test)', 'Health (AI)'],
    cost: 'Nothing extra: it runs on the rented lab host, and the notes sync through your own Obsidian plan.',
    dataDirection:
      'Both ways: notes are read live and never stored on the site; what you write goes into From Owner in the vault.',
    securityNote:
      'You make this key, and the lab host holds the same value. It cannot delete a note, change an agent’s own notes, or turn writing on while the lab host’s own setting is off. It is held in Key Vault and used only by the server. It does not expire; the reminder asks you to replace it every 180 days.',
  },
  {
    // Listed, not held (2026-11-22): the AI engine keeps this connection.
    // Until now it showed only on the Credentials tab.
    id: 'hostinger',
    group: 'labs',
    icon: Cloud,
    name: 'Hostinger',
    description:
      'The company the lab host is rented from. The AI engine’s assistant can use its tools through a connection it keeps itself.',
    url: 'https://www.hostinger.com/',
    test: null,
    untestedReason:
      'Its connection is tested on the AI engine page (MCP servers), not from this card.',
    secrets: [],
    keyGroups: [
      { title: 'MCP connection (tools for the AI engine’s assistant)', panel: 'hostingerMcp' },
    ],
    // What it costs first: the connection is free, the host it reaches is not.
    cost: 'Nothing for the connection. The lab host itself is rented from Hostinger.',
    costOnLedger: true,
    capabilities: ['Let the AI engine’s assistant use Hostinger’s tools'],
    usedIn: ['AI engine (MCP servers)'],
    dataDirection:
      'Outbound: the assistant’s tool calls go to Hostinger; the answers come back to the AI engine.',
    securityNote:
      'A sign-in the AI engine makes and renews, kept in the site’s database and never sent to a browser. Only a super admin can connect it.',
  },

  // ── Tool add-ons (ADR 0035) ─────────────────────────────────────────────
  {
    id: 'migration-addon',
    group: 'addons',
    icon: ArrowRightLeft,
    name: 'Migration add-on',
    description:
      'The Azure migration assessment shown in a pane on the Migration Hub: its own container on the lab host, read through the status proxy.',
    url: 'https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn/releases',
    // The pane page's own read, cached server-side.
    test: testMigrationAddon,
    // No site secret: the add-on's human-verification secret lives in the
    // lab host's Ansible vault (vault_addon_migration_turnstile_secret) and
    // is listed on Credentials, not here.
    secrets: [],
    capabilities: ['Read the add-on version and edition', 'Decide whether the pane opens'],
    usedIn: ['Tools (Migration Hub)'],
    cost: 'Nothing extra: it runs on the rented lab host with the other lab tools.',
    dataDirection:
      'Inbound only: the Function App reads the add-on’s health; the add-on holds no site credential and nothing goes out to it.',
    securityNote:
      'The address is a plain app setting (ADDON_MIGRATION_URL), public because it is the frame’s source and in the CSP. The browser never calls the add-on’s API; a visitor’s upload goes to the add-on inside the pane and is held in memory for at most two hours.',
  },
]);

/** A service by id, or undefined. Read by the Health probe registry. */
export const serviceById = (id) => SERVICES.find((service) => service.id === id);
