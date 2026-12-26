/**
 * provider-order.js — the providers the router implements, in the order used
 * when configuration says nothing. Split from ai-config.js so the routing
 * table and the feature catalogue can both read it without a cycle; every
 * caller still imports it from ai-config.js or router.js (PROVIDERS).
 *
 * Owner decision, 2026-12-26: Claude writes and checks, so Claude is first.
 * Microsoft Foundry is its backup and second. OpenAI and NVIDIA follow; where
 * each of them may serve is set per feature (features-catalogue.js). Before
 * that day the list was a cost order with Gemini first (2026-08-23).
 *
 * GEMINI STAYS, AND IS NEVER A DEFAULT (owner decision 2026-12-26: "not
 * remove, just not default"). It can write and read pictures when the owner
 * names it in a task's chain or adds it to the Priority list. CHOSEN_ONLY
 * below keeps it out of every list this code makes by itself.
 *
 * `CONTENTFORGE_AI_PROVIDER` still pins a provider outright, and the saved
 * Priority list overrides this one.
 *
 * MEDIA PROVIDERS (ADR 0034 slice 5, #860). ElevenLabs (the podcast voice)
 * and Replicate (image generation) join the catalogue and the resolver as
 * providers, so the audio and image tasks are chosen on the Tasks tab like
 * every other task. They are NOT in DEFAULT_PROVIDER_ORDER: that list is the
 * chat list — the Priority list on the AI Services tab, the chain the text
 * router fails over along, the cards with a switch — and a media provider
 * answers no chat call. They have no card either: a key is what switches
 * them on ("keyed is enabled"), and the catalogue drawer says so.
 * KNOWN_PROVIDERS is the set the selection document and the resolver accept
 * in a task's custom chain; PROVIDER_CAPABILITIES says what each provider
 * can carry at all, which is how a chain for a speech task can name
 * ElevenLabs and a chain for a drafting task cannot.
 */
export const DEFAULT_PROVIDER_ORDER = Object.freeze([
  'anthropic',
  'foundry',
  'openai',
  'nvidia',
  'gemini',
]);

/**
 * Providers used only when the owner names them. The router knows them and
 * the page offers them, but no default list and no change of saved settings
 * may put one in.
 */
export const CHOSEN_ONLY_PROVIDERS = Object.freeze(['gemini']);

/** The Priority list when nothing is saved: the order above without the chosen-only ones. */
export const AUTOMATIC_PROVIDER_ORDER = Object.freeze(
  DEFAULT_PROVIDER_ORDER.filter((provider) => !CHOSEN_ONLY_PROVIDERS.includes(provider))
);

/** The providers that serve audio and images only: keyed is enabled, no card, never in the Priority list. */
export const MEDIA_PROVIDERS = Object.freeze(['elevenlabs', 'replicate']);

/** Every provider a task's chain may name: the chat list, then the media providers. */
export const KNOWN_PROVIDERS = Object.freeze([...DEFAULT_PROVIDER_ORDER, ...MEDIA_PROVIDERS]);

/**
 * The capabilities each provider can carry at all (tasks.js CAPABILITIES),
 * whatever its models say: a chain step naming a provider that cannot carry
 * the task's `needs` is refused on save and turned away by the resolver.
 * Gemini writes and reads pictures when it is chosen; web reading is Claude's
 * alone (claude-research.js). Its TTS models read through the Interactions API the speech side
 * already uses (listen-and-learn/speech/gemini.js); ElevenLabs is the
 * podcast voice (ADR 0029 §2b); Replicate makes the cover and manual images
 * (triggers/ai-cover.js). Gemini carries `stt` since ADR 0040 (#1565):
 * the interview transcription reads a recording through its Files API and
 * generateContent (lib/interviews/gemini-files.js). No provider carries
 * `ocr` or `embedding` yet, so those tasks show "no eligible model"
 * rather than being absent.
 */
export const PROVIDER_CAPABILITIES = Object.freeze({
  gemini: Object.freeze(['text', 'json', 'vision', 'tts', 'stt']),
  openai: Object.freeze(['text', 'json', 'vision']),
  anthropic: Object.freeze(['text', 'json', 'vision', 'grounding']),
  nvidia: Object.freeze(['text', 'json']),
  foundry: Object.freeze(['text', 'json', 'vision']),
  elevenlabs: Object.freeze(['tts']),
  replicate: Object.freeze(['image']),
});

/**
 * The queued providers (ADR 0052): a provider that is not called, but given a
 * job that a worker takes later. Agentic AI, the model on the owner's own
 * computer, is the only one. It is deliberately in none of the lists above:
 * not the Priority order, not KNOWN_PROVIDERS (so no task's chain may name
 * it) and not PROVIDER_CAPABILITIES (which the resolver and the AI Engine
 * page read), so the router can never resolve it and no failover can move a
 * call onto it or off it. A task reaches it only through its engine
 * (lib/agentic/engine.js).
 */
export const QUEUED_PROVIDERS = Object.freeze(['agentic']);

/** What a queued provider can carry: text and JSON, no vision, no web search, no tools (ADR 0052, section 9). */
export const QUEUED_PROVIDER_CAPABILITIES = Object.freeze({
  agentic: Object.freeze(['text', 'json']),
});

/** True when the provider can carry every capability in `needs`. */
export function providerCarries(provider, needs) {
  const carried = PROVIDER_CAPABILITIES[provider];
  return Array.isArray(carried) && (needs || []).every((need) => carried.includes(need));
}
