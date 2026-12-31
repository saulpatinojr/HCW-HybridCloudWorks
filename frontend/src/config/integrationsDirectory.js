/**
 * integrationsDirectory.js — the Integrations directory, as configuration
 * (owner brief 2026-10-06, #919).
 *
 * The Services tab is operational: keys, lights, tests. The Directory tab is
 * descriptive: what each external service is, what it brings to this site,
 * where its documentation and official site are, and how to set it up here.
 * Both read the same service registry (components/admin/integrations/
 * serviceRegistry.jsx), so a service cannot be in one and not the other, and
 * the brand registry (components/admin/shared/IntegrationBadge.jsx) for the
 * official site and colour. This file adds only what neither holds: a
 * directory category, a one-line summary written for a reader rather than an
 * operator, what the service powers here, and a documentation link where
 * the publisher has one worth sending someone to.
 *
 * Adding a service to the directory is one row here and one in the service
 * registry; the tab itself never changes. The tests hold both registries to
 * each other, so a row with no service, or a service with no row, fails
 * the build rather than vanishing from the page.
 *
 * ADMIN ONLY, like everything that names a vendor (rule of 2026-09-28).
 */
import { BRANDS } from '@/components/admin/shared/IntegrationBadge';
import { serviceCardHref } from '@/lib/itemLinks';
import { SERVICES } from '@/components/admin/integrations/serviceRegistry';
import { serviceStatus } from '@/components/admin/integrations/integrationView';

/** The categories, in the order the filter shows them. Payments and CRM are held for later. */
export const DIRECTORY_CATEGORIES = Object.freeze([
  { id: 'communication', label: 'Communication' },
  { id: 'ai', label: 'AI' },
  { id: 'productivity', label: 'Productivity' },
  { id: 'education', label: 'Education' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'automation', label: 'Automation' },
  { id: 'cloud', label: 'Cloud services' },
  { id: 'payments', label: 'Payments' },
  { id: 'crm', label: 'CRM' },
]);

/**
 * One row per service: `id` is the service registry's; `category` one of
 * DIRECTORY_CATEGORIES; `summary` what the platform is; `powers` what it does
 * for this site; `docsUrl` the publisher's documentation, or null when there
 * is none worth a reader's time.
 */
