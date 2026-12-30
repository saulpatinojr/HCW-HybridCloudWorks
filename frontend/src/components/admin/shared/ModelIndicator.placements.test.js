// @vitest-environment node
/**
 * Where the model indicator is placed: only on admin screens, and only for a
 * task the server's task table has. A public page never names a provider or
 * a model, and an indicator for a task that does not exist would draw nothing
 * for ever without anybody noticing.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TASK_NAMES } from '../../../../../functions/src/lib/ai/tasks.js';

const SRC = join(process.cwd(), 'src');

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(jsx?|tsx?)$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

const uses = sourceFiles(SRC)
  .map((path) => ({
    file: relative(SRC, path).split(sep).join('/'),
    text: readFileSync(path, 'utf8'),
  }))
  .filter(({ text }) => /ModelIndicator|taskModel['"]/.test(text));

const ADMIN = /^(components\/admin|pages\/admin)\//;

describe('the model indicator’s placements', () => {
  it('is used on admin screens only', () => {
    expect(uses.length).toBeGreaterThan(5);
    expect(uses.map(({ file }) => file).filter((file) => !ADMIN.test(file))).toEqual([]);
  });

  it('names a task the server has, wherever it is placed', () => {
    const placed = uses.flatMap(({ file, text }) =>
      [...text.matchAll(/<ModelIndicator\s+task="([^"]+)"/g)].map((match) => [file, match[1]])
    );
    expect(placed.length).toBeGreaterThan(5);
    expect(placed.filter(([, task]) => !TASK_NAMES.includes(task))).toEqual([]);
    // Each feature shows the task it calls, once.
    expect(placed.map(([, task]) => task).sort()).toEqual([
      'coverBrief',
      'deepReview',
      // The Deep review button runs both, so it shows a line for each.
      'deepReviewSources',
      'documentNotes',
      'documentScan',
      'draftWriter',
      'forgeAssist',
      'forgeDrafting',
      'speakingEstimate',
      'voiceCalibration',
    ]);
  });

  it('is never placed with a task chosen at run time, which this test could not check', () => {
    const dynamic = uses.filter(
      ({ file, text }) =>
        /<ModelIndicator\s+task=\{/.test(text) && !file.endsWith('ModelIndicator.jsx')
    );
    expect(dynamic.map(({ file }) => file)).toEqual([]);
  });
});
