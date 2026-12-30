/**
 * The Admin portal's navigation registry (ADR 0033 §3).
 *
 * ONE list, read by the menu (AdminLayout), Home's "What each page is for"
 * and each page's header, so a group's name, an item's description and its
 * route are written once. A new user reads the description on hover in the
 * menu, under the page's own title, and on Home: the same sentence in all
 * three places.
 *
 * Groups answer the question a first-time user has at the menu, and each
 * holds the Pages of one task (regrouped by task on 2026-12-30; no Page's
 * route, id, label, icon or role changed, and no Blade was renamed):
 *
 *   Pipeline   the decisions on a piece: review it, edit it, publish it, see it live
 *   Enhanced   tools that turn published content into something more
 *   Creative   where new content and images are made: every way to start a piece
 *   Amplify    where finished content reaches an audience
 *   Spotlight  the author's own visibility: talks, credentials, programs
 *   AI         the agents that work for the owner, and the AI models behind the site
 *   Platform   how the system itself is configured and watched
 *
 * A Blade opens its default Page (the fifth column of GROUPS), not whichever
 * Page happens to be first in the list: Platform opens on Health. A Page that
 * moved to another Blade names the one it left (`was`), so the search still
 * finds it by the old Blade's name.
 *
 * Item order inside Pipeline is the order the work happens. No text tags
 * beside an item (#566): a badge is state, a tag naming the product behind a
 * page belongs on that page's header.
 *
 * THE LABEL IS THE ROUTE AND THE TITLE (AP-F13, #937). Each item's path is
 * `/admin/<slug of its label>` (`labelSlug` below; adminNav.test.js holds every
 * row to it), and PageHeader renders the label as the page's h1, so the menu
 * entry, the address bar and the heading cannot say three different things —
 * which they did: "Publish" opened /admin/published under the title "Publish",
 * "Review queue" opened /admin/queue under "Content queue". The old paths
 * redirect (config/adminRedirects.jsx), so nothing bookmarked or mailed broke.
 *
 * The registry is two tables — the groups, and the items with the group each
 * belongs to — joined once below. One row per entry, so adding a page is one
 * line and no group is a copy of another's shape.
 *
 * Every item also carries the lowest role it is shown to (`minRole`, AP-F4,
 * #928), so the sidebar, the drawer and the dashboard's Explore card filter
 * from the same answer: `visibleNavFor(role)`. The role is read from what the
 * server enforces, never chosen here; the table above ITEMS records where.
 */
import { ADMIN_ROLES } from '@/config/admin-v2';
import {
  AudioLines,
  Brain,
  BrainCircuit,
  Activity,
  Award,
  BadgeCheck,
  BookOpen,
  Bot,
  BotMessageSquare,
  Calendar,
  CloudCog,
  Code2,
  FilePen,
  FlaskConical,
  GraduationCap,
  Flame,
  Globe,
  Headphones,
  House,
  Image,
  Images,
  LayoutDashboard,
  LibraryBig,
  Link2,
  ListChecks,
  Mail,
  Megaphone,
  MessageSquareQuote,
  Mic,
  Newspaper,
  NotebookPen,
  Palette,
  PenLine,
  Plug,
  Presentation,
  Radio,
  SearchCheck,
  Server,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Star,
  Ticket,
  Vault,
  Wallet,
  Workflow,
  Zap,
} from 'lucide-react';

/**
 * `[id, label, description, icon, defaultPage]`, in menu order. A group is a
 * Blade in the owner's words; the icon is what the side bar shows for it, with
 * the label beneath. `defaultPage` is the id of the Page the Blade opens on
 * when it is pressed: the one used most, chosen here by name. A role that
 * cannot open it lands on the first Page it can (`landingItemFor`).
 */
