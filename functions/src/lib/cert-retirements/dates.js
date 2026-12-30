/**
 * cert-retirements/dates.js: finds the retirement date a provider's own page
 * states. Pure: it is given the page's HTML and answers what the page says.
 *
 * It would rather find nothing than find something wrong. A date counts only
 * when one sentence says that the exam or certification itself ends on it.
 * Left out on purpose:
 *   - another language of an exam ending ("the exam in Korean will be
 *     retired"), which AWS prints often while the exam goes on in English;
 *   - courses, vouchers, practice tests and beta exams ending.
 *
 * WHEN A PAGE GIVES ONE EXAM TWO LAST DAYS, the earliest one still to come is
 * taken, because booking too early costs nothing, and the other one goes with
 * it (`otherDay`) so that whoever shows the date also shows the doubt. AWS did
 * this in December 2026: its MLA-C01 page said January 13, 2027 "in all
 * languages", and September 28, 2026 "in English" further down.
 */
import { loadHtml } from '../html.js';

// A parsed page's nodes are parse5's own (see lib/html.js).
const isElement = (node) => typeof node.tagName === 'string';
const kids = (node) => node.childNodes || [];

const DAY_MS = 24 * 60 * 60 * 1000;
/** A date further away than this is a misprint or about something else. */
const FURTHEST_DAYS = 3 * 366;

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH = '(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec)\\.?';
const DATE = `(?:${MONTH} \\d{1,2}(?:st|nd|rd|th)?,? \\d{4}|\\d{1,2} ${MONTH},? \\d{4}|\\d{4}-\\d{2}-\\d{2})(?!\\d)`;
const WEEKDAY = '(?:(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day,? )?';

