/**
 * check.js — what a model wrote, held to the rules before it is kept. Pure.
 *
 * Broken blocks are repaired or unwrapped (forge-module-repair.js), and links
 * the owner did not choose are taken out (links.js): a reference appears in an article
 * only when the owner ticks it. What code cannot put right (too few blocks, a
 * story nobody told) is listed, sent back to the model once, and shown to the
 * owner if it is still there.
 */
import { MODULE_TAG_REGEX, scanBannedPhrases } from '../../cms/content-modules.js';
import { MAX_SUBTITLE_CHARS, MAX_TAGS, MAX_TAG_CHARS, MAX_TITLE_CHARS } from '../../cms/repo-draft.js';
import { getPublishContract } from '../../cms/publish-contracts.js';
import { AuthoredError } from '../../http/error-response.js';
import { repairModules } from '../forge-pipeline.js';
import { codeAndText, withoutUnchosenLinks } from './links.js';
import { MIN_BLOCKS, MIN_BLOCK_KINDS } from './prompt.js';

/** The blog's own word minimum, so the writer and the publish gate agree. */
const BLOG_MIN_WORDS = getPublishContract('blog').rubric.minWords;

export class WriterAnswerError extends AuthoredError {}

/** Far more than an article; past it the answer is not one. */
const MAX_BODY_CHARS = 100_000;

/**
 * Sentences that claim the author did or thinks something. It cannot know every
 * way to say so; it is a net under the instruction, not a promise.
 */
const DID = 'tested|tried|ran|run|built|deployed|taught|teach|spent|learned|discovered|noticed|remember|broke|saw|hit|set up|started|moved|worked';
const STORY = [
  new RegExp(`\\bI(?:'ve|'d| have| had)? (?:once |first |just |always |never |often )?(?:${DID}|found|used|was|were|am|prefer|think|believe|love|like|hate|recommend|would|wish|once)\\b`),
  /\bI'(?:m|d|ll)\b/,
  new RegExp(`\\b[Ww]e(?:'ve| have| had)? (?:${DID})\\b`),
  /\b(?:my|our) (?:own )?(?:lab|home ?lab|team|clients?|customers?|students?|class(?:es)?|experience|subscription|tenant|opinion|view|favou?rite)\b/i,
  /\ba student (?:once )?(?:asked|told)\b/i,
];

const storySentences = (text) =>
  text
    .replace(/[\u2018\u2019]/g, "'")
    .split(/(?<=[.!?])\s+|\n+/)
    .filter((sentence) => STORY.some((pattern) => pattern.test(sentence))).length;

const withoutCode = (body) =>
  codeAndText(body)
    .filter(({ code }) => !code)
    .map(({ text }) => text)
    .join('\n');

/**
 * What is wrong with a checked answer, as sentences the model and the owner can both read.
 *
 * @param {{ title?: string, subtitle?: string, body: string }} version
 * @param {{ hasPersonal: boolean, original?: string }} given - whether the owner said anything
 *   personal, and the draft being improved, whose own stories may stay
 */
export function writerIssues({ title = '', subtitle = '', body }, { hasPersonal, original = '' }) {
  const prose = [title, subtitle, withoutCode(body)].join('\n');
  const invented = !hasPersonal && storySentences(prose) > storySentences(withoutCode(original));
  const kinds = [...body.matchAll(new RegExp(MODULE_TAG_REGEX.source, MODULE_TAG_REGEX.flags))].map((match) => match[1]);
  const words = (prose.match(/\S+/g) || []).length;
  const banned = scanBannedPhrases(prose);
  const rules = [
    [kinds.length < MIN_BLOCKS || new Set(kinds).size < MIN_BLOCK_KINDS, `It has too few content blocks. Use at least ${MIN_BLOCKS}, of at least ${MIN_BLOCK_KINDS} kinds.`],
    [words < BLOG_MIN_WORDS, `It is too short: ${words} words, and the site needs ${BLOG_MIN_WORDS}.`],
    [/[—–]/.test(prose), 'It uses long dashes. Use commas, periods or parentheses.'],
    [banned.length > 0, `It uses phrases that read like AI: ${banned.join(', ')}.`],
    [invented, 'It tells a personal story or opinion that the author did not give. Take it out.'],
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
  if (raw.length > MAX_BODY_CHARS) throw new WriterAnswerError('The writer sent back far too much text. Your draft was not changed. Try again.');
  const linked = withoutUnchosenLinks(raw, keepLinksOf);
  return {
    title: oneLine(answer.title, MAX_TITLE_CHARS),
    subtitle: oneLine(answer.subtitle, MAX_SUBTITLE_CHARS),
    tags: cleanTags(answer.tags),
    body: repairModules(linked).markdown.replace(/\n{3,}/g, '\n\n').trim(),
  };
}