const GROUPS = [
  ['home', 'Home', 'Where you are, what is waiting, and what to do next.', House, 'dashboard'],
  [
    'pipeline',
    'Pipeline',
    'Every piece of content moves through these stages, in this order, to a live page.',
    Workflow,
    'review-queue',
  ],
  [
    'enhanced',
    'Enhanced',
    'Tools that turn published content into something more: audio, labs, structured guides.',
    Sparkles,
    'listen-and-learn',
  ],
  ['creative', 'Creative', 'Where new content and images are made.', Palette, 'new-content'],
  [
    'amplify',
    'Amplify',
    'Where finished content reaches an audience: the calendar, the newsletter, social.',
    Megaphone,
    'calendar',
  ],
  [
    'spotlight',
    'Spotlight',
    'Your own visibility: the talks you give, the credentials you hold, the programs you pursue.',
    Star,
    'speaking',
  ],
  // Agent vault is what the owner looks at every day (ADR 0057); every other role lands on AI engine.
  [
    'ai',
    'AI',
    'The agents that work for you, and the AI models behind the site.',
    BrainCircuit,
    'agent-vault',
  ],
  // Health, not the settings index: the Blade opens on "is anything broken".
  [
    'platform',
    'Platform',
    'How the system itself is configured, connected and watched.',
    Server,
    'health',
  ],
];

/**
 * The role ladder: config/admin-v2.js's read-only mirror of the server's
 * `roles.js` — viewer 1, editor 2, publisher 3, super_admin 4 — which is also
 * the table `hasRole` in hooks/useAdminAuth.js compares against. An unknown
 * name is 0, below every real role, so it never satisfies a check; the
 * server's `roleLevel` does the same.
 */
const ROLE_LEVELS = Object.freeze(
  Object.fromEntries(Object.values(ADMIN_ROLES).map(({ name, level }) => [name, level]))
);

/** Canonical role names, lowest privilege first. */
export const ROLE_NAMES = Object.freeze(
  Object.values(ADMIN_ROLES)
    .slice()
    .sort((a, b) => a.level - b.level)
    .map((role) => role.name)
);

/** Hierarchy level for a role name, or 0 when the name is unknown or empty. */
export function roleLevel(role) {
  return ROLE_LEVELS[String(role || '').toLowerCase()] ?? 0;
}

/** Whether `actual` is `required` or outranks it. An unknown requirement is never met. */
export function satisfiesRole(actual, required) {
  const need = roleLevel(required);
  return need > 0 && roleLevel(actual) >= need;
}

/** The role name as the chrome prints it: `super_admin` reads "Super admin". */
export function roleLabel(role) {
  const name = String(role || '').toLowerCase();
  if (!ROLE_LEVELS[name]) return 'Unknown role';
  return name.charAt(0).toUpperCase() + name.slice(1).replace(/_/g, ' ');
}

