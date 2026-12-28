/**
 * ai-cover-prompt.js — the words an AI cover is generated from, and where
 * its file goes: a house style, the Image Prompts library or the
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
import { checkedBrief, coverArticle, planCover } from '../cover-style/brief.js';
import { BUILTIN_SETS, FOLIO_SET, housePromptOf, styleOf } from '../cover-style/style.js';
import { errorFacts } from '../http/error-response.js';
import { CoverGenerationError } from './replicate-prediction.js';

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
 * The pictures of one article in a house style: the form the kit draws them
 * from (cover-style/kit/form.js). No image model is asked for anything, so the
 * prompt a picture is recorded with is the form itself.
 */
async function houseForm({ ai, log }, { set, prompt, slot, data, keyword, source }) {
  const article = { ...coverArticle(data), slug: providerSlugFor(data) };
  const matrix = applyKeywordMatrix([article.title, article.summary, article.topics.join(' ')].join(' '), keyword);
  const notes = [set.primaryPrompt, set.styleRules, set.negativePrompt && `Avoid: ${set.negativePrompt}.`, prompt?.additionalParameters, ...matrix.directives]
    .map((note) => String(note || '').trim())
    .filter(Boolean);
  const form = await planCover({ ai, log }, article, { style: styleOf(set), notes });
  const text = JSON.stringify(form);
  return {
    prompt: text,
    form,
    lineage: {
      ...lineageFor({ set, prompt: prompt || (set.builtIn ? housePromptOf(set.name) : null), promptText: text, slot, source }),
      summaryPrompt: form.summary,
      detailsPrompt: text,
    },
  };
}

/**
 * What one picture is made from: the text a set sends to the image model, or,
 * for a set in a house style, the form its pictures are drawn from.
 *
 * @param {{ ai?: object|null, log?: object }} deps - `ai` fills in the form; without it the title alone does
 * @param {{ set: object, prompt?: object|null, slot: string, data: object, keyword: object, source: string }} input
 * @returns {Promise<{ prompt: string, lineage: object, aspectRatio?: string, form: object|null }>}
 */
export async function promptFromSet({ ai = null, log = {} }, { set, prompt = null, slot, data, keyword, source }) {
  if (styleOf(set)) return houseForm({ ai, log }, { set, prompt, slot, data, keyword, source });
  const text = composeSetPrompt({ set, prompt, slot, article: data, keyword });
  return {
    prompt: text,
    aspectRatio: String(set.aspectRatio || '').trim() || undefined,
    form: null,
    lineage: lineageFor({ set, prompt, promptText: text, slot, source }),
  };
}

/** The form somebody put in the override box (cover-style/kit/form.js), or null when that is a prompt in words. */
function givenForm(text) {
  if (!text.startsWith('{')) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new CoverGenerationError('The form in the override box is not valid JSON.', { status: 422, code: 'COVER_FORM_INVALID' });
  }
}

/** The pictures drawn from a form a person or an agent filled in, held to the article like the model's own. */
function overrideForm(given, data, slot) {
  const form = checkedBrief(given, { ...coverArticle(data), slug: providerSlugFor(data) }, given.style);
  const text = JSON.stringify(form);
  const set = BUILTIN_SETS.find(({ name }) => name === form.style);
  return {
    prompt: text,
    source: 'override',
    form,
    lineage: { ...lineageFor({ set, prompt: housePromptOf(set.name), promptText: text, slot, source: 'override' }), summaryPrompt: form.summary, detailsPrompt: text },
  };
}

/** The editor's own prompt, sent word for word, with nothing drawn over the picture. */
function overridePrompt(provided, slot) {
  return {
    prompt: provided,
    source: 'override',
    aspectRatio: undefined,
    form: null,
    lineage: lineageFor({ set: null, prompt: null, promptText: provided, slot, source: 'override' }),
  };
}

/**
 * The prompt a cover generation sends, and where it came from.
 *
 *   override  the editor typed one (`altCoverImagePrompt`), used verbatim; a
 *             form in the box (it starts with a brace) is drawn as it is
 *   library   the Image Prompts set resolved for this document
 *   builtin   the default house style, Folio (cover-style/style.js)
 *
 * Throws only for a form that cannot be read: a library that cannot be read falls through to the house
 * style with the reason logged, because a cover is still owed.
 *
 * @returns {Promise<{ prompt: string, source: 'override'|'library'|'builtin', lineage: object, aspectRatio?: string, form: object|null }>}
 */
export async function resolveCoverPrompt({ store, ai = null, log = {} }, data, { slot = 'hero' } = {}) {
  const provided = typeof data.altCoverImagePrompt === 'string' ? data.altCoverImagePrompt.trim() : '';
  const given = givenForm(provided);
  if (given) return overrideForm(given, data, slot);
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
  const house = { set: FOLIO_SET, prompt: housePromptOf(FOLIO_SET.name), slot, data, keyword, source: 'builtin' };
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

