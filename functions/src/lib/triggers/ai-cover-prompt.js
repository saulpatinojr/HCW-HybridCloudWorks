/**
 * ai-cover-prompt.js — the words an AI cover is generated from, and where
 * its file goes: the built-in house style, the Image Prompts library or the
 * editor's own, the per-provider default heroes, and the blob path.
 * ai-cover.js says how a cover is made and exports all of this again.
 */
import {
  applyKeywordMatrix,
  composeSetPrompt,
  lineageFor,
  loadKeywordMatrix,
  providerSlugFor,
  resolvePromptSetForContent,
} from '../cms/image-prompts.js';
import { coverArticle, planCover } from '../cover-style/brief.js';
import { BUILTIN_COVER_PROMPT, BUILTIN_COVER_SET, isHcwCoverSet } from '../cover-style/style.js';
import { errorFacts } from '../http/error-response.js';

/**
 * The curated per-provider default heroes (T-606): admin_config/default_heroes
 * carries { heroes: { Azure: '/api/public/media/covers/…', AWS: …, Multi: … } }
 * — uploaded once by the owner through the image gallery. Absent doc or
 * provider key = no fallback, same behavior as before the feature.
 */
export const DEFAULT_HEROES_CONFIG_ID = 'default_heroes';

/** Case-insensitive provider → hero URL, with Multi as the catch-all. */
export function pickDefaultHero(heroes = {}, providerRaw = '') {
  const provider = String(providerRaw || '')
    .trim()
    .toLowerCase();
  const entries = Object.entries(heroes || {});
  const byKey = (wanted) => entries.find(([key]) => key.toLowerCase() === wanted)?.[1] || null;
  if (provider) {
    const exact = byKey(provider);
    if (exact) return exact;
    if (provider.includes('google')) {
      const gcp = byKey('gcp');
      if (gcp) return gcp;
    }
  }
  return byKey('multi');
}

export const PROVIDER_THEMES = Object.freeze({
  Azure: { color: 'blue and white', vibe: 'modern and corporate' },
  AWS: { color: 'orange and dark blue', vibe: 'professional and energetic' },
  GCP: { color: 'multicolor (blue, red, yellow, green)', vibe: 'playful and innovative' },
  GitHub: { color: 'purple and dark gray', vibe: 'developer-focused and sleek' },
  Terraform: { color: 'purple', vibe: 'technical and structured' },
  FinOps: { color: 'teal and green', vibe: 'financial and analytical' },
  // #775. Docker's blue is the site's --docker-blue, #1D63ED.
  Docker: { color: 'bright blue and white', vibe: 'modular and developer-friendly' },
  Multi: { color: 'multicolor gradient', vibe: 'versatile and integrated' },
});

/**
 * The prompt every cover was made from until 2026-12-27, when no set applied:
 * toy-brick figures building cloud parts. The review page fills its override
 * box with the last prompt a document was generated with, so this text comes
 * back as if somebody had typed it. It is recognised and set aside, or an
 * older article would never get the house style.
 */
const isOldBuiltinPrompt = (text) =>
  text.startsWith('Create a professional technical illustration in ') &&
  /cute Lego minifigure-style characters/.test(text);

/**
 * What the image model is told about one article in the house style: only the
 * object, because every other word invites it to write. Without a planned
 * object it gets the title and summary, and picks one.
 */