export const DIRECTORY = Object.freeze([
  {
    id: 'telegram',
    category: 'communication',
    summary: 'Messaging and notification delivery.',
    powers:
      'Reminder and alert messages to the owner, and the approve / reject replies on new content.',
    docsUrl: 'https://core.telegram.org/bots/api',
  },
  {
    id: 'outlook-calendar',
    category: 'communication',
    summary: 'Your own calendar, at Microsoft.',
    powers:
      'The blocks for your talks, exams and dates on your own calendar, and the feed your work calendar can read.',
    docsUrl: 'https://learn.microsoft.com/graph/outlook-calendar-concept-overview',
  },
  {
    id: 'publer',
    category: 'communication',
    summary: 'Social media scheduling across networks.',
    powers: 'Autoposting when content goes live, and the social calendar.',
    docsUrl: null,
  },
  {
    id: 'resend',
    category: 'communication',
    summary: 'Transactional and newsletter email delivery.',
    powers:
      'The newsletter issues, the signup confirmations, and the Speaking email intake receipt when it is switched on.',
    docsUrl: 'https://resend.com/docs',
  },
  {
    id: 'speaking-email-intake',
    category: 'communication',
    summary: 'A shared secret your inbound mail service sends with each forwarded speaking email.',
    powers:
      'New speaking opportunities and acceptances, by email, from the senders listed on Speaking → Settings.',
    docsUrl: null,
  },
  {
    id: 'podbean',
    category: 'communication',
    summary: 'Podcast hosting and distribution.',
    powers: 'Publishing approved podcast episodes to the show feed.',
    docsUrl: 'https://developers.podbean.com/podbean-api-docs/',
  },
  {
    id: 'streamyard',
    category: 'communication',
    summary: 'Live streaming and On-Air webinars.',
    powers:
      'Webinar registrations, automatic newsletter double opt-in invites and Telegram attendance alerts.',
    docsUrl: 'https://streamyard.com/developer',
  },
  {
    id: 'youtube',
    category: 'communication',
    summary: 'Video hosting.',
    powers: 'The video listings the site reads and embeds.',
    docsUrl: 'https://developers.google.com/youtube/v3',
  },
  {
    id: 'linkie',
    category: 'productivity',
    summary: 'Link-in-bio profile pages.',
    powers: 'The Link hub, which keeps the public link pages current.',
    docsUrl: null,
  },
  {
    id: 'plaud',
    category: 'productivity',
    summary: 'Voice recorder with cloud transcripts and summaries.',
    powers:
      'Reading recordings, transcripts and summaries into the Recording hub, and turning uploads and interviews into text.',
    docsUrl: null,
  },
  {
    id: 'bee',
    category: 'productivity',
    summary: 'A small wearable that writes down what you say and what it hears.',
    powers:
      'The Bee view of Second Brain: your voice notes arrive in the Inbox, and conversations wait for you to keep or dismiss.',
    docsUrl: 'https://docs.bee.computer/docs/api',
  },
  {
    id: 'sessionize',
    category: 'productivity',
    summary: 'Speaker profiles and conference sessions.',
    powers: 'The Speaking page, read from the speaker profile.',
    docsUrl: null,
  },
  {
    id: 'community-days',
    category: 'productivity',
    summary: 'A directory of community conferences and their calls for speakers.',
    powers:
      'The Events to apply to tab of Speaking: events taking talk proposals now, with your status, costs, notes and a rough acceptance estimate.',
    docsUrl: 'https://api.communitydays.org/v1/fields.md',
  },
  {
    id: 'credly',
    category: 'education',
    summary: 'Digital credentials and badges.',
    powers: 'Verifying the certifications shown on the site.',
    docsUrl: null,
  },
  {
    id: 'microsoft-learn',
    category: 'education',
    summary: "Microsoft's training and certification catalogue.",
    powers: 'The Learn pages and the certification catalogue dates.',
    docsUrl: 'https://learn.microsoft.com/training/',
  },
  {
    id: 'aws-skill-builder',
    category: 'education',
    summary: "AWS's training and certification catalogue.",
    powers: 'The AWS entries on the Learn pages.',
    docsUrl: 'https://aws.amazon.com/training/',
  },
  {
    id: 'google-developer',
    category: 'education',
    summary: "Google's developer profiles and badges.",
    powers: 'The Google entries on the Learn pages.',
    docsUrl: 'https://developers.google.com/profile',
  },
  {
    id: 'gemini',
    category: 'ai',
    summary: "Google's language models.",
    powers: 'Only the tasks you choose it for on the AI engine page. Nothing uses it by itself.',
    docsUrl: 'https://ai.google.dev/gemini-api/docs',
  },
  {
    id: 'anthropic',
    category: 'ai',
    summary:
      'The Claude family of language models, and Claude Code, which works on the repositories.',
    powers:
      'The first choice for drafting, summarising and grading content, for the scripts of podcasts and classes, for the Draft writer (which has no backup), and for the checks that read official web pages (Deep review, Source grounding, reference search). Writing short notes about a stored Doc vault file when the owner presses “Write notes with AI”: Claude is asked first there, with Microsoft Foundry as the backup. Separately, answering @claude comments on GitHub in five repositories.',
    docsUrl: 'https://docs.anthropic.com',
  },
  {
    id: 'openai',
    category: 'ai',
    summary: 'The GPT family of language models.',
    powers:
      'A later backup for drafting, summarising and grading content, and the backup for the public “explain” buttons.',
    docsUrl: 'https://platform.openai.com/docs',
  },
  {
    id: 'nvidia',
    category: 'ai',
    summary: 'Hosted open models on the NVIDIA API catalogue.',
    powers: 'The backup for owner-triggered content features.',
    docsUrl: 'https://docs.api.nvidia.com',
  },
  {
    id: 'foundry',
    category: 'ai',
    summary: 'OpenAI models hosted in this site’s own Azure subscription, reached without a key.',
    powers:
      'The backup for drafting, summarising and grading content when Claude cannot. The only provider for two private jobs: answering questions from private notes in Second Brain, and reading a Doc vault document the owner adds to a form to suggest values for its fields. Also the backup for “Write notes with AI” on a stored Doc vault file, when the Claude API cannot serve.',
    docsUrl: 'https://learn.microsoft.com/azure/foundry/foundry-models/how-to/configure-entra-id',
  },
  {
    id: 'agentic',
    category: 'ai',
    summary:
      'A model on the owner’s own computer, taking queued jobs through a worker program there.',
    powers:
      'Social caption drafts, queued while the owner’s computer is off and written when it is on, never moved to a cloud model on their own.',
    docsUrl:
      'https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/decisions/0052-agentic-ai-local-worker.md',
  },
  {
    id: 'elevenlabs',
    category: 'ai',
    summary: 'Text-to-speech voices, short music, and speech to text.',
    powers:
      'The podcast voices, the Listen & Learn and article voices, the intro music, and the transcript of a YouTube video used as a source.',
    docsUrl: 'https://elevenlabs.io/docs',
  },
  {
    id: 'azure-speech',
    category: 'ai',
    summary: "Microsoft's speech service.",
    powers: 'Speech where the podcast pipeline asks for it.',
    docsUrl: 'https://learn.microsoft.com/azure/ai-services/speech-service/',
  },
  {
    id: 'firecrawl',
    category: 'ai',
    summary: 'A service that reads a web page and returns what is on it.',
    powers:
      'Finding new articles on blog listing pages, and web reading tools for the AI engine’s assistant.',
    docsUrl: 'https://docs.firecrawl.dev',
  },
  {
    id: 'replicate',
    category: 'ai',
    summary: 'Hosted image and media models.',
    powers: 'Cover images and manual image generation.',
    docsUrl: 'https://replicate.com/docs',
  },
  {
    id: 'cloud-pricing',
    category: 'cloud',
    summary: 'The public price lists of Azure, AWS and Google Cloud.',
    powers: 'The cost comparison tools.',
    docsUrl: null,
  },
  {
    id: 'qlty',
    category: 'analytics',
    summary: 'Code quality and coverage analysis.',
    powers: "The repository's scanner results on the Health page.",
    docsUrl: 'https://docs.qlty.sh',
  },
  {
    id: 'aikido',
    category: 'analytics',
    summary: 'Security scanning of the code, its dependencies, containers and cloud setup.',
    powers:
      "The Health page's Security findings tab, and the Dashboard and Telegram alert while critical, high or past-due findings are open.",
    docsUrl: 'https://apidocs.aikido.dev/reference/authorization',
  },
  {
    id: 'copilot-review',
    category: 'analytics',
    summary: 'GitHub Copilot’s automatic review of each pull request.',
    powers:
      'Review comments on pull requests, written with the repository’s CI results and security alerts in view.',
    docsUrl: 'https://docs.github.com/en/copilot/how-tos/use-copilot-agents/use-code-review',
  },
  {
    id: 'azure',
    category: 'cloud',
    summary: 'Microsoft’s cloud and its directory, Microsoft Entra ID, which holds the sign-ins.',
    powers:
      'Everything the site runs on. On this page: the read-only access Muse uses to look into alerts, and the sign-in Terraform builds the estate with.',
    docsUrl: 'https://learn.microsoft.com/azure/role-based-access-control/built-in-roles#reader',
  },
  {
    id: 'agent-keys',
    category: 'automation',
    summary: 'Keys this site issues to outside agents, one record and tab per key.',
    powers:
      'Agents that read and write drafts, and reach only the admin routes each key’s own switches open.',
    docsUrl:
      'https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/runbooks/agent-content-api.md',
  },
  {
    id: 'cloudflare',
    category: 'cloud',
    summary:
      'The network in front of the site: its DNS, its cache, its rules, and a human check for forms.',
    powers:
      'Every visit to the site and its addresses; the Networking page and Claude Network Guy, which administer the zone; the daily check that the API rate limit rule is on; the daily check of every DNS change, which runs in GitHub; the origin check on public forms; the human check on the lab; and the monthly page-view count.',
    docsUrl: 'https://developers.cloudflare.com/api/',
  },
  {
    id: 'hybrid-lab',
    category: 'cloud',
    summary: 'Browser workspaces on the lab host, behind a human check.',
    powers:
      'The labs learners open from the labs page, and the short labs for visitors once those are switched on.',
    docsUrl: 'https://coder.com/docs',
  },
  {
    id: 'tailscale',
    category: 'cloud',
    summary: 'A private network that joins your own machines without opening public ports.',
    powers:
      'The private network the lab host joins; the card reads how many devices are on it and whether the lab host is connected.',
    docsUrl: 'https://tailscale.com/docs/features/oauth-clients',
  },
  {
    id: 'agent-notes',
    category: 'cloud',
    summary: 'A shared notebook, an Obsidian vault served from the lab host, for your two agents.',
    powers:
      'The notes Muse Koda and Claude Duet keep for each other, which Google Gemini can be let in to read; the card checks that the site can reach them.',
    docsUrl:
      'https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/lab-host/ansible/roles/agent_notes/README.md',
  },
  {
    id: 'hostinger',
    category: 'cloud',
    summary: 'The hosting company the lab host is rented from.',
    powers: 'Tools the AI engine’s assistant can use on the hosting account.',
    docsUrl: null,
  },
  {
    id: 'migration-addon',
    category: 'cloud',
    summary: 'An Azure migration assessment tool shown in a pane.',
    powers: 'The Migration Hub under Tools.',
    docsUrl: 'https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn#readme',
  },
]);

