/**
 * The certifications a provider is retiring, for its Learn page.
 *
 * Two sources, joined here. The catalogue in src/data carries the dates that
 * were in it when the site was built. The server reads the providers' own
 * pages every day (functions/src/lib/cert-retirements) and answers what they
 * say now, through GET public/cert-retirements. What the server read wins,
 * because it is newer; when it cannot be reached the catalogue stands.
 *
 * Every function is pure, and every day is a `YYYY-MM-DD` string.
 */
import { deriveStatus, formatIsoDate, isIsoDate } from './certStatus';

/** How each provider announces a retirement, in one or two sentences, and the page that does. */
export const RETIREMENT_SOURCES = Object.freeze({
  azure: {
    words: 'Microsoft lists every retirement it has scheduled for the next twelve months.',
    label: 'See Microsoft’s list',
    url: 'https://learn.microsoft.com/en-us/credentials/support/credential-retirement',
  },
  aws: {
    words:
      'AWS keeps no list of coming retirements. It puts the last day on the exam’s own page, so each page is read.',
  },
  gcp: {
    words:
      'Google Cloud keeps no list of coming retirements, so each certification’s own page is read.',
  },
  github: {
    words:
      'GitHub puts the last day on the certification’s own page on Microsoft Learn, so each page is read.',
  },
  terraform: {
    words: 'HashiCorp keeps no list of coming retirements, so each exam’s own page is read.',
  },
  vmware: {
    words:
      'Broadcom lists VMware exams only once they have retired, so each certification’s own page is read.',
  },
  ansible: {
    words:
      'Red Hat marks an exam as retired without giving a day first, so each exam’s own page is read.',
  },
  finops: {
    words:
      'The FinOps Foundation keeps no list of coming retirements, so each certification’s own page is read.',
  },
  docker: {
    words:
      'Docker runs no exam of its own. The page read is Mirantis’, for the Docker Certified Associate.',
  },
});

const liveItems = (live) =>
  (Array.isArray(live?.items) ? live.items : []).filter(
    (item) => item?.name && isIsoDate(item.retiresOn) && /^https:\/\//.test(item.url || '')
  );

/** The item for a row: by exam code, or by the certification's page for an item the server has no code for. */
const itemFor = (cert, items) =>
  items.find((item) => item.code && item.code === cert.code) ??
  items.find((item) => !item.code && item.url === cert.learnUrl && cert.status !== 'retired');

/**
 * The catalogue with today's dates on it, so a card's badge says "Retiring"
 * as soon as the provider does. A row nothing is known about is unchanged.
 */
export function withRetirementDates(certifications, live) {
  const items = liveItems(live);
  if (items.length === 0) return certifications;
  return certifications.map((cert) => {
    const item = itemFor(cert, items);
    if (!item || (item.retiresOn === cert.expiryDate && cert.statusReadDate)) return cert;
    const { retiredDate: _past, statusReadDate: _read, ...rest } = cert;
    return { ...rest, status: 'active', expiryDate: item.retiresOn };
  });
}

const doubtOf = ({ inEnglish, otherDay }) => ({
  inEnglish: inEnglish === true,
  otherDay: otherDay ?? null,
});

/**
 * What is retiring, soonest first: `{ code, name, retiresOn, inEnglish, otherDay, url, replacement }`.
 * `inEnglish` says the day is for the English exam alone, and `otherDay` is
 * another last day the provider's page gives, so the page can show the doubt.
 *
 * @param {object[]} certifications the catalogue, with today's dates on it (withRetirementDates)
 * @param {object|null} live the server's answer, for what is not in the catalogue
 * @param {string} today `YYYY-MM-DD`
 */
export function retiringCertifications(certifications, live, today) {
  const rows = certifications
    .filter((cert) => deriveStatus(cert, today) === 'expiring' && isIsoDate(cert.expiryDate))
    .map((cert) => {
      const item = itemFor(cert, liveItems(live));
      return {
        code: cert.code,
        name: cert.title,
        retiresOn: cert.expiryDate,
        ...doubtOf(item ?? { otherDay: cert.otherLastDay }),
        url: item?.url ?? cert.learnUrl,
        replacement: cert.replacement?.code ?? cert.replacedBy?.toUpperCase() ?? null,
      };
    });
  const known = new Set(rows.flatMap(({ code, url, retiresOn }) => [code, `${url} ${retiresOn}`]));
  const others = liveItems(live)
    .filter(
      (item) =>
        item.retiresOn >= today &&
        !known.has(item.code) &&
        (item.code || !known.has(`${item.url} ${item.retiresOn}`))
    )
    .map(({ code, name, retiresOn, url, ...said }) => ({
      code,
      name,
      retiresOn,
      ...doubtOf(said),
      url,
      replacement: null,
    }));
  return [...rows, ...others].sort(
    (a, b) => a.retiresOn.localeCompare(b.retiresOn) || a.name.localeCompare(b.name)
  );
}

/** Words for a second last day on the provider's page, or null when it gives one: `Sep 28, 2026, in English`. */
export function otherDayWords(otherDay) {
  if (!isIsoDate(otherDay?.date)) return null;
  return `${formatIsoDate(otherDay.date)}${otherDay.inEnglish ? ', in English' : ''}`;
}

/** "today", "tomorrow" or "in 34 days". */
export function daysLeftWords(days) {
  if (days === 0) return 'today';
  return days === 1 ? 'tomorrow' : `in ${days} days`;
}

/**
 * The retirements the timeline does not have yet, as timeline entries: one
 * for each retiring certification that no `known` retirement entry names.
 */
export function retirementEvents(retiring, known) {
  const named = new Set(
    known
      .filter(({ type }) => type === 'retirement')
      .flatMap(({ certCode, certCodes }) => [certCode, ...(certCodes || [])])
  );
  return retiring
    .filter(({ code }) => code && !named.has(code))
    .map(({ code, name, retiresOn, url }) => ({
      id: `${code.toLowerCase()}-retires`,
      date: retiresOn,
      type: 'retirement',
      certCode: code,
      title: `${code} Retires`,
      description: `${name} (${code}) retires. This is the last day to take the exam.`,
      sourceUrl: url,
    }));
}