function objectBrief({ object, detail }, article, sceneNotes) {
  if (object) return [`The object: ${object}.`, detail].filter(Boolean).join(' ');
  return [
    `Choose one everyday object that behaves the way this idea behaves: ${article.title}.`,
    article.summary.slice(0, 400),
    ...sceneNotes,
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * The prompt for one picture from a set, and for a hero in the house style
 * the brief its words are drawn from afterwards (cover-style/compose.js).
 *
 * @param {{ ai?: object|null, log?: object }} deps - `ai` plans the cover; without it the title alone does
 * @param {{ set: object, prompt?: object|null, slot: string, data: object, keyword: object, source: string }} input
 * @returns {Promise<{ prompt: string, lineage: object, aspectRatio?: string, brief: object|null }>}
 */
export async function promptFromSet({ ai = null, log = {} }, { set, prompt = null, slot, data, keyword, source }) {
  const aspectRatio = String(set.aspectRatio || '').trim() || undefined;
  if (slot !== 'hero' || !isHcwCoverSet(set)) {
    const text = composeSetPrompt({ set, prompt, slot, article: data, keyword });
    return {
      prompt: text,
      aspectRatio,
      brief: null,
      lineage: lineageFor({ set, prompt, promptText: text, slot, source }),
    };
  }
  const article = coverArticle(data);
  const sceneNotes = applyKeywordMatrix(
    [article.title, article.summary, article.topics.join(' ')].join(' '),
    keyword
  ).directives;
  // The provider decides the font and the corner icon (cover-style/style.js), never the words.
  const brief = { ...(await planCover({ ai, log }, article, sceneNotes)), provider: providerSlugFor(data) };
  const text = composeSetPrompt({ set, prompt, slot, article: { visualTheme: objectBrief(brief, article, sceneNotes) } });
  return {
    prompt: text,
    aspectRatio,
    brief,
    lineage: {
      ...lineageFor({ set, prompt: prompt || (set.builtIn ? BUILTIN_COVER_PROMPT : null), promptText: text, slot, source }),
      summaryPrompt: brief.summary,
      detailsPrompt: text,
    },
  };
}

/** The editor's own prompt, sent word for word, with nothing drawn over the picture. */
function overridePrompt(provided, slot) {
  return {
    prompt: provided,
    source: 'override',
    aspectRatio: undefined,
    brief: null,
    lineage: lineageFor({ set: null, prompt: null, promptText: provided, slot, source: 'override' }),
  };
}

/**
 * The prompt a cover generation sends, and where it came from.
 *
 *   override  the editor typed one (`altCoverImagePrompt`), used verbatim
 *   library   the Image Prompts set resolved for this document
 *   builtin   the house style, "HCW cover" (cover-style/style.js)
 *
 * Never throws: a library that cannot be read falls through to the house
 * style with the reason logged, because a cover is still owed.
 *
 * @returns {Promise<{ prompt: string, source: 'override'|'library'|'builtin', lineage: object, aspectRatio?: string, brief: object|null }>}
 */
export async function resolveCoverPrompt({ store, ai = null, log = {} }, data, { slot = 'hero' } = {}) {
  const provided = typeof data.altCoverImagePrompt === 'string' ? data.altCoverImagePrompt.trim() : '';
  if (provided && !isOldBuiltinPrompt(provided)) return overridePrompt(provided, slot);
  const keyword = await loadKeywordMatrix(store, log);
  try {
    const resolved = await resolvePromptSetForContent(store, data);
    if (resolved?.set?.primaryPrompt) {
      const { set, prompt, source } = resolved;
      return { source: 'library', ...(await promptFromSet({ ai, log }, { set, prompt, slot, data, keyword, source })) };
    }
  } catch (error) {
    log.warn?.(
      `[generateAiCover] prompt library unavailable, using the house style: ${errorFacts(error)}`
    );
  }
  const house = { set: BUILTIN_COVER_SET, prompt: BUILTIN_COVER_PROMPT, slot, data, keyword, source: 'builtin' };
  return { source: 'builtin', ...(await promptFromSet({ ai, log }, house)) };
}

/** Requested image slots, capped at 4; hero-only when none are set. */
export function resolveAiCoverTargets(data) {
  return Array.isArray(data.aiImageTargets) && data.aiImageTargets.length > 0
    ? data.aiImageTargets.slice(0, 4)
    : ['hero'];
}

/** `2026-08-28T12:00:00.000Z` → `20260828120000`: safe in a blob name. */
export function compactStamp(iso) {
  return String(iso || '')
    .replace(/[-:TZ]/g, '')
    .replace(/\..*$/, '')
    .slice(0, 14);
}

/**
 * The blob path for one generated cover. Stamped so a regeneration writes a
 * new file beside the old one rather than over it (ADR 0033 §6.2).
 */
export function aiCoverBlobPath(contentId, target, stampIso) {
  return `${contentId}-ai-${target}-${compactStamp(stampIso)}.png`;
}

