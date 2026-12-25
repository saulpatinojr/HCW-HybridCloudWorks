/**
 * check.js — what a model wrote, held to the rules before it is kept. Pure.
 *
 * Broken blocks are repaired or unwrapped (forge-module-repair.js), and links
 * the owner did not choose are taken out: a reference appears in an article
 * only when the owner ticks it. What code cannot put right (too few blocks, a
 * story nobody told) is listed, sent back to the model once, and shown to the
 * owner if it is still there.
 */
import { MODULE_TAG_REGEX, scanBannedPhrases } from '../../cms/content-modules.js';
import { MAX_SUBTITLE_CHARS, MAX_TAGS, MAX_TAG_CHARS, MAX_TITLE_CHARS } from '../../cms/repo-draft.js';
import { getPublishContract } from '../../cms/publish-contracts.js';
import { AuthoredError } from '../../http/error-response.js';
import { comparableUrl } from '../../ai/research.js';
import { linksInDraft } from '../deep-review/sources.js';
import { repairModules } from '../forge-pipeline.js';
import { MIN_BLOCKS, MIN_BLOCK_KINDS } from './prompt.js';

/** The blog's own word minimum, so the writer and the publish gate agree. */
const BLOG_MIN_WORDS = getPublishContract('blog').rubric.minWords;

export class WriterAnswerError extends AuthoredError {}

const FENCE = /(^```[\s\S]*?^```[^\S\n]*$)/m;
const MARKDOWN_LINK = /(!?)\[([^\]\n]*)\]\((https?:\/\/[^)\s]+)[^)\n]*\)/g;

/** The links of a `links` block the owner had already chosen; the block goes when none are left. */
function keepChosenLinks(raw, type, content, isChosen) {
  if (type !== 'links') return raw;
  try {
    const parsed = JSON.parse(content);
    const links = (Array.isArray(parsed.links) ? parsed.links : []).filter((link) => isChosen(link?.url));
    return links.length ? raw.replace(content, () => JSON.stringify({ ...parsed, links })) : '';
  } catch {
    return '';
  }
}

/** `body` without any link that is not in `chosen`. Code blocks are left alone. */
export function withoutUnchosenLinks(body, chosen = []) {
  const known = new Set(chosen.map(comparableUrl).filter(Boolean));
  const isChosen = (url) => known.has(comparableUrl(url));
  return String(body)
    .split(FENCE)
    .map((part) =>
      part.startsWith('```')
        ? part
        : part
            .replace(new RegExp(MODULE_TAG_REGEX.source, MODULE_TAG_REGEX.flags), (raw, type, _align, content) =>
              keepChosenLinks(raw, type, content, isChosen)
            )
            .replace(MARKDOWN_LINK, (raw, image, label, url) => (isChosen(url) ? raw : image ? '' : label))
    )
    .join('');
}

/** Sentences that claim the author did something. Checked only when the author said nothing. */
const STORY = [
  /\b(?:when|while|after|before) I (?:was|first|tried|tested|ran|built|deployed|taught|started|set)\b/i,
  /\bI(?:'ve| have)? (?:tested|tried|ran|built|deployed|taught|spent|learned|discovered|noticed|remember|once)\b/i,
  /\bmy (?:own )?(?:lab|home ?lab|team|clients?|customers?|students?|class(?:es)?|experience|subscription|tenant)\b/i,
  /\bin my (?:opinion|view)\b/i,
  /\ba student (?:once )?(?:asked|told)\b/i,
];

const withoutCode = (body) => body.split(FENCE).filter((part) => !part.startsWith('```')).join('\n');

/** What is wrong with a checked answer, as sentences the model and the owner can both read. */
export function writerIssues({ body, hasPersonal }) {
  const prose = withoutCode(body);
  const kinds = [...body.matchAll(new RegExp(MODULE_TAG_REGEX.source, MODULE_TAG_REGEX.flags))].map((match) => match[1]);
  const words = (prose.match(/\S+/g) || []).length;
  const banned = scanBannedPhrases(prose);
  const rules = [
    [kinds.length < MIN_BLOCKS || new Set(kinds).size < MIN_BLOCK_KINDS, `It has too few content blocks. Use at least ${MIN_BLOCKS}, of at least ${MIN_BLOCK_KINDS} kinds.`],
    [words < BLOG_MIN_WORDS, `It is too short: ${words} words, and the site needs ${BLOG_MIN_WORDS}.`],
    [/[—–]/.test(prose), 'It uses long dashes. Use commas, periods or parentheses.'],
    [banned.length > 0, `It uses phrases that read like AI: ${banned.join(', ')}.`],
    [!hasPersonal && STORY.some((pattern) => pattern.test(prose)), 'It tells a personal story or opinion that the author did not give. Take it out.'],
  ];
  return rules.filter(([wrong]) => wrong).map(([, sentence]) => sentence);
}

const oneLine = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max).trim() : '');

const cleanTags = (tags) =>
  [...new Set((Array.isArray(tags) ? tags : []).map((tag) => oneLine(tag, MAX_TAG_CHARS).toLowerCase()).filter(Boolean))].slice(0, MAX_TAGS);

/**
 * The model's answer as a version of the draft.
 *
 * @param {any} answer
 * @param {{ keepLinksOf: string }} options - the draft whose own links may stay
 */
export function checkedVersion(answer, { keepLinksOf = '' } = {}) {
  const raw = typeof answer?.body === 'string' ? answer.body.trim() : '';
  if (!raw) throw new WriterAnswerError('The writer sent back no article. Your draft was not changed. Try again.');
  const linked = withoutUnchosenLinks(raw, linksInDraft(keepLinksOf));
  return {
    title: oneLine(answer.title, MAX_TITLE_CHARS),
    subtitle: oneLine(answer.subtitle, MAX_SUBTITLE_CHARS),
    tags: cleanTags(answer.tags),
    body: repairModules(linked).markdown.replace(/\n{3,}/g, '\n\n').trim(),
  };
}
