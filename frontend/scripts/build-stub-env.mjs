#!/usr/bin/env node
/**
 * Build the site with the placeholder sign-in settings the admin browser
 * tests use (e2e/fixtures/stub-build-env.js), for the contrast scan
 * (`npm run a11y:contrast`), which signs in to admin pages with the same
 * test sign-in helper. A plain `npm run build` has no sign-in settings, so
 * the scan's admin pages would wait for a sign-in that never comes (#1953).
 *
 * This bundle is for local checks only: it names no real directory or API,
 * and nothing deploys it. A local frontend/.env still wins over these values
 * (vite.config.js reads it last); the test helper then refuses the real
 * tenant and the admin pages fail rather than reach a real sign-in.
 */
import { spawnSync } from 'node:child_process';
import { STUB_BUILD_ENV } from '../e2e/fixtures/stub-build-env.js';

const result = spawnSync('npm', ['run', 'build'], {
  stdio: 'inherit',
  env: { ...process.env, ...STUB_BUILD_ENV },
  shell: process.platform === 'win32',
});
process.exit(result.status ?? 1);