/**
 * `[group, to, icon, label, description, extra]`, in the order each group
 * shows them. `extra` carries `minRole` (every row), `end` (exact match for
 * the dashboard route), `badgeKey` (which count the sidebar shows beside
 * the item) and `was` (the id of the Blade the Page was under before the
 * regrouping of 2026-12-30, kept so the search finds it by that name).
 *
 * `minRole` is the lowest role the menu shows the item to (AP-F4, #928): the
 * role the server's guard (`functions/src/lib/auth/require-role.js`) asks for
 * on the routes the page exists to call, so a viewer no longer learns a
 * page's role from its 403. A page a viewer can read is `viewer`; a page
 * whose purpose is a write carries the write's role even where its listing
 * happens to be readable lower down (the Publish page's snapshot is a viewer
 * read, but publishing is what the page is for). Actions above the page's
 * own role are gated where they sit (components/admin/RoleGate.jsx). Read
 * against functions/src on 2026-10-15; paths are under functions/src/lib:
 *
 *   Home               viewer     getAdminDashboardSnapshot, getDecisionCenter (admin-snapshots.js,
 *                                 decision-center.js); Recount is recalculateDashboardStats, editor, gated on the button
 *   New content        editor     generateArticleDraft (content/draft-from-url.js), createContentItem
 *                                 (cms/content-create.js), generatePreviewImages (manual-images/preview.js)
 *   Drafts             editor     cms/drafts (cms/drafts-handlers.js)
 *   Interviews         editor     cms/interviews and its upload, transcribe, draft and transcript routes
 *                                 (interviews/admin.js, upload.js, enqueue.js), updateContentItem and
 *                                 transitionContentStatus (cms/content-update.js); publishContent,
 *                                 unpublishContentToInspected and DELETE cms/interviews/{id}/audio are
 *                                 publisher, gated (ADR 0040)
 *   Review queue       editor     transitionContentStatus (cms/content-update.js) for approve and reject; the
 *                                 snapshot (getQueueSnapshot) is a viewer read; deleteRejectedContent
 *                                 (gallery-images.js) and deleteContentItem (content-workflow.js) are publisher, gated
 *   Editor             editor     cms/content (cms-content.js), saveEditorDraft (content-workflow/editor.js); the
 *                                 Archive board's Restore to live (archived → published, cms/content-update.js) and
 *                                 Delete permanently (deleteContentItem, content-workflow.js) are publisher, gated
 *   Publish            publisher  publishContent (cms/publish.js), unpublishContentToInspected (content-workflow.js),
 *                                 cms/content/slug (cms/set-slug.js), cms/content/rehost-images POST (cms/rehost-images.js)
 *   Live pages         editor     cms/content?public=true&sort=_ts (cms-content.js, lib/publicPieces.js); Archive (published → archived through
 *                                 transitionContentStatus, cms/content-update.js) is publisher, gated, so the Undo
 *                                 its toast offers reaches only the publisher who archived
 *   Listen & Learn     editor     cms/listen-and-learn (listen-and-learn/book-handlers.js); approving a chapter with
 *                                 publish is publisher (listen-and-learn/speech-handlers.js), gated
 *   Labs               editor     enqueueLabJob, cancelLabJob (labs.js), cms/labs/agents (labs/agent-registry.js); the
 *                                 live snapshot (getLabsSnapshot) is a viewer read
 *   Frameworks         editor     cms/content (cms-content.js), updateContentItem (cms/content-update.js)
 *   Coder Corner       editor     the same routes as Frameworks
 *   Forge Studio       editor     getForgeConfig (content/forge-studio/config.js), cms/forge/queue (…/queue.js),
 *                                 cms/forge/assist (…/workspace.js); cms/writing-guidelines is read by editor and
 *                                 changed by publisher (writing-guidelines/handlers.js)
 *   AI engine          editor     cms/config/{collection} (admin-integrations/config-collections.js), cms/ai-features,
 *                                 cms/ai-routing (admin-integrations/ai-features.js, ai-routing.js); the MCP OAuth
 *                                 routes are super_admin (ai/mcp-oauth-handlers.js); the agent key tabs moved to
 *                                 the Agents page (#1905); the Developer API tab reads cms/developer-api/keys at editor and its
 *                                 writes (make, rotate, re-scope, revoke) are super_admin
 *                                 (developer-api/admin-handlers.js, ADR 0042)
 *   Agent vault        super_admin cms/agent-notes and its note and switches routes (agent-notes/handlers.js, ADR 0057)
 *   Prompt library     editor     reads only: cms/image-prompts (cms/image-prompts/handlers.js), cms/style-packs
 *                                 (style-packs/handlers.js), getForgeConfig (content/forge-studio/config.js), cms/ai-routing
 *                                 (admin-integrations/ai-routing.js)
 *   Image prompts      editor     cms/image-prompts (cms/image-prompts/handlers.js)
 *   Image gallery      editor     cms/images (admin-integrations.js), cms/images/bulk (gallery-images.js); cms/images/recover is
 *                                 publisher (gallery/recover-old-files.js), gated
 *   Calendar           editor     cms/calendar (calendar.js); saveContentSchedule and unscheduleContent are publisher
 *                                 (content-workflow/schedule.js), gated
 *   Newsletter hub     editor     cms/newsletters (newsletter/admin-handlers.js); approve, test, cancel, reschedule and
 *                                 retry are publisher (newsletter/admin-handlers.js, newsletter/issue-actions.js), gated
 *   Social hub         editor     cms/social-posts (admin-crud/social-posts.js), publerProxy (integrations/rest-proxy.js)
 *   Link hub           editor     linkieProxy (integrations/rest-proxy.js), cms/content (cms-content.js).
 *                                 Named Linkie Hub until #1951: no Page is named for a vendor
 *   Recording hub      editor     cms/recordings (admin-integrations.js), cms/podcast/transcripts (podcast/handlers.js);
 *                                 the transcript review and the host publish retry are publisher (podcast/handlers.js), gated
 *   Speaking           editor     cms/speakerevents (admin-integrations.js), upsertSpeakerEvent (admin-identity/speaker-events.js),
 *                                 importSpeakerEventsIcs (admin-identity/speaker-event-import.js)
 *   Session catalog    super_admin cms/session-catalog (session-catalog/handlers.js), every route, reads included; never
 *                                 public (session-catalog/no-leak.test.js)
 *   Certifications     editor     cms/certifications (admin-crud/certifications.js), publishSnapshot (snapshots-publish.js)
 *   Cert tracker       super_admin cms/cert-tracker (cert-tracker/handlers.js), every route, reads included: the
 *                                 owner's own vouchers, deadlines and study (#2436); never public
 *                                 (cert-tracker/no-leak.test.js), and no agent key route
 *   Ambassador         editor     cms/ambassador/programs, applications, evidence (ambassador/handlers.js); deletes are publisher
 *   Platform settings  editor     cms/platform-settings/{setting} (platform-settings.js)
 *   Health             viewer     getOpsHealthSnapshot (ops-health.js), cms/health/probe-results (health/probe-results.js);
 *                                 updateWorkflowAlert is publisher (ops-health.js), gated
 *                                 cms/alerts/recent (alerts/handlers.js, editor) lists what was sent to
 *                                 Telegram; cms/alerts/resend is editor, gated
 *   Integrations       editor     connectionProbe (integrations/connection-probe.js), cms/integration-status
 *                                 (integrations/integration-status.js); the Keys tab's cms/secrets is super_admin (admin-secrets.js)
 *   Agents             editor     cms/agent-content/key (agent-content/admin-handlers.js), one tab per agent key; its
 *                                 writes (generate, switch, revoke) are super_admin, gated (ADR 0037, #1905)
 *   Networking         editor     cms/cloudflare/status, settings, dns, rulesets (cloudflare-http.js, #1905); every
 *                                 write (a setting, a purge, a DNS record, a rule phase) is super_admin, gated.
 *                                 Named Cloudflare until #1951: no Page is named for a vendor
 *   Cost               editor     cms/cost/summary, cms/cost/services, cms/cost/settings (cost/handlers.js, ADR 0039)
 *   Search insights    editor     cms/search-console and cms/search-console/run (search-console/handlers.js, #1612).
 *                                 Named Search Console until #1951, for the same reason
 *   Doc vault          publisher  cms/doc-vault (doc-vault/handlers.js), every route, reads included: the vault holds
 *                                 private letters and applications, so it is above the editor role (doc-vault/model.js)
 *   Events             super_admin cms/attend-events (attend-events/handlers.js), every route, reads included: the
 *                                 owner's own trips, costs and who pays (#2228); never public. Their Calendar items
 *                                 are shown to the owner only (calendar.js OWNER_ONLY_SOURCES)
 */
