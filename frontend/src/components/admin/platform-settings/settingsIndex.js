/**
 * The settings index: every setting document the platform reads, where it is
 * stored, where it is edited and who reads it. Platform settings → All
 * settings draws it as a table (AllSettingsTab.jsx), and the search box reads
 * it too (config/adminSearchIndex.js), so a setting typed by name is found
 * and opens on the Tab that holds it. One list, read twice.
 *
 * It imports nothing. A row's `href` names the Page and, with `?tab=`, the
 * Tab; adminSearchIndex.test.js fails when a row points at a Page or a Tab
 * that does not exist. The four AI rows named no Tab until 2026-12-30, so
 * they opened the AI engine's first Tab whatever they were about.
 */

/**
 * Every setting document, in the order a reader meets the hubs.
 *
 *   storedAt  container/document, as a Cosmos reader would find it
 *   editedIn  the page and tab a person changes it on
 *   readBy    what consumes it, in words
 *   href      the deep link to the editor
 *   history   whether a save lands in Change history on this hub
 */
export const SETTINGS_INDEX = Object.freeze([
  {
    id: 'default-heroes',
    label: 'Default covers',
    storedAt: 'admin_config/default_heroes',
    editedIn: 'Platform settings → Content defaults',
    readBy: 'The AI cover trigger, when a post has no cover of its own.',
    href: '/admin/platform-settings?tab=content',
    history: true,
  },
  {
    id: 'home-featured',
    label: 'Home page featured items',
    storedAt: 'admin_config/home_featured',
    editedIn: 'Platform settings → Content defaults',
    readBy: 'The public home page: which designs and tools it features.',
    href: '/admin/platform-settings?tab=content',
    history: true,
  },
  {
    id: 'content-taxonomy',
    label: 'Content types & idea origins',
    storedAt: 'admin_config/content_taxonomy',
    editedIn: 'Platform settings → Content types & origins',
    readBy: 'Every content form and board; absent values derive from the source field.',
    href: '/admin/platform-settings?tab=taxonomy',
    history: true,
  },
  {
    id: 'social-autopost',
    label: 'Social autoposting',
    storedAt: 'admin_config/social_autopost',
    editedIn: 'Platform settings → Social automation',
    readBy: 'The social caption trigger on a live publish, posting through Publer.',
    href: '/admin/platform-settings?tab=social',
    history: true,
  },
  {
    id: 'podcast-feeds',
    label: 'Podcast feeds',
    storedAt: 'admin_config/podcast_feeds',
    editedIn: 'Platform settings → Audio',
    readBy: 'The podcast ingest timer.',
    href: '/admin/platform-settings?tab=audio',
    history: true,
  },
  {
    id: 'article-voice',
    label: 'Article voice',
    storedAt: 'admin_config/article_voice',
    editedIn: 'Platform settings → Audio',
    readBy: 'Every article read aloud.',
    href: '/admin/platform-settings?tab=audio',
    history: true,
  },
  {
    id: 'podcast-voices',
    label: 'Podcast voices',
    storedAt: 'admin_config/podcast_voices',
    editedIn: 'Platform settings → Audio',
    readBy: 'Every podcast render and the ElevenLabs live check.',
    href: '/admin/platform-settings?tab=audio',
    history: true,
  },
  {
    id: 'listen-and-learn-speech',
    label: 'Listen & Learn voice',
    storedAt: 'admin_config/listen_and_learn_speech',
    editedIn: 'Platform settings → Audio',
    readBy: 'The Listen & Learn episode generator.',
    href: '/admin/platform-settings?tab=audio',
    history: true,
  },
  {
    id: 'reminders',
    label: 'Reminders',
    storedAt: 'admin_config/reminders',
    editedIn: 'Platform settings → Alerts and reminders',
    readBy: 'The daily reminder check, which says each dated reminder on Telegram.',
    href: '/admin/platform-settings?tab=reminders',
    history: true,
  },
  {
    id: 'cost-alerts',
    label: 'Cost alert settings',
    storedAt: 'admin_config/cost_ledger',
    editedIn: 'Platform settings → Alerts and reminders',
    readBy: 'The Cost page’s rules, and the cost check that sends its alerts to Telegram.',
    href: '/admin/platform-settings?tab=reminders',
    history: false,
  },
  {
    id: 'newsletter-settings',
    label: 'Newsletter settings',
    storedAt: 'admin_config/newsletter_settings',
    editedIn: 'Newsletter hub → Settings',
    readBy: 'Issue building, the send schedule and the public signup box.',
    href: '/admin/newsletter-hub?tab=settings',
    history: true,
  },
  {
    id: 'ai-providers',
    label: 'AI providers and models',
    storedAt: 'ai_providers (one document per provider)',
    editedIn: 'AI engine → AI services',
    readBy: 'The AI router: order, enabled switch, model per provider.',
    href: '/admin/ai-engine?tab=services',
    history: false,
  },
  {
    id: 'mcp-servers',
    label: 'MCP servers',
    storedAt: 'mcp_servers (one document per server; tokens never read back)',
    editedIn: 'AI engine → MCP servers',
    readBy: 'The MCP proxy and the Plaud recording reader.',
    href: '/admin/ai-engine?tab=mcp',
    history: false,
  },
  {
    id: 'ai-features',
    label: 'AI feature switches',
    storedAt: 'admin_settings/ai_features',
    editedIn: 'AI engine → AI services (AI features)',
    readBy: 'Every generator: which features may call a model.',
    href: '/admin/ai-engine?tab=services',
    history: false,
  },
  {
    id: 'ai-routing',
    label: 'AI model selection: the Priority list and each task’s mode',
    storedAt: 'admin_settings/ai-routing',
    editedIn: 'AI engine → AI services (Priority) and Tasks',
    readBy: 'The AI router, through one resolver for every call (ADR 0034).',
    href: '/admin/ai-engine?tab=services',
    history: false,
  },
  {
    id: 'integrations',
    label: 'Sessionize speaker id',
    storedAt: 'admin_settings/integrations',
    editedIn: 'Integrations → Services → Content → Sessionize',
    readBy: 'The Speaking page and the Sessionize connection test.',
    href: '/admin/integrations?tab=services&group=content',
    history: true,
  },
  {
    id: 'integration-status',
    label: 'Integration test record',
    storedAt: 'admin_settings/integration-status',
    editedIn: 'Written by every connection test on Integrations and Health',
    readBy: 'The Integrations grid and cards: when a service last worked and last failed.',
    href: '/admin/integrations',
    history: false,
  },
  {
    id: 'secrets',
    label: 'API keys and secrets',
    storedAt: 'Azure Key Vault (lights in admin_config/secret_state)',
    editedIn: 'Integrations → Keys',
    readBy: 'Every integration, through its app setting. Values are never read back.',
    href: '/admin/integrations?tab=keys',
    history: false,
  },
  {
    id: 'credential-register',
    label: 'Credential rotation dates',
    storedAt: 'admin_config/credential_register',
    editedIn: 'Integrations → Credentials (Record)',
    readBy:
      'The credential register: the age and due date of each credential only you renew, and its reminder on the Reminders sheet.',
    href: '/admin/integrations?tab=credentials',
    history: false,
  },
  {
    id: 'gallery-folders',
    label: 'Gallery folders',
    storedAt: 'admin_config/gallery_folders',
    editedIn: 'Image gallery',
    readBy: 'The gallery grid and the image set view.',
    href: '/admin/image-gallery',
    history: false,
  },
  {
    id: 'plaud',
    label: 'Plaud sign-in',
    storedAt: 'mcp_servers/plaud (OAuth tokens, write-only)',
    editedIn: 'Recording hub → Settings → Connect',
    readBy: 'The recording reader and its 12-hour refresh timer.',
    href: '/admin/recording-hub?tab=settings',
    history: false,
  },
  {
    id: 'lab-agents',
    label: 'Labs agents',
    storedAt: 'lab_agents (one document per agent)',
    editedIn: 'Labs → Agents',
    readBy: 'The agent guard and the labs job queue.',
    href: '/admin/labs?tab=agents',
    history: false,
  },
  {
    id: 'admins',
    label: 'Administrators & platform access',
    storedAt: 'admins (one document per administrator)',
    editedIn: 'Platform settings → Platform',
    readBy: 'The role guard and admin lifecycle API.',
    href: '/admin/platform-settings?tab=platform',
    history: true,
  },
]);
