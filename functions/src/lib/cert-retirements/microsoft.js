/**
 * cert-retirements/microsoft.js: reads Microsoft's own retirement page, and
 * the exam code on a Microsoft certification page. Pure, like dates.js: HTML
 * in, what it says out. The weekly catalogue update reads the page with this
 * same code (frontend/scripts/applied-skills-retirements.mjs).
 */
import { loadHtml } from '../html.js';
import { isComing, isoDay, readableText } from './dates.js';

const MICROSOFT_ORIGIN = 'https://learn.microsoft.com';

// A parsed page's nodes are parse5's own (see lib/html.js).
const kids = (node) => node.childNodes || [];
const attrOf = (node, name) => node.attrs?.find((attr) => attr.name === name)?.value;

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
