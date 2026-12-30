/**
 * Which rows of a certification catalogue a person could book today.
 *
 * One rule, read by the Learn index (`pages/shared/EducationIndexPage.jsx`,
 * which re-exports both names) and by the provider hubs' figures and
 * certification paths (`pages/shared/landing/hubFigures.js`), so the two
 * cannot count differently.
 */
import { deriveStatus } from './certStatusRules.js';

/**
 * Statuses that mean "you can book this exam today", in the order a reader
 * should meet them. `expiring` is here on purpose: a published retirement date
 * does not close the exam, and leaving those rows out would have hidden seven
 * exams that can still be sat (AWS DVA-C02 and SAP-C02 among them).
 *
 * The map's value is the word printed beside the code, or null when the row
 * needs no qualifier. A word rather than a colour, so nothing on the page is
 * signalled by colour alone.
 */
export const AVAILABLE_STATUS_WORD = Object.freeze({
  active: null,
  expiring: 'retiring',
  beta: 'beta',
});

/**
 * The rows of a catalogue a person could book today, `featured` first and
 * otherwise in catalogue order. Stable: `sort` is only ever asked about the
 * featured flag, so equal rows keep the order the maintainer put them in.
 */
export function availableCertifications(certifications = [], today) {
  return [...certifications]
    .filter((cert) => AVAILABLE_STATUS_WORD[deriveStatus(cert, today)] !== undefined)
    .sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)));
}