/** The directory's rows merged with the service and brand registries. */
export function directoryEntries({
  directory = DIRECTORY,
  services = SERVICES,
  brands = BRANDS,
} = {}) {
  const byId = new Map(services.map((service) => [service.id, service]));
  return directory
    .map((row) => {
      const service = byId.get(row.id);
      if (!service) return null;
      const brand = brands[row.id] ?? null;
      const keyed = (service.secrets ?? []).length > 0;
      return {
        ...row,
        name: service.name,
        group: service.group,
        usedIn: service.usedIn ?? [],
        // The brand registry's site only. A service's own `url` is where an
        // operator sets it up, which for a composite card is this site or a
        // vendor's documentation, neither an "official site" (review of #922).
        siteUrl: brand?.site ?? null,
        keyed,
        // Where it is set up here: its own card on the Services tab (the tab
        // opened on its group, the card marked), with its lights and its test.
        setupHref: serviceCardHref(service),
      };
    })
    .filter(Boolean);
}

/**
 * The status key for one directory entry. The same verdict the Overview
 * computes, with one guard (review of #922): when the key status could not
 * be read, a keyed service with no test result is unknown, not connected —
 * without its lights there is nothing to say it is configured, and
 * serviceStatus would otherwise read an empty light list as "link-only".
 */