const ITEMS = [
  [
    'home',
    '/admin',
    LayoutDashboard,
    'Home',
    'What is waiting for you, where every article is, and how the site is doing.',
    { end: true, minRole: 'viewer' },
  ],

  // Creative: every way to start a piece, then what a piece is made with.
  // New content, Drafts and Interviews were under Pipeline until 2026-12-30.
  [
    'creative',
    '/admin/new-content',
    Zap,
    'New content',
    'Start something: import a URL or document, or draft from a source.',
    { minRole: 'editor', was: 'pipeline' },
  ],
  [
    'creative',
    '/admin/drafts',
    FilePen,
    'Drafts',
    'Your writing desk. Articles you are still writing, before anyone reviews them.',
    { minRole: 'editor', was: 'pipeline' },
  ],
  [
    'creative',
    '/admin/interviews',
    MessageSquareQuote,
    'Interviews',
    'Make an interview from a recording or a transcript: the site transcribes it, drafts the questions and answers, and you review and publish.',
    { minRole: 'editor', was: 'pipeline' },
  ],

  // Pipeline, in the order the work happens.
  [
    'pipeline',
    '/admin/review-queue',
    ListChecks,
    'Review queue',
    'Decide what happens to each new item: approve it for editing, send it back, or reject it.',
    { badgeKey: 'queue', minRole: 'editor' },
  ],
  [
    'pipeline',
    '/admin/editor',
    PenLine,
    'Editor',
    'Every article, before and after it goes live.',
    { badgeKey: 'editor', minRole: 'editor' },
  ],
  [
    'pipeline',
    '/admin/publish',
    Newspaper,
    'Publish',
    'Push finished content live, now or on a schedule, and see what went out.',
    { badgeKey: 'publish', minRole: 'publisher' },
  ],
  [
    'pipeline',
    '/admin/live-pages',
    Globe,
    'Live pages',
    'Every page visitors can open right now, with its URL, type and provider.',
    { badgeKey: 'live', minRole: 'editor' },
  ],

  // Enhanced
  [
    'enhanced',
    '/admin/listen-and-learn',
    Headphones,
    'Listen & Learn',
    'Turn study guides and articles into spoken chapters, organised as books and courses.',
    { minRole: 'editor' },
  ],
  [
    'enhanced',
    '/admin/labs',
    FlaskConical,
    'Labs',
    'Hands-on learning environments per provider, and the agent and desktop behind them.',
    { minRole: 'editor' },
  ],
  [
    'enhanced',
    '/admin/frameworks',
    BookOpen,
    'Frameworks',
    'Reference guides in the Well-Architected style, with their own review board.',
    { minRole: 'editor' },
  ],
  [
    'enhanced',
    '/admin/coder-corner',
    Code2,
    'Coder Corner',
    'Tutorials and code samples, with their own review board.',
    { minRole: 'editor' },
  ],

  // Creative again. Blogs takes in feeds, so it starts pieces; it was under Enhanced.
  [
    'creative',
    '/admin/blogs',
    Newspaper,
    'Blogs',
    'Review articles, manage blog sources, and choose fallback images for intake.',
    { minRole: 'editor', was: 'enhanced' },
  ],
  [
    'creative',
    '/admin/forge-studio',
    Flame,
    'Forge Studio',
    'Plan, draft and shape a piece with AI help, then send it for review.',
    { minRole: 'editor' },
  ],
  [
    'creative',
    '/admin/image-prompts',
    Image,
    'Image prompts',
    'Prompt sets that generate coordinated images on a shared theme.',
    { minRole: 'editor' },
  ],
  [
    'creative',
    '/admin/image-gallery',
    Images,
    'Image gallery',
    'Every image the site holds: generated, uploaded or imported, with where it is used.',
    { minRole: 'editor' },
  ],
  // The owner's own notes, last: the Blade opens on New content, not on a private tool.
  [
    'creative',
    '/admin/second-brain',
    Brain,
    'Second Brain',
    'Your private notes, connected content, projects, and research.',
    { minRole: 'editor', requiresBrain: true },
  ],
  [
    'creative',
    '/admin/bee',
    AudioLines,
    'Bee',
    'What your Bee recorded: voice notes to collect, and conversations to keep or dismiss. Private: not shown on the site.',
    { minRole: 'editor', requiresBrain: true },
  ],

  // Amplify
  [
    'amplify',
    '/admin/calendar',
    Calendar,
    'Calendar',
    'Everything with a date: articles, newsletters, posts, talks and deadlines.',
    { minRole: 'editor' },
  ],
  [
    'amplify',
    '/admin/newsletter-hub',
    Mail,
    'Newsletter hub',
    'Build, review, send and measure newsletter issues; manage who receives them.',
    { minRole: 'editor' },
  ],
  [
    'amplify',
    '/admin/social-hub',
    Share2,
    'Social hub',
    'Schedule live pages to LinkedIn, X and other networks through Publer.',
    { minRole: 'editor' },
  ],
  [
    'amplify',
    '/admin/link-hub',
    Link2,
    'Link hub',
    'The link-in-bio profile, run on Linkie: which pages it lists and how they perform.',
    { minRole: 'editor' },
  ],
  [
    'amplify',
    '/admin/recording-hub',
    Radio,
    'Recording hub',
    'Plaud recordings to transcripts to podcast episodes, and their distribution.',
    { minRole: 'editor' },
  ],

  // Spotlight
  [
    'spotlight',
    '/admin/speaking',
    Mic,
    'Speaking',
    'Your talks, from first idea to last slide, and which of them visitors see.',
    { minRole: 'editor' },
  ],
  [
    'spotlight',
    '/admin/session-catalog',
    Presentation,
    'Session catalog',
    'Your reusable talks, with every field a call for papers asks for, to copy into any form. Private: not shown on the site.',
    { minRole: 'super_admin' },
  ],
  // #2228: events the owner means to attend, beside the talks. The owner's alone.
  [
    'spotlight',
    '/admin/events',
    Ticket,
    'Events',
    'Events you want to attend: dates, links, deadlines, the trip, what it costs and who pays. Private: not shown on the site.',
    { minRole: 'super_admin' },
  ],
  [
    'spotlight',
    '/admin/certifications',
    Award,
    'Certifications',
    'Credentials, badges, expiry and renewal dates, published to About.',
    { minRole: 'editor' },
  ],
  // #2436: the certifications the owner is working on: vouchers, deadlines, study. The owner's alone.
  [
    'spotlight',
    '/admin/cert-tracker',
    GraduationCap,
    'Cert tracker',
    'The certifications you are working on: vouchers and where they are, deadlines, portal checks and study. Private: not shown on the site.',
    { minRole: 'super_admin' },
  ],
  [
    'spotlight',
    '/admin/ambassador',
    BadgeCheck,
    'Ambassador',
    'Prepare and track applications to community programs, with evidence.',
    { minRole: 'editor' },
  ],

  // AI (ADR 0057). Agent vault first: it is what the owner looks at every day.
  [
    'ai',
    '/admin/agent-vault',
    NotebookPen,
    'Agent vault',
    'The notes Muse Koda and Claude Duet share: read them, write to both, and pause either one. Private: not shown on the site.',
    { minRole: 'super_admin' },
  ],
  [
    'ai',
    '/admin/ai-engine',
    Bot,
    'AI engine',
    'Which AI provider and model handles each kind of task, what steps in when one fails, and what they use.',
    { minRole: 'editor' },
  ],
  [
    'ai',
    '/admin/agents',
    BotMessageSquare,
    'Agents',
    'The outside agents that can use the site: what each one does, what it may do, and its key.',
    { minRole: 'editor' },
  ],
  // An index over every prompt and the AI routing behind it; under Creative until 2026-12-30.
  [
    'ai',
    '/admin/prompt-library',
    LibraryBig,
    'Prompt library',
    'Every prompt in one place, by what it makes: diagrams, pictures in a style, writing, and the jobs built into the site.',
    { minRole: 'editor', was: 'creative' },
  ],

  // Platform
  [
    'platform',
    '/admin/platform-settings',
    SlidersHorizontal,
    'Platform settings',
    'The defaults the site works from: covers, voices, content types, automatic posts, reminders and scheduled tasks.',
    { minRole: 'editor' },
  ],
  [
    'platform',
    '/admin/health',
    Activity,
    'Health',
    'Whether each part of the platform is working, with last-checked times and fixes.',
    { minRole: 'viewer' },
  ],
  [
    'platform',
    '/admin/integrations',
    Plug,
    'Integrations',
    'Every outside service the site uses, with its keys, a connection test and what it is for.',
    { minRole: 'editor' },
  ],
  [
    'platform',
    '/admin/networking',
    CloudCog,
    'Networking',
    'How visitors reach the site through Cloudflare: settings, DNS records, rules and cache. The parts that keep the site running are locked.',
    { minRole: 'editor' },
  ],
  [
    'platform',
    '/admin/cost',
    Wallet,
    'Cost',
    'What the platform costs this month: Azure, AI and other subscriptions, with alerts.',
    { minRole: 'editor' },
  ],
  [
    'platform',
    '/admin/search-insights',
    SearchCheck,
    'Search insights',
    'How the public site does in Google Search, from Google Search Console: which pages are listed, and how people find them. Updated twice a day.',
    { minRole: 'editor' },
  ],

  // Spotlight, appended last (owner request 2026-10-26): private, so publisher and above.
  [
    'spotlight',
    '/admin/doc-vault',
    Vault,
    'Doc vault',
    'Your own templates, pasted applications and letters, kept private with their history. Not shown on the site.',
    { minRole: 'publisher' },
  ],
];

