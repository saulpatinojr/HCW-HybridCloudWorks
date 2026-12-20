/**
 * MigrateOrchestrator App pages on the documentation site must keep saying
 * what the App's code does.
 *
 * Until 2026-12-20 the App repository (saulpatinojr/HCW-MigrateOrchestrator_App)
 * held its deployment guide and decision records in its own docs/ folder, and
 * three of its security tests (cors-allow-list, self-approval-default and
 * terraform-role-and-firewalls) checked those pages against the code. The
 * owner moved the pages here, to docs/apps/migrate-orchestrator/, so the App's
 * tests can no longer read them. This file makes the same checks of the
 * pages, word for word where it can. The App's tests still check the code
 * side of each fact; when one changes there, change the page here and this
 * file with it.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const SECTION = join(REPO, 'docs', 'apps', 'migrate-orchestrator');
const read = (path) => readFileSync(join(SECTION, path), 'utf8').replace(/\r\n/g, '\n');
// A decision record is found by its number, so a reworded title does not break the check.
const decision = (number) => {
  const name = readdirSync(join(SECTION, 'decisions')).find((file) => file.startsWith(`${number}-`));
  if (!name) throw new Error(`no decision record ${number} in docs/apps/migrate-orchestrator/decisions/`);
  return read(join('decisions', name));
};

const GUIDE = 'appliance-deployment.md';
const OPT_OUT = 'AMO_ALLOW_SELF_APPROVAL';

// Pages an operator follows. Decision records, the decision log and the
// history pages are records of their day and may discuss a wildcard.
const listPages = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? listPages(join(dir, entry.name)) : entry.name.endsWith('.md') ? [join(dir, entry.name)] : [],
  );
const HISTORICAL = [/^decisions\//, /^history\//, /^decision-log\.md$/];
const operatorPages = listPages(SECTION)
  .map((file) => relative(SECTION, file).split('\\').join('/'))
  .filter((file) => !HISTORICAL.some((rx) => rx.test(file)));

/** Sentences that tell a reader to allow every origin (the App's own list). */
const WILDCARD_ADVICE = [
  /\b(set|use|add|put|allow|enable|configure)\b[^.\n]{0,60}(AMO_ALLOWED_ORIGINS|allowed[- ]origins?|cors)[^.\n]{0,40}(=|to|as)\s*`?\*`?(\s|$|[.,;`])/i,
  /\ballow (all|any|every) origins?\b/i,
  /Access-Control-Allow-Origin:\s*\*/i,
];
const adviceIn = (text) =>
  text.split('\n').flatMap((line, i) => (WILDCARD_ADVICE.some((rx) => rx.test(line)) ? [`line ${i + 1}: ${line.trim().slice(0, 140)}`] : []));

describe('cross-origin allow-list (ADR-0033)', () => {
  it('the deployment guide documents AMO_ALLOWED_ORIGINS with its rules', () => {
    const guide = read(GUIDE);
    expect(guide).toMatch(/AMO_ALLOWED_ORIGINS/);
    expect(guide).toMatch(/ADR-0033/);
    expect(guide).toMatch(/comma-separated list of exact origins/);
    expect(guide).toMatch(/no path, no trailing slash/);
    expect(guide, 'plain http is for loopback only').toMatch(/`http:\/\/` is accepted only for a web UI on your own machine/);
    expect(guide, 'it says a wildcard is refused').toMatch(/wildcard/i);
    expect(guide).toMatch(/no cookies or other\s+credentials are ever allowed/);
    expect(guide, 'the Static Web Apps option stays marked untested').toMatch(/untested/i);
    expect(guide).toMatch(/45 seconds/);
  });

  it('ADR-0033 allows plain http only for a loopback host', () => {
    expect(decision('0033')).toMatch(/Plain `http` is accepted \*\*only for a loopback host\*\*/);
  });

  it('every operator page that names the variable names it exactly, and none advises a wildcard', () => {
    const text = Object.fromEntries(operatorPages.map((file) => [file, read(file)]));
    const mentions = operatorPages.filter((file) => /AMO_ALLOWED_ORIGIN/.test(text[file]));
    expect(mentions).toContain(GUIDE);
    for (const file of mentions) expect(text[file], `${file}: a misspelt variable name`).not.toMatch(/AMO_ALLOWED_ORIGIN(?!S\b)/);
    const hits = operatorPages.flatMap((file) => adviceIn(text[file]).map((hit) => `${file} ${hit}`));
    expect(hits, 'no page may suggest allowing every origin').toEqual([]);
  });

  it('the wildcard detector notices advice and leaves the statement that a wildcard is refused alone', () => {
    expect(adviceIn('Set AMO_ALLOWED_ORIGINS to `*` while testing.')).toHaveLength(1);
    expect(adviceIn('Allow all origins on the API.')).toHaveLength(1);
    expect(adviceIn('Access-Control-Allow-Origin: *')).toHaveLength(1);
    expect(adviceIn('A wildcard (`*`), `null` or a malformed entry makes the API refuse to start.')).toHaveLength(0);
  });
});

describe('two-person approval (ADR-0031)', () => {
  it('the deployment guide names the rule and the opt-out', () => {
    const guide = read(GUIDE);
    expect(guide).toMatch(new RegExp(OPT_OUT));
    expect(guide).toMatch(/two-person/i);
  });

  it('ADR-0031 names the opt-out and no longer records the old limitation', () => {
    const adr = decision('0031');
    expect(adr).toMatch(new RegExp(OPT_OUT));
    expect(adr, 'the known limitation was replaced').not.toMatch(/so there is no separation of duties yet/);
  });
});

describe('app roles in the deployment guide', () => {
  const guide = read(GUIDE);
  const row = (role) => guide.split('\n').find((line) => line.startsWith('| `' + role + '` |')) ?? '';

  it('Migration.Execute can commit a cutover and Migration.Execute.Destructive cannot', () => {
    expect(row('Migration.Execute'), 'the guide must say Execute can commit').toContain('commit (approval `data-cutover`)');
    expect(row('Migration.Execute.Destructive'), 'the guide must not give commit to Destructive').not.toMatch(/commit/i);
  });

  it('a signed-in user without a role is refused, not given discovery', () => {
    expect(guide, 'the guide still maps no role to discovery').not.toMatch(/signed in, no role\)\s*\|\s*discovery/);
    expect(guide).toMatch(/no role[\s\S]{0,200}403|403[\s\S]{0,200}no (app )?role/i);
  });
});
