/**
 * The Security findings tab's pure half: reading the summary that
 * `GET cms/security-findings` answers, and the report lines built from it.
 *
 * The route answers counts, rule names, issue types, severities and the names
 * of the places findings were seen (a repository, an image, a domain) only,
 * never a finding's text or code, so nothing here has finding text to show,
 * and nothing here invents any.
 */

import { safeHref } from './codeQuality';

export { safeHref };

/** Aikido's severities, worst first. The route always sends exactly these keys. */
export const SEVERITIES = Object.freeze(['critical', 'high', 'medium', 'low']);

/** Aikido's issue types, in plain words. A type not listed shows as its own key. */
export const TYPE_LABELS = Object.freeze({
  open_source: 'Open-source dependencies',
  leaked_secret: 'Leaked secrets',
  sast: 'Code (static analysis)',
  iac: 'Infrastructure as code',
  cloud: 'Cloud configuration',
  docker_container: 'Container images',
  eol: 'End-of-life runtimes',
  malware: 'Malware in dependencies',
  license: 'Licence problems',
  scm_security: 'Source control settings',
  surface_monitoring: 'Exposed web surface',
});

/** What kind of place a location is, in plain words. */
export const LOCATION_KIND_LABELS = Object.freeze({
  code: 'Code repository',
  container: 'Container image',
  domain: 'Domain',
  cloud: 'Cloud account',
  vm: 'Virtual machine',
  other: 'Other',
});

const own = (table, key) =>
  typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key);

/** A type's plain label, or the raw key for a type this page does not know. */
export function typeLabel(type) {
  if (own(TYPE_LABELS, type)) return TYPE_LABELS[type];
  return typeof type === 'string' && type ? type : 'unknown';
}

/** A location kind's plain label, or the raw value for one this page does not know. */
export function locationKindLabel(kind) {
  if (own(LOCATION_KIND_LABELS, kind)) return LOCATION_KIND_LABELS[kind];
  return typeof kind === 'string' && kind ? kind : 'Other';
}

const count = (value) => (Number.isFinite(value) ? value : 0);

/** `critical 1, high 2, medium 0, low 0` for a by-severity object. */
export function severitySummary(bySeverity) {
  return SEVERITIES.map((severity) => `${severity} ${count(bySeverity?.[severity])}`).join(', ');
}

/** Type rows, largest first, ties by label so the order is stable. */
export function typeRows(byType) {
  if (!byType || typeof byType !== 'object') return [];
  return Object.entries(byType)
    .map(([type, value]) => ({ type, label: typeLabel(type), count: count(value) }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

const TRUNCATED_NOTES = Object.freeze({
  rows: 'Aikido has more open issues than the server reads at once, so the real totals may be higher.',
});

/** The warning for a cut-short read, or null for a complete one. */
export function truncatedNote(truncated) {
  return own(TRUNCATED_NOTES, truncated) ? TRUNCATED_NOTES[truncated] : null;
}

function successReportLines(data) {
  const unclassified = count(data.unclassified) > 0 ? `, unclassified ${data.unclassified}` : '';
  const types = typeRows(data.byType);
  const rules = (Array.isArray(data.topRules) ? data.topRules : []).slice(0, 5);
  const note = truncatedNote(data.truncated);
  return [
    '### Security findings — Aikido',
    '',
    `- As of: ${data.fetchedAt || data.cachedAt || 'unknown'}`,
    `- Open findings: ${count(data.total)} (${severitySummary(data.bySeverity)}${unclassified})`,
    `- Past due: ${count(data.overdue)}`,
    `- By type: ${types.length ? types.map((row) => `${row.label} ${row.count}`).join(', ') : 'none'}`,
    ...(note ? [`- Note: ${note}`] : []),
    '- Top rules:',
    ...(rules.length
      ? rules.map(
          (row) => `  - ${row.rule} (${typeLabel(row.type)}, ${row.severity}) — ${count(row.count)}`
        )
      : ['  - none']),
  ];
}

/**
 * The report's Security findings section: the summary when the tab's read
 * landed in this session, and one line saying so when it did not.
 */
export function securityFindingsReportLines(data) {
  if (data?.ok !== true) return ['Security findings: not loaded in this session.'];
  return successReportLines(data);
}

/** The diagnostics report with the Security findings section appended. */
export function withSecurityFindings(report, data) {
  return [report, '', ...securityFindingsReportLines(data)].join('\n');
}
