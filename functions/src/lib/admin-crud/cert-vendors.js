/**
 * Which vendor a certification's issuer belongs to.
 *
 * A certification is saved with its issuer's name and no vendor: the site
 * works the vendor out from the issuer each time it shows one. The browser's
 * list is frontend/src/lib/certIssuers.js (`ISSUERS`, `getVendorForIssuer`).
 * This is the server's copy of the same list and rule, so the server can
 * file a certification under the vendor the Certifications page shows it
 * under. frontend/src/lib/certIssuers.test.js fails when the two differ, so
 * change this file first and the browser's list with it.
 *
 * This file imports nothing, so that browser test can read it.
 */

/** Each issuer the site knows: its name, the other names it goes by, and its vendor key. */
export const ISSUER_VENDORS = Object.freeze([
  { name: 'Amazon Web Services', aliases: ['aws', 'amazon', 'amazon web services'], vendor: 'aws' },
  { name: 'Microsoft', aliases: ['microsoft', 'ms', 'microsoft corporation'], vendor: 'azure' },
  { name: 'Google Cloud', aliases: ['google cloud', 'gcp', 'google'], vendor: 'gcp' },
  { name: 'HashiCorp', aliases: ['hashicorp'], vendor: 'other' },
  { name: 'CNCF', aliases: ['cncf', 'linux foundation', 'kubernetes'], vendor: 'other' },
  { name: 'CompTIA', aliases: ['comptia'], vendor: 'other' },
  { name: 'Cisco', aliases: ['cisco'], vendor: 'other' },
  { name: 'Anthropic', aliases: ['anthropic', 'anthropic pbc', 'claude'], vendor: 'other' },
  { name: '(ISC)²', aliases: ['isc2', '(isc)2', '(isc)²', 'isc squared'], vendor: 'other' },
]);

const lower = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : '');

const namesOf = (issuer) => [issuer.name, ...issuer.aliases].map(lower).filter(Boolean);

/** True when the typed issuer starts with, ends with or holds the known name as a whole word. */
const mentions = (typed, known) =>
  typed.startsWith(`${known} `) || typed.endsWith(` ${known}`) || typed.split(/\s+/).includes(known);

/**
 * The vendor key of an issuer's name ('aws', 'azure', 'gcp'), or 'other'
 * when the name is empty or belongs to no vendor on the list. An exact name
 * or alias is tried first; a longer name that holds one as a whole word
 * ("Example Vendor Training") is then filed under the same vendor.
 *
 * @param {unknown} issuerName
 * @returns {string}
 */
export function vendorForIssuer(issuerName) {
  const typed = lower(issuerName);
  if (!typed) return 'other';
  const exact = ISSUER_VENDORS.find((issuer) => namesOf(issuer).includes(typed));
  if (exact) return exact.vendor;
  const loose = ISSUER_VENDORS.find((issuer) => namesOf(issuer).some((known) => mentions(typed, known)));
  return loose?.vendor ?? 'other';
}
