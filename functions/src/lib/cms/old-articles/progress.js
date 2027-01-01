/**
 * progress.js: the limits of one check of the older article store, and the
 * list of what went wrong in it (read-steps.js and read-notes.js use both).
 */
import { errorFacts } from '../../http/error-response.js';

export const LIMITS = Object.freeze({
  /** Old records read. The store held 242 in December 2026. */
  oldRecords: 1000,
  /** Characters of text read from the old store. It held about 4.5 million bytes in December 2026. */
  oldText: 40_000_000,
  /** Articles of the current store whose names are read. It held more than 5,000 in January 2027. */
  articles: 50_000,
  /** Kept versions read for one group of articles. */
  versions: 200,
  /** Second Brain notes whose titles are read. */
  notes: 5000,
  /** How long the whole check may take. */
  milliseconds: 60_000,
});

class OutOfTime extends Error {}

/**
 * The time limit and the list of what went wrong. `step` runs one read: it
 * answers null, and notes `code`, when the read failed or the time was up.
 */
export function createProgress({ now, log, milliseconds = LIMITS.milliseconds }) {
  const endsAt = now() + milliseconds;
  const problems = new Set();

  async function inTime(read) {
    const left = endsAt - now();
    if (left <= 0) throw new OutOfTime();
    let timer;
    const timeUp = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new OutOfTime()), left);
    });
    try {
      return await Promise.race([read(), timeUp]);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    /** For work between reads: true, and noted, once the time is up. */
    isOver() {
      if (now() < endsAt) return false;
      problems.add('out-of-time');
      return true;
    },
    note: (code) => problems.add(code),
    problems: () => [...problems],
    async step(code, read) {
      try {
        return await inTime(read);
      } catch (error) {
        if (error instanceof OutOfTime) problems.add('out-of-time');
        else {
          problems.add(code);
          log.warn?.(`[oldArticles] a read failed: ${code} ${errorFacts(error)}`);
        }
        return null;
      }
    },
  };
}
