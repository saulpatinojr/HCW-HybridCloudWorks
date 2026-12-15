/**
 * Contract test: GitHub Ruleset required contexts equal CI job names (#982).
 *
 * ## What this protects
 *
 * Repository ruleset 20680114 enforces `required_status_checks` on `main`
 * (not strict since 2026-12-15: a branch need not be up to date to merge).
 *
 * If a job name is renamed in a workflow file without updating the ruleset,
 * pull requests will wait forever on an expected context that is never reported.
 * Conversely, if a required check is removed from the ruleset, an essential gate
 * could be silently dropped.
 *
 * Like `scripts/workflow-write-permissions.test.mjs` and `scripts/oidc-subjects.test.mjs`,
 * this list represents the canonical offline tripwire for required branch protection
 * rulesets without requiring external network API calls during unit tests.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const workflowsDir = join(here, '..', '.github', 'workflows');

/**
 * The list the ruleset requires since the owner applied it on 2026-11-04 for
 * #1545 (the payload and the cut-over steps are in
 * docs/runbooks/required-checks.md). `gate` stands for every job in ci.yml;
 * the other four are jobs of workflows that are still separate. The fifteen
 * contexts it named before (the ten single CI job names, the three CodeQL
 * `Analyze …` contexts and two of these) are no longer required. CodeQL runs
 * on pull requests again since the owner's decision of 2026-11-24, as an
 * advisory check: its `Analyze …` contexts stay OFF this list
 * (scripts/codeql-workflow.test.mjs holds that).
 */
export const RULESET_REQUIRED_CONTEXTS = [
  'gate',
  'Validate root and documentation policy',
  'dependency-review',
  'fmt, validate, tflint',
  'Trivy IaC misconfiguration scan',
];

describe('Ruleset required status checks contract (T-982)', () => {
  it('defines exactly the 5 canonical required checks for ruleset 20680114 (#1545)', () => {
    expect(RULESET_REQUIRED_CONTEXTS).toHaveLength(5);
    expect(new Set(RULESET_REQUIRED_CONTEXTS).size).toBe(5);
  });

  // A merge queue runs a workflow only on the merge_group event, and a
  // required context nobody reports blocks the queue for good. So every
  // workflow that declares a required context listens for merge_group.
  it('every workflow that declares a required context also listens for merge_group', () => {
    const missing = [];
    let found = 0;
    for (const file of readdirSync(workflowsDir).filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'))) {
      const content = readFileSync(join(workflowsDir, file), 'utf8');
      const declares = RULESET_REQUIRED_CONTEXTS.filter((context) =>
        content.split('\n').some((line) => line.replace(/['"]/g, '').trim() === `name: ${context}` && /^ {4}name:/.test(line)),
      );
      if (declares.length === 0) continue;
      found += declares.length;
      const on = content.slice(content.indexOf('\non:\n'), content.search(/\n(permissions|concurrency|jobs|env):/));
      if (!/\n {2}merge_group:\n {4}types: \[checks_requested\]\n/.test(on)) missing.push(`${file} (${declares.join(', ')})`);
    }
    expect(found, 'not every required context was found in a workflow').toBe(RULESET_REQUIRED_CONTEXTS.length);
    expect(missing).toEqual([]);
  });

  it('proves every required context is declared by a pull_request workflow job', () => {
    const workflowFiles = readdirSync(workflowsDir).filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'));
    const allWorkflowTexts = workflowFiles.map((file) => ({
      file,
      content: readFileSync(join(workflowsDir, file), 'utf8'),
    }));

    // Find all declared job names across PR workflows
    const jobNames = new Set();
    for (const { content } of allWorkflowTexts) {
      if (!content.includes('pull_request:')) continue;

      const lines = content.split('\n');
      let inJobsSection = false;
      let inMatrixInclude = false;
      let codeqlJobTemplate = null;
      const codeqlLanguages = [];

      for (const line of lines) {
        if (/^[a-zA-Z0-9_-]+:/.test(line)) {
          inJobsSection = line.startsWith('jobs:');
          inMatrixInclude = false;
          continue;
        }

        if (!inJobsSection) continue;

        if (/^\s{6,12}include:/.test(line)) {
          inMatrixInclude = true;
          continue;
        }

        // Job-level name: (indented 4 spaces under job id)
        const jobNameMatch = line.match(/^\s{4}name:\s+['"]?([^'"]+)['"]?\s*$/);
        if (jobNameMatch) {
          const rawName = jobNameMatch[1].trim();
          if (rawName.includes('${{ matrix.language }}')) {
            codeqlJobTemplate = rawName;
          } else if (!rawName.includes('${{ matrix.')) {
            jobNames.add(rawName);
          }
        }

        // Matrix include items:
        if (inMatrixInclude) {
          // Matrix name: (e.g. in ci.yml)
          const matrixNameMatch = line.match(/^\s{10,12}-\s*name:\s+['"]?([^'"]+)['"]?\s*$/);
          if (matrixNameMatch) {
            jobNames.add(matrixNameMatch[1].trim());
          }
          // Matrix language: (e.g. in codeql.yml)
          const matrixLangMatch = line.match(/^\s{10,12}-\s*language:\s+['"]?([^'"]+)['"]?\s*$/);
          if (matrixLangMatch) {
            codeqlLanguages.push(matrixLangMatch[1].trim());
          }
        }
      }

      // Expand CodeQL matrix languages if template and languages found
      if (codeqlJobTemplate && codeqlLanguages.length > 0) {
        for (const lang of codeqlLanguages) {
          jobNames.add(codeqlJobTemplate.replace('${{ matrix.language }}', lang));
        }
      }
    }

    for (const requiredContext of RULESET_REQUIRED_CONTEXTS) {
      const found = jobNames.has(requiredContext);
      expect(found, `Required check "${requiredContext}" must be declared as a job name in a PR workflow`).toBe(true);
    }
  });

  it('guarantees no required context is empty or contains unsafe characters', () => {
    for (const context of RULESET_REQUIRED_CONTEXTS) {
      expect(context.length).toBeGreaterThan(0);
      expect(context).not.toMatch(/[<>]/);
    }
  });
});
