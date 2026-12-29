/**
 * The retirements Microsoft has scheduled, for the Learn catalogue updater.
 *
 * Neither the certifications poster nor the browse API says that an exam is
 * retiring, so until 2026-12-29 the weekly run could not know: AZ-400 and
 * MB-330 still read "active" weeks after Microsoft had dated their
 * retirement. Microsoft keeps every date it has announced on one page, and
 * this reads that page with the same code the site's daily check uses
 * (functions/src/lib/cert-retirements/microsoft.js).
 *
 * That page is the vendor's own statement, so its date wins over the file's,
 * unlike a poster's (rule 3).
 */
import {
  learnUrl,
  microsoftRetirements,
} from '../../functions/src/lib/cert-retirements/microsoft.js';
import { MICROSOFT_LIST_URL } from '../../functions/src/lib/cert-retirements/pages.js';

export { MICROSOFT_LIST_URL };

/** The rows of Microsoft's page still to come, or null when the page is not the one this knows. */
export const scheduledRetirements = microsoftRetirements;

/** Whether a row can still be retired: one already past its last day cannot. */
const isCurrent = (cert, today) =>
  cert.expiryDate ? cert.expiryDate >= today : cert.status !== 'retired';

/**
 * The certifications with Microsoft's dates on them. A dated row is stored
 * `retired` with the day it was read on (`statusReadDate`), which the pages
 * show as "Retiring" until the last day and as "Retired" after it, with no
 * second edit (lib/certStatusRules.js, rule 2).
 *
 * @param {object[]} certifications
 * @param {{ name: string, url: string, retiresOn: string }[]} retirements
 * @param {string} today `YYYY-MM-DD`
 * @param {string[]} report lines for the pull request
 */
export function withRetirements(certifications, retirements, today, report) {
  const dates = new Map(retirements.map(({ url, retiresOn }) => [url, retiresOn]));
  const placed = new Set();
  const next = certifications.map((cert) => {
    const url = isCurrent(cert, today) ? learnUrl(cert.learnUrl) : null;
    const retiresOn = url && dates.get(url);
    if (retiresOn) placed.add(url);
    else if (cert.statusReadDate && cert.expiryDate >= today) {
      report.push(
        `${cert.code}: the file has retirement date ${cert.expiryDate}, which Microsoft's retirement page does not list; kept the file's value.`
      );
    }
    if (!retiresOn || cert.expiryDate === retiresOn) return cert;
    return placeAfterStatus(cert, { expiryDate: retiresOn, statusReadDate: today });
  });
  for (const { name, url, retiresOn } of retirements) {
    if (!placed.has(url)) {
      report.push(`${name} retires on ${retiresOn}, but the catalogue has no current row for it.`);
    }
  }
  return next;
}

/** The row stored as retired, with its dates written where every other row has them. */
function placeAfterStatus(cert, dates) {
  const { expiryDate: _day, statusReadDate: _read, ...rest } = cert;
  return Object.fromEntries(
    Object.entries(rest).flatMap(([key, value]) =>
      key === 'status' ? [['status', 'retired'], ...Object.entries(dates)] : [[key, value]]
    )
  );
}