/** `YYYY-MM-DD` for a date as a page writes it, or null when there is no such day. */
export function isoDay(written) {
  const text = String(written ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return realDay(text);
  const word = /[A-Za-z]{3,}/.exec(text)?.[0].toLowerCase();
  const month = MONTHS.findIndex((name) => word && name.startsWith(word.slice(0, 3)));
  const year = /\b\d{4}\b/.exec(text)?.[0];
  const day = /\b(\d{1,2})(?:st|nd|rd|th)?\b/.exec(text)?.[1];
  if (month < 0 || !year || !day) return null;
  return realDay(`${year}-${String(month + 1).padStart(2, '0')}-${day.padStart(2, '0')}`);
}

/** The day itself, or null for one that does not exist (February 30). */
function realDay(iso) {
  const ms = Date.parse(`${iso}T00:00:00.000Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === iso ? iso : null;
}

const SKIPPED = new Set(['script', 'style', 'noscript', 'template', 'svg']);
/** Elements that sit inside a sentence; any other element ends one. */
const INLINE = new Set(['a', 'abbr', 'b', 'code', 'em', 'font', 'i', 'mark', 'small', 'span', 'strong', 'sub', 'sup', 'time', 'u']);

/** The words a reader sees, one line for each block of text. */
export function readableText(html) {
  const pieces = [];
  const left = [loadHtml(html).root()];
  while (left.length) {
    const node = left.pop();
    if (typeof node === 'string') pieces.push(node);
    else if (node.nodeName === '#text') pieces.push(node.value.replace(/\s+/g, ' '));
    else if (!isElement(node) || !SKIPPED.has(node.tagName)) {
      const block = isElement(node) && !INLINE.has(node.tagName);
      if (block) left.push('\n');
      const inside = kids(node);
      for (let i = inside.length - 1; i >= 0; i -= 1) left.push(inside[i]);
      if (block) left.push('\n');
    }
  }
  return pieces
    .join('')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

const plain = (text) =>
  String(text)
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Whether the page says the name it was opened for. */
export const mentions = (text, name) => plain(text).includes(plain(name));

const sentencesOf = (text) =>
  text.split('\n').flatMap((line) => line.split(/(?<=[.!?])\s+(?=[A-Z("'])/));

const EXAM = '\\b(?:exam|exams|certification|certifications|credential|credentials)\\b';
const ENDS = '(?:will retire|will be retiring|will be retired|retires|is retiring|is being retired|will be discontinued|will no longer be (?:available|offered))';

const STATEMENTS = [
  // "The last day to take the current exam (SAP-C02) is November 16, 2026"
  new RegExp(`\\blast (?:day|date) to (?:take|sit)\\b[^.]{0,120}?\\b(?:is|will be) ${WEEKDAY}(${DATE})`, 'i'),
  // "September 28, 2026: Last day to take MLA-C01 in English", a line of a list of key dates
  new RegExp(`^${WEEKDAY}(${DATE})\\s*[:–—-]\\s*last (?:day|date) to (?:take|sit)\\b`, 'i'),
  // "This certification, related exam, and renewal assessments will be retired on February 1, 2027"
  new RegExp(`${EXAM}[^.]{0,160}?\\b${ENDS}\\b[^.]{0,40}?\\b(?:on|after) ${WEEKDAY}(${DATE})`, 'i'),
  // "AWS Certified Advanced Networking - Specialty (retires December 31, 2026)"
  new RegExp(`\\(retires (?:on )?(${DATE})\\)`, 'i'),
];

const OTHER_LANGUAGE = /\b(?:arabic|bahasa|chinese|french|german|hindi|indonesian|italian|japanese|korean|portuguese|russian|spanish|turkish|languages?|locali[sz]ed)\b/i;
const OTHER_THING = /\b(?:beta|courses?|training|vouchers?|discounts?|offers?|promotions?|practice (?:exams?|tests?|assessments?)|learning paths?|labs?)\b/i;

/** Which exam a sentence is about: 'whole', 'english', or null for another language or another thing. */
function aboutWhat(sentence) {
  if (OTHER_THING.test(sentence)) return null;
  if (/\benglish\b/i.test(sentence)) return 'english';
  return OTHER_LANGUAGE.test(sentence.replace(/\bin all (?:available )?languages\b/i, '')) ? null : 'whole';
}

/** The exam version a sentence names: `SAP-C02`, or `003` for a page that numbers its versions. */
const versionIn = (sentence) =>
  /\b([A-Z]{2,4}-[A-Z]?\d{2,3})\b/.exec(sentence)?.[1] ?? /\((\d{3})\)/.exec(sentence)?.[1] ?? null;

/** Whether a day can be a coming retirement: today or later, and not years away. */
export function isComing(day, today) {
  const ahead = (Date.parse(day) - Date.parse(today)) / DAY_MS;
  return ahead >= 0 && ahead <= FURTHEST_DAYS;
}

/** What one sentence says about an exam's last day, or null. */
function statementIn(sentence) {
  const about = aboutWhat(sentence);
  if (!about) return null;
  for (const statement of STATEMENTS) {
    const day = isoDay(statement.exec(sentence)?.[1]);
    if (day) {
      return { retiresOn: day, version: versionIn(sentence), inEnglish: about === 'english', evidence: sentence.slice(0, 300) };
    }
  }
  return null;
}

/** One exam version's retirement from everything its page says about it, or null when none is still to come. */
function settle(said, today) {
  const [first] = said
    .filter(({ retiresOn }) => isComing(retiresOn, today))
    .sort((a, b) => a.retiresOn.localeCompare(b.retiresOn) || a.inEnglish - b.inEnglish);
  if (!first) return null;
  const other = said.find(({ retiresOn }) => retiresOn !== first.retiresOn);
  return { ...first, otherDay: other ? { date: other.retiresOn, inEnglish: other.inEnglish } : null };
}

/**
 * What one certification's own page says is coming: one entry for each exam
 * version that ends. `inEnglish` says that the day is for the English exam
 * alone; `otherDay` is another last day the page gives for the same version.
 *
 * @param {string} text the page's words (readableText)
 * @param {string} today `YYYY-MM-DD`
 * @returns {{ retiresOn: string, version: string|null, inEnglish: boolean, evidence: string,
 *   otherDay: { date: string, inEnglish: boolean }|null }[]}
 */
export function retirementsOnPage(text, today) {
  const byVersion = Map.groupBy(sentencesOf(text).map(statementIn).filter(Boolean), ({ version }) => version);
  return [...byVersion.values()].map((said) => settle(said, today)).filter(Boolean);
}
