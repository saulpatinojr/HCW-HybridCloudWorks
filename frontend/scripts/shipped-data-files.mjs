/**
 * Which build-time copies of the published lists this build really has.
 *
 * WHY THIS EXISTS. The Certifications page and the speaking widget can read a list
 * from a file the deploy writes before the build (`npm run build:data`
 * writes `public/data/certifications.json` and `speakerevents.json`), and
 * from the live server; they show the newer of the two (ADR 0033 §1). The
 * deploy has not been able to write those files since 2026-08-23: the edge
 * in front of the server turns a GitHub runner away (HTTP 403, issue #175),
 * and the step warns and carries on. The pages asked for the files all the
 * same, so every visit made two requests that answered 404.
 *
 * So the build looks at what is on disk and tells the browser code, in
 * `VITE_PUBLIC_DATA_FILES` (vite.config.js), and a page asks only for a
 * file named there (`loadStaticSnapshot` in src/lib/publicData.js). When a
 * deploy can write the files again, they are named and used with no other
 * change.
 *
 * A file is named only when it is one a page could use: JSON, with a list
 * under `items`. Anything else is passed over and never stops the build.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** A name the browser code may put in an address: letters, digits, hyphens. */
const SAFE_NAME = /^[a-z0-9][a-z0-9-]*$/;

/**
 * @param {string} dataDir the folder the deploy writes the files to (`public/data`)
 * @returns {string[]} the names, without `.json`, in alphabetical order
 */
export function shippedDataFiles(dataDir) {
  if (!existsSync(dataDir)) return [];
  return readdirSync(dataDir)
    .filter((file) => file.endsWith('.json'))
    .map((file) => file.slice(0, -'.json'.length))
    .filter((name) => SAFE_NAME.test(name))
    .filter((name) => {
      try {
        const doc = JSON.parse(readFileSync(join(dataDir, `${name}.json`), 'utf8'));
        return Array.isArray(doc?.items);
      } catch {
        return false;
      }
    })
    .sort();
}
