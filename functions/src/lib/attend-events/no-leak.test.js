/**
 * The owner's events to attend are never public (#2228). Where, when, how
 * much and who pays are the owner's own, so no public route, snapshot,
 * export to the site or build step may read them.
 *
 * NAMING. Only the files listed here name the events' documents or import
 * this folder. A new reader is a visible change to this list, to be checked
 * by a reviewer: it must sit behind the owner's role, as the routes
 * (handlers.js) and the Calendar source (calendar.js OWNER_ONLY_SOURCES) do.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const SRC = join(import.meta.dirname, '..', '..');

/** Every file outside this folder allowed to name the events, with why. */
const ALLOWED = Object.freeze({
  'functions/attend-events-http.js': 'registers the owner-only routes',
  'lib/calendar.js': 'runs the Calendar source for the owner only (OWNER_ONLY_SOURCES)',
  'lib/calendar/collectors.js': 'lists the Calendar source; calendar.js decides who may run it',
  'lib/backup/archive-classification-admin.js': 'keeps the documents in the private backup',
});

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : sourceFiles(path);
    return /\.js$/.test(name) && !/\.test\.js$|test-helper/.test(name) ? [path] : [];
  });
}

describe('the owner\'s events are named only where they are guarded', () => {
  it('no other source file names the documents or imports the folder', () => {
    const naming = /attend_event|attend-events\//;
    const found = sourceFiles(SRC)
      .map((path) => relative(SRC, path).split(sep).join('/'))
      .filter((rel) => !rel.startsWith('lib/attend-events/'))
      .filter((rel) => naming.test(readFileSync(join(SRC, rel), 'utf8')));
    expect(found.sort()).toEqual(Object.keys(ALLOWED).sort());
  });
});
