/**
 * Source scans for the Agentic AI job contract (section 8, tests 24 and 28).
 *
 * 24: every server file that asks a cloud model for a queueable task goes
 *     through runOrEnqueue, so the engine setting is read before a call.
 *     (The router's own guard, tested in contract.test.js, is the backstop.)
 * 28: only the Agentic AI module names the engine document, so nothing else
 *     can write it. The backup's keep-list names it to copy it, never to
 *     write it.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { QUEUEABLE_TASKS } from '../ai/tasks.js';

const SRC = fileURLToPath(new URL('../../', import.meta.url));

function sourceFiles(dir = SRC) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' || name === 'fixtures' ? [] : sourceFiles(path);
    return name.endsWith('.js') && !name.includes('.test') && !name.includes('test-helper') ? [path] : [];
  });
}

const files = sourceFiles().map((path) => ({
  path: relative(SRC, path).split(sep).join('/'),
  text: readFileSync(path, 'utf8'),
}));

describe('Agentic AI source scans', () => {
  it('24: a file that asks a model for a queueable task goes through runOrEnqueue', () => {
    const offenders = [];
    for (const task of QUEUEABLE_TASKS) {
      for (const { path, text } of files) {
        if (path.startsWith('lib/ai/') || path.startsWith('lib/agentic/')) continue;
        const asksModel = /generateTextResponse|generateCaptionText|ai\.generate/.test(text);
        if (asksModel && text.includes(`'${task}'`) && !text.includes('runOrEnqueue')) offenders.push(`${path} (${task})`);
      }
    }
    expect(offenders).toEqual([]);
    // The scan must look at the real callers, or it proves nothing.
    for (const caller of ['lib/social-caption.js', 'lib/triggers/social-caption-trigger.js']) {
      expect(/generateTextResponse|generateCaptionText/.test(files.find(({ path }) => path === caller).text), caller).toBe(true);
    }
  });

  it('28: only the Agentic AI module names the engine document', () => {
    const KEEP_LIST = 'lib/backup/archive-classification-admin.js';
    const naming = files
      .filter(({ text }) => /['"`]agentic-engine['"`]|ENGINE_DOC_ID/.test(text))
      .map(({ path }) => path)
      .filter((path) => !path.startsWith('lib/agentic/') && path !== KEEP_LIST);
    expect(naming).toEqual([]);
    const keep = files.find(({ path }) => path === KEEP_LIST).text;
    expect(keep).not.toMatch(/replaceDoc|upsertDoc|createDoc|patchDoc/);
  });
});
