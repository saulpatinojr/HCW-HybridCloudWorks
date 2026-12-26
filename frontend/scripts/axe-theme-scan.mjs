#!/usr/bin/env node
/**
 * Site-wide accessibility contrast scanner.
 *
 * Opens the public routes listed below (ROUTES) in both light and dark
 * themes, then signs in to one admin Page from every Blade (a Blade is a
 * group in the admin sidebar; the list and its made-up records are
 * e2e/fixtures/contrast-pages.js), runs axe-core (WCAG 2.0/2.1 A + AA) on
 * each, and writes:
 *   - documentation/reports/axe-theme-scan.json   (full violations payload)
 *   - documentation/reports/axe-theme-scan.md     (human-readable summary)
 *
 * Exits non-zero if any color-contrast violation is found, so CI can gate on it.
 * How one page is opened and checked is in axe-theme-pages.mjs.
 *
 * Usage:
 *   # Build with the test sign-in settings (e2e/fixtures/stub-build-env.js),
 *   # so the admin pages can be opened with the stubbed sign-in, then start a
 *   # preview server (or set BASE_URL):
 *   npm run a11y:build && npm run preview &
 *   node scripts/axe-theme-scan.mjs
 *
 * Env:
 *   BASE_URL              default: http://127.0.0.1:4173
 *   AXE_FAIL_ON           rules that should fail the run, comma separated
 *                         default: color-contrast
 *   AXE_INCLUDE_INCOMPLETE 'true' to count "incomplete" as violations too
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { SCANNED_ADMIN_PAGES } from '../e2e/fixtures/contrast-pages.js';
import { buildMarkdown, undecidedContrast } from './axe-theme-report.mjs';
import { BASE_URL, openThemeContext, scanAdminRoute, scanPublicRoute } from './axe-theme-pages.mjs';

const FAIL_ON = (process.env.AXE_FAIL_ON || 'color-contrast')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const INCLUDE_INCOMPLETE = process.env.AXE_INCLUDE_INCOMPLETE === 'true';

const PROVIDERS = ['aws', 'azure', 'gcp', 'github', 'terraform', 'finops'];

// The public routes the scan opens (no sign-in needed). The providers above
// have the full set of subpages. Docker, VMware and Ansible do not, so the
// routes of theirs the scan opens are listed one by one (#2041); their other
// pages (the VMware and Ansible landing pages, blogs and code pages) are not
// in the list yet.
const ROUTES = [
  '/',
  '/about',
  '/speaking',
  '/certifications',
  '/login',
  '/not-found-deliberate',
  // The Learn index (its catalogue lines failed contrast until 2026-09-29).
  '/education',
  // Provider landing + standard subpages
  ...PROVIDERS.flatMap((p) => [
    `/${p}`,
    `/${p}/blog`,
    `/${p}/architecture-designs`,
    `/${p}/frameworks`,
    `/${p}/code`,
    `/${p}/education`,
    `/${p}/audio`,
    `/${p}/news`,
  ]),
  // Providers with only some of the subpages above
  '/docker',
  '/docker/education',
  '/vmware/education',
  '/ansible/education',
  // Provider-specific extras
  '/azure/frameworks-pillars',
  '/finops/tools',
  '/finops/focus',
  '/finops/architectures',
  '/terraform/code',
  '/terraform/modules',
  '/terraform/tools',
  '/github/workflows',
  '/github/code',
  '/github/tools',
  // Tools
  '/tools',
  '/tools/migration',
  '/tools/comparison',
  '/tools/resources',
  '/tools/decisions',
  // Templates
  '/templates/framework',
  '/templates/architecture',
  '/templates/blog',
  '/templates/coder-corner',
  '/templates/rosetta-stone',
];

const THEMES = ['light', 'dark'];

/** Every route, public then admin, in one theme. */
async function scanTheme(browser, theme) {
  const results = [];
  const context = await openThemeContext(browser, theme);
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);

  for (const route of ROUTES) results.push(await scanPublicRoute(page, theme, route));
  for (const scanned of SCANNED_ADMIN_PAGES) {
    results.push(await scanAdminRoute(context, theme, scanned));
  }

  await context.close();
  return results;
}

/**
 * Say how much text the checker could not judge. Text over a picture or a
 * gradient has no single background colour, and a single letter is too
 * short for axe to be sure it is text; axe marks both "incomplete" and
 * neither passes nor fails them. "Contrast violation nodes: 0" therefore
 * counts only what axe could decide; these two numbers are the rest. They
 * are printed, not failed on (AXE_INCLUDE_INCOMPLETE=true fails the run on
 * any undecided result, of this rule or another).
 */
function printUndecided(results) {
  const adminRoutes = SCANNED_ADMIN_PAGES.map((scanned) => scanned.route);
  const { admin, publicPages } = undecidedContrast(results, adminRoutes);
  console.log(
    `Contrast the checker could not decide (not failed): admin Pages ${admin}, public pages ${publicPages}`
  );
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const results = [];
  const startedAt = new Date().toISOString();

  try {
    for (const theme of THEMES) results.push(...(await scanTheme(browser, theme)));
  } finally {
    await browser.close();
  }

  const reportDir = path.join('documentation', 'reports');
  await fs.mkdir(reportDir, { recursive: true });
  await fs.writeFile(
    path.join(reportDir, 'axe-theme-scan.json'),
    JSON.stringify({ startedAt, baseUrl: BASE_URL, results }, null, 2)
  );

  const allRoutesCount = ROUTES.length + SCANNED_ADMIN_PAGES.length;
  const { markdown, totalContrast, totalAll } = buildMarkdown(results, {
    startedAt,
    baseUrl: BASE_URL,
    routeCount: allRoutesCount,
    themeCount: THEMES.length,
  });
  await fs.writeFile(path.join(reportDir, 'axe-theme-scan.md'), markdown);

  // Console output (kept short)
  const failures = results.flatMap((r) =>
    r.violations
      .filter((v) => FAIL_ON.includes(v.id))
      .map((v) => ({ theme: r.theme, route: r.route, id: v.id, nodes: v.nodeCount }))
  );
  const errors = results.filter((r) => r.error);
  const incompleteCount = INCLUDE_INCOMPLETE
    ? results.reduce((n, r) => n + r.incomplete.reduce((m, v) => m + v.nodeCount, 0), 0)
    : 0;

  console.log(`Routes scanned: ${allRoutesCount} × ${THEMES.length}`);
  console.log(`Contrast violation nodes: ${totalContrast}`);
  printUndecided(results);
  console.log(`Other violation nodes: ${totalAll - totalContrast}`);
  if (errors.length > 0) {
    console.error(`Route errors: ${errors.length}`);
    for (const e of errors) {
      console.error(`  - [${e.theme}] ${e.route}: ${e.error}`);
    }
  }
  console.log(`Reports written to: ${reportDir}/axe-theme-scan.{json,md}`);

  if (failures.length > 0 || incompleteCount > 0 || errors.length > 0) {
    console.error(
      `\nFAIL: Scan encountered failures (failures: ${failures.length}, incomplete: ${incompleteCount}, errors: ${errors.length}).`
    );
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
