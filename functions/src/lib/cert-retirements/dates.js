/**
 * cert-retirements/dates.js: finds the retirement date a provider's own page
 * states. Pure: it is given the page's HTML and answers what the page says.
 *
 * It would rather find nothing than find something wrong. A date counts only
 * when one sentence says that the exam or certification itself ends on it.
 * Left out on purpose:
 *   - one language of an exam ending ("the exam in Korean will be retired"),
 *     which AWS prints often while the exam goes on in English;
 *   - courses, vouchers, practice tests and beta exams ending;
 *   - a page that gives two different days for the same exam. Nobody should
 *     plan around a guess, so that page counts as unclear.
 */
import { loadHtml } from '../html.js';

// A parsed page's nodes are parse5's own (see lib/html.js).
const isElement = (node) => typeof node.tagName === 'string';
const kids = (node) => node.childNodes || [];
const attrOf = (node, name) => node.attrs?.find((attr) => attr.name === name)?.value;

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
  // "This certification, related exam, and renewal assessments will be retired on February 1, 2027"
  new RegExp(`${EXAM}[^.]{0,160}?\\b${ENDS}\\b[^.]{0,40}?\\b(?:on|after) ${WEEKDAY}(${DATE})`, 'i'),
  // "AWS Certified Advanced Networking - Specialty (retires December 31, 2026)"
  new RegExp(`\\(retires (?:on )?(${DATE})\\)`, 'i'),
];

const LANGUAGE = /\b(?:arabic|bahasa|chinese|english|french|german|hindi|indonesian|italian|japanese|korean|portuguese|russian|spanish|turkish|languages?|locali[sz]ed)\b/i;
const OTHER_THING = /\b(?:beta|courses?|training|vouchers?|discounts?|offers?|promotions?|practice (?:exams?|tests?|assessments?)|learning paths?|labs?)\b/i;

/** A sentence about one language of the exam, or about something that is not the exam. */
const isAboutSomethingElse = (sentence) =>
  LANGUAGE.test(sentence.replace(/\bin all (?:available )?languages\b/i, '')) || OTHER_THING.test(sentence);

/** The exam version a sentence names: `SAP-C02`, or `003` for a page that numbers its versions. */
const versionIn = (sentence) =>
  /\b([A-Z]{2,4}-[A-Z]?\d{2,3})\b/.exec(sentence)?.[1] ?? /\((\d{3})\)/.exec(sentence)?.[1] ?? null;

/** Whether a day can be a coming retirement: today or later, and not years away. */
function isComing(day, today) {
  const ahead = (Date.parse(day) - Date.parse(today)) / DAY_MS;
  return ahead >= 0 && ahead <= FURTHEST_DAYS;
}

function statementIn(sentence) {
  for (const statement of STATEMENTS) {
    const day = isoDay(statement.exec(sentence)?.[1]);
    if (day) return { retiresOn: day, version: versionIn(sentence), evidence: sentence.slice(0, 300) };
  }
  return null;
}

/**
 * What one certification's own page says is coming.
 *
 * @param {string} text the page's words (readableText)
 * @param {string} today `YYYY-MM-DD`
 * @returns {{ found: { retiresOn: string, version: string|null, evidence: string }[], unclear: boolean }}
 *   one entry for each exam version that ends; `unclear` when the page gives one version two days
 */
export function retirementsOnPage(text, today) {
  const byVersion = new Map();
  let unclear = false;
  for (const sentence of sentencesOf(text)) {
    const said = isAboutSomethingElse(sentence) ? null : statementIn(sentence);
    if (!said || !isComing(said.retiresOn, today)) continue;
    const before = byVersion.get(said.version);
    if (before && before.retiresOn !== said.retiresOn) unclear = true;
    else if (!before) byVersion.set(said.version, said);
  }
  return { found: unclear ? [] : [...byVersion.values()], unclear };
}

/** The rows of the first table after the heading with this id: `{ name, url, day }`. */
function tableAfter($, id) {
  const all = $('h2, table').toArray();
  const at = all.findIndex((el) => attrOf(el, 'id') === id);
  const table = at < 0 ? null : all[at + 1];
  if (table?.tagName !== 'table') return null;
  return $('tr')
    .toArray()
    .filter((row) => isInside(row, table))
    .map((row) => {
      const cells = kids(row).filter((cell) => cell.tagName === 'td');
      const link = cells[0] && kids(cells[0]).find((el) => el.tagName === 'a');
      if (cells.length < 2 || !link) return null;
      return { name: $(link).text().trim(), url: attrOf(link, 'href') || '', day: isoDay($(cells[1]).text()) };
    })
    .filter(Boolean);
}

function isInside(node, holder) {
  for (let up = node.parentNode; up; up = up.parentNode) if (up === holder) return true;
  return false;
}

/** A Microsoft Learn address as the site writes it: https, English, no query, one slash at the end. */
export function learnUrl(href) {
  let url;
  try {
    url = new URL(href, MICROSOFT_ORIGIN);
  } catch {
    return null;
  }
  if (url.hostname !== 'learn.microsoft.com' || url.protocol !== 'https:') return null;
  const path = url.pathname.replace(/^\/(?:[a-z]{2}-[a-z]{2}\/)?/i, '/en-us/').replace(/\/*$/, '/');
  return `${MICROSOFT_ORIGIN}${path}`;
}
const MICROSOFT_ORIGIN = 'https://learn.microsoft.com';

/**
 * Microsoft's retirement page: the certifications it has scheduled to retire.
 * Null when the page no longer has the tables this reads, so that a redesign
 * counts as unread instead of as "nothing is retiring". The page always lists
 * what retired lately, so a page with no row at all is not the page we know.
 *
 * @returns {{ name: string, url: string, retiresOn: string, evidence: string }[] | null}
 */
export function microsoftRetirements(html, today) {
  const $ = loadHtml(html);
  const coming = tableAfter($, 'certifications-scheduled-to-retire');
  const past = tableAfter($, 'recently-retired-certifications');
  const rows = [...(coming || []), ...(past || [])];
  if (rows.length === 0 || rows.some((row) => !row.day || !learnUrl(row.url))) return null;
  return (coming || [])
    .filter((row) => isComing(row.day, today))
    .map((row) => ({
      name: row.name.replace(/^(?:Microsoft|GitHub) Certified: /, ''),
      url: learnUrl(row.url),
      retiresOn: row.day,
      evidence: `Certifications scheduled to retire: ${row.name}, ${row.day}`,
    }));
}

/**
 * The one exam code a Microsoft certification page gives: in its own tag
 * (`exam.az-400`), or else in its words ("Exam MB-330 study guide"). Null
 * when it gives none, or several to choose from.
 */
export function microsoftExamCode(html) {
  const $ = loadHtml(html);
  const tagged = $('meta[name="learn_exam"]')
    .toArray()
    .map((el) => /^exam\.([a-z]{2,3}-\d{3})$/i.exec(attrOf(el, 'content') || '')?.[1]);
  const worded = [...readableText(html).matchAll(/\bExam ([A-Z]{2,3}-\d{3})\b/g)].map((match) => match[1]);
  const codes = new Set((tagged.some(Boolean) ? tagged.filter(Boolean) : worded).map((code) => code.toUpperCase()));
  return codes.size === 1 ? [...codes][0] : null;
}