export function directoryStatus({ entry, card, result, secretsKnown }) {
  if (!card) return 'untested';
  if (!secretsKnown && entry.keyed && !result) return 'untested';
  return serviceStatus(card, result);
}

/** Entries with their status key, connection and category label attached. */
export function decorateEntries(entries, { serviceCards, results, secretsKnown }) {
  const cardById = new Map(serviceCards.map((card) => [card.id, card]));
  const labels = new Map(DIRECTORY_CATEGORIES.map((c) => [c.id, c.label]));
  return entries.map((entry) => {
    const statusKey = directoryStatus({
      entry,
      card: cardById.get(entry.id),
      result: results[entry.id],
      secretsKnown,
    });
    return {
      ...entry,
      statusKey,
      connection: connectionOf(statusKey),
      categoryLabel: labels.get(entry.category) ?? entry.category,
    };
  });
}

/** Whether a status key from integrationView.js reads as connected, not, or unknown. */
export function connectionOf(statusKey) {
  // `listed` (sign-ins the site lists and does not hold) is filed where it
  // was while it read as `link-only`: the filter has no fourth choice.
  if (statusKey === 'ok' || statusKey === 'link-only' || statusKey === 'listed') return 'connected';
  if (statusKey === 'broken' || statusKey === 'offline' || statusKey === 'not-configured') {
    return 'not-connected';
  }
  return 'unknown';
}
