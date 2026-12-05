/**
 * Counting for the Health page's Security findings tab, split from
 * aikido-summary.js so the HTTP handler and the arithmetic each stay small.
 *
 * Pure functions: Aikido issue rows in, totals out. The only fields ever read
 * from an issue are severity, type, rule, the name of where it was found and
 * its remediation deadline; `minimalIssue` drops everything else as soon as
 * the export is parsed, so a fix text, file path, package, commit or line is
 * never cached, returned or logged.
 */

export const TOP_LIMIT = 10;

/** Aikido's severities, most severe first. */
export const SEVERITIES = Object.freeze(["critical", "high", "medium", "low"]);

const text = (value, fallback = "") =>
  typeof value === "string" && value ? value : fallback;

const rank = (severity) => {
  const index = SEVERITIES.indexOf(severity);
  return index === -1 ? SEVERITIES.length : index;
};

const zeroBySeverity = () =>
  Object.fromEntries(SEVERITIES.map((severity) => [severity, 0]));

/** Aikido's location fields, in the order they are tried. */
const LOCATION_FIELDS = Object.freeze([
  ["code_repo_name", "code"],
  ["container_repo_name", "container"],
  ["domain_name", "domain"],
  ["virtual_machine_name", "vm"],
]);

/** Where an issue was found, as `{ name, kind }`. The first named location wins. */
function locationOf(issue) {
  const found = LOCATION_FIELDS.find(([field]) => text(issue?.[field]));
  if (found) return { name: issue[found[0]], kind: found[1] };
  return issue?.type === "cloud"
    ? { name: "Cloud", kind: "cloud" }
    : { name: "", kind: "other" };
}

/** The only fields kept from an Aikido issue. */
export const minimalIssue = (issue) => ({
  severity: text(issue?.severity, "unknown"),
  type: text(issue?.type, "unknown"),
  rule: text(issue?.rule, "unknown"),
  location: locationOf(issue),
  remediateBy: Number.isFinite(issue?.sla_remediate_by)
    ? issue.sla_remediate_by
    : null,
});

function tally(map, key, severity, seed) {
  if (!map.has(key)) map.set(key, { key, ...seed(), severity, count: 0 });
  const entry = map.get(key);
  entry.count += 1;
  if (rank(severity) < rank(entry.severity)) entry.severity = severity;
}

const topOf = (map) =>
  [...map.values()]
    .sort(
      (a, b) =>
        rank(a.severity) - rank(b.severity) ||
        b.count - a.count ||
        a.key.localeCompare(b.key),
    )
    .slice(0, TOP_LIMIT)
    .map(({ key, ...rest }) => rest);

/**
 * Condense minimal issues into totals. `bySeverity` always has exactly the
 * four SEVERITIES keys; an issue outside them is counted in `total` and
 * `unclassified`. `overdue` counts issues whose remediation deadline (Unix
 * seconds) is before `nowMs`.
 *
 * @param {ReadonlyArray<ReturnType<typeof minimalIssue>>} issues
 * @param {number} nowMs
 */
export function summarizeIssues(issues, nowMs) {
  const bySeverity = zeroBySeverity();
  // No prototype: a type named like `constructor` or `__proto__` (external
  // data) is counted like any other instead of reading an inherited value.
  const byType = Object.create(null);
  let unclassified = 0;
  let overdue = 0;
  const rules = new Map();
  const locations = new Map();

  for (const { severity, type, rule, location, remediateBy } of issues) {
    if (SEVERITIES.includes(severity)) bySeverity[severity] += 1;
    else unclassified += 1;
    byType[type] = (byType[type] ?? 0) + 1;
    if (remediateBy !== null && remediateBy * 1000 < nowMs) overdue += 1;
    // JSON pairs, not `a:b`: a name with a colon in it cannot merge with another.
    tally(rules, JSON.stringify([type, rule]), severity, () => ({ rule, type }));
    if (location.name)
      tally(locations, JSON.stringify([location.kind, location.name]), severity, () => ({
        ...location,
      }));
  }

  return {
    total: issues.length,
    bySeverity,
    unclassified,
    byType,
    overdue,
    topRules: topOf(rules),
    topLocations: topOf(locations),
  };
}

export { text };