/**
 * A label as its route segment: lower case, `&` read as "and", every other
 * run of non-alphanumerics one hyphen. "Listen & Learn" is listen-and-learn,
 * "Platform settings" is platform-settings.
 */
export function labelSlug(label) {
  return String(label || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** An item's id is its route's last segment; the dashboard, at the bare /admin, is `dashboard`. */
const navId = (to) => (to === '/admin' ? 'dashboard' : to.slice('/admin/'.length));

/**
 * One row of ITEMS as the registry entry the sidebar and the headers read.
 * A row without a role, or with a misspelt one, fails here at module load
 * rather than quietly showing the page to everyone or to no one — the same
 * choice the server's requireRole makes for "publishor".
 */
const navItem = ([, to, icon, label, description, extra = {}]) => {
  if (!ROLE_LEVELS[extra.minRole]) {
    throw new Error(`adminNav: ${label} (${to}) needs a minRole from ${ROLE_NAMES.join(', ')}`);
  }
  return {
    id: navId(to),
    to,
    icon,
    label,
    ...extra,
    description,
  };
};

/**
 * One row of GROUPS as the Blade the menu draws, with its Pages. A default
 * Page that is not one of the Blade's own fails here at module load, like a
 * misspelt role: a Blade must never open on a Page from another Blade.
 */
const navGroup = ([id, label, description, icon, defaultPage]) => {
  const items = ITEMS.filter(([group]) => group === id).map(navItem);
  if (!items.some((item) => item.id === defaultPage)) {
    throw new Error(`adminNav: ${label} needs a default Page from its own list`);
  }
  return { id, label, description, icon, defaultPage, items };
};

export const NAV_GROUPS = Object.freeze(GROUPS.map(navGroup));

/** Every item across every group, flat. */
export const NAV_ITEMS = Object.freeze(NAV_GROUPS.flatMap((group) => group.items));

/**
 * The registry entry for a route, so a page header can show the same
 * description the sidebar does. Exact match first, then the longest prefix
 * (so /admin/review-queue/abc resolves to Review queue), never the bare /admin for
 * a deeper path.
 */
export function navItemFor(pathname) {
  const path = String(pathname || '');
  const exact = NAV_ITEMS.find((item) => item.to === path);
  if (exact) return exact;
  return (
    NAV_ITEMS.filter((item) => item.to !== '/admin' && path.startsWith(`${item.to}/`)).sort(
      (a, b) => b.to.length - a.to.length
    )[0] || null
  );
}

/** The registry entry with this id (`review-queue`, `dashboard`), or null. */
export function navItemById(id) {
  return NAV_ITEMS.find((item) => item.id === id) || null;
}

/** The group an item belongs to. */
export function navGroupFor(item) {
  return NAV_GROUPS.find((group) => group.items.includes(item)) || null;
}

/**
 * The Page a Blade opens on when it is pressed: its default Page, or the
 * first Page in `group.items` when the default is not among them. Give it a
 * group from `visibleNavFor` and the answer is a Page the role can open.
 */
export function landingItemFor(group) {
  return group.items.find((item) => item.id === group.defaultPage) || group.items[0] || null;
}

/**
 * The Blade a Page was under before it moved (its `was`), or null for a Page
 * that never moved. The search reads it, so a Page is still found by the name
 * of the Blade the owner used to open for it.
 */
export function formerGroupFor(item) {
  return NAV_GROUPS.find((group) => group.id === item?.was) || null;
}

/**
 * The groups and items an admin of `role` is shown, in registry order, with
 * a group that would be empty dropped rather than left as a bare heading. An
 * unknown or missing role is shown the viewer's menu — the smallest set,
 * never a larger one on a guess. The items are the registry's own objects,
 * so navGroupFor still finds them; the arrays are fresh each call, so a
 * component memoises on the role.
 */
export function visibleNavFor(role, capabilities = {}) {
  const level = Math.max(roleLevel(role), roleLevel(ROLE_NAMES[0]));
  return NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) =>
        roleLevel(item.minRole) <= level && (!item.requiresBrain || capabilities.brain === true)
    ),
  })).filter((group) => group.items.length > 0);
}
