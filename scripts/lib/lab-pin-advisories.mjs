/**
 * Published security advisories against the pinned git and curl (the
 * image-tools set, lab-pin-image-tools.mjs).
 *
 * git and curl are built from source in the full lab image (lab-image/Dockerfile,
 * toolbuild), so they have no Debian package record and the weekly image scan
 * most likely cannot see them. The weekly bump moves each pin when a newer
 * release exists, but it says nothing when an advisory names the pinned
 * version itself (Copilot's review of #2243: the scanner not seeing a flaw is
 * not the same as there being none). This reads each maker's own record of its
 * flaws and turns every one that affects the pin into a note for the weekly
 * issue. A record that cannot be read or does not have the shape described
 * below is a note too, never "no advisory".
 *
 *   curl  https://curl.se/docs/vuln.json, curl's own list of every flaw in
 *         the OSV format (https://ossf.github.io/osv-schema/). Each entry's
 *         `affected[].ranges[]` of type SEMVER is a run of `introduced` and
 *         `fixed` events (`fixed` is the first release without the flaw), and
 *         `affected[].versions` lists the releases it is in. Either one naming
 *         the pin counts.
 *   git   git publishes no machine-readable advisory list. Its own release
 *         notes, in the git repository (Documentation/RelNotes/<x.y.z>.adoc,
 *         read from raw.githubusercontent.com), name every CVE a maintenance
 *         release fixes. git discloses a flaw together with the releases that
 *         fix it, so a CVE named in the notes of a later release on the pin's
 *         own x.y line (x.y.z+1, x.y.z+2, ...) affects the pin. The notes of
 *         the pinned release must be readable, so a renamed folder or file
 *         type (they were .txt until 2025) is a note, not a silent "none".
 */
import { compareVersions } from './lab-pins-versions.mjs';

export const CURL_VULN_URL = 'https://curl.se/docs/vuln.json';
export const GIT_RELNOTES_BASE = 'https://raw.githubusercontent.com/git/git/master/Documentation/RelNotes/';
export const gitRelNotesUrl = (version) => `${GIT_RELNOTES_BASE}${version}.adoc`;

const VERSION = /^\d+(\.\d+)*$/;
const CVE = /\bCVE-\d{4}-\d{4,}\b/g;

/** Whether `version` falls inside one OSV SEMVER range's events (introduced ... fixed, or ... last_affected). */
export function inOsvRange(events, version) {
  const parsed = events.map((event) => {
    const [kind, at] = Object.entries(event ?? {})[0] ?? [];
    if (typeof at !== 'string' || !VERSION.test(at) || !['introduced', 'fixed', 'last_affected'].includes(kind)) {
      throw new Error(`a range event is not introduced, fixed or last_affected with an x.y.z version (${JSON.stringify(event)})`);
    }
    return { kind, at };
  });
  // The OSV format does not promise the events in order, so they are walked
  // oldest first, as its own evaluation does.
  parsed.sort((a, b) => compareVersions(a.at, b.at));
  let affected = false;
  for (const { kind, at } of parsed) {
    const cmp = compareVersions(version, at);
    if (kind === 'introduced' && cmp >= 0) affected = true;
    else if (kind === 'fixed' && cmp >= 0) affected = false;
    else if (kind === 'last_affected' && cmp > 0) affected = false;
  }
  return affected;
}

/**
 * The curl advisories in vuln.json that affect `version`, each as `{ id, url }`
 * (the CVE id and curl's page for it). Throws when the list does not have the
 * shape above, so a changed file is a note.
 */
export function curlAdvisoriesFor(list, version) {
  if (!Array.isArray(list) || list.length === 0) throw new Error(`${CURL_VULN_URL}: not a list of advisories`);
  return list.filter((entry) => curlEntryAffects(entry, version)).map(curlHit);
}

/** Whether one vuln.json entry names `version`; throws on an entry of another shape. */
function curlEntryAffects(entry, version) {
  const name = entry?.id ?? '(an entry with no id)';
  const affected = entry?.affected;
  if (typeof entry?.id !== 'string' || !Array.isArray(affected) || affected.length === 0) {
    throw new Error(`${CURL_VULN_URL}: ${name} has no id or no affected list`);
  }
  // Every part is checked (not only up to the first hit), so a misshapen part
  // anywhere in the entry is still a note.
  return affected.map((part) => curlPartAffects(part, version, name)).some(Boolean);
}

/** One `affected` part: a SEMVER range containing `version`, or `versions` naming it. */
function curlPartAffects(part, version, name) {
  const ranges = (part?.ranges ?? []).filter((r) => r?.type === 'SEMVER');
  const versions = part?.versions;
  if (ranges.length === 0 && !Array.isArray(versions)) {
    throw new Error(`${CURL_VULN_URL}: ${name} gives neither a SEMVER range nor a list of versions`);
  }
  let inRange;
  try {
    inRange = ranges.some((r) => {
      // A SEMVER range with no events is a changed or cut-off file, never "not affected".
      if (!Array.isArray(r.events) || r.events.length === 0) throw new Error('a SEMVER range has no events');
      return inOsvRange(r.events, version);
    });
  } catch (error) {
    throw new Error(`${CURL_VULN_URL}: ${name}: ${error.message}`);
  }
  return inRange || (Array.isArray(versions) && versions.includes(version));
}

/** An affecting entry as `{ id, url }`: its CVE id and curl's page for it. */
function curlHit(entry) {
  const cve = (entry.aliases ?? []).find((a) => /^CVE-/.test(a)) ?? entry.id;
  const www = entry.database_specific?.www;
  return { id: cve, url: typeof www === 'string' && www.startsWith('https://curl.se/') ? www : `https://curl.se/docs/${cve}.html` };
}

/** curl: the advisories affecting `version`, read from curl's own list. */
export async function curlAdvisories(http, version) {
  return curlAdvisoriesFor(await http.json(CURL_VULN_URL), version);
}

/**
 * One release's notes, checked to be release notes of the same x.y line: the
 * first line is `Git v<x.y.z> Release Notes`, or `Git v<x.y> Release Notes`
 * for an x.y.0. Only the line is held to, because a title can be a copy
 * slip (2.30.3.adoc is titled v2.30.2).
 */
async function gitNotes(http, version) {
  const url = gitRelNotesUrl(version);
  const text = await http.text(url);
  const title = /^Git v(\d+\.\d+)(?:\.\d+)? Release Notes[ \t]*$/m.exec(text.split('\n', 1)[0]);
  if (title?.[1] !== version.split('.').slice(0, 2).join('.')) throw new Error(`${url} is not the release notes of git ${version}`);
  return { url, text };
}

/**
 * git: the CVEs named in the release notes of every later release on the
 * pin's x.y line, each as `{ id, url }` (the notes that name it). The pinned
 * release's own notes must read; the walk stops at the first release with no
 * notes (HTTP 404), and any other failure is thrown.
 */
export async function gitAdvisories(http, version) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version ?? '');
  if (!m) throw new Error(`git ${version} is not an x.y.z version`);
  await gitNotes(http, version);
  const hits = new Map();
  // A line with more than 50 maintenance releases has never happened; the cap
  // only stops a page that answers everything with 200 from looping for ever.
  for (let patch = Number(m[3]) + 1; patch <= Number(m[3]) + 50; patch += 1) {
    const later = `${m[1]}.${m[2]}.${patch}`;
    let notes;
    try {
      notes = await gitNotes(http, later);
    } catch (error) {
      if (error?.status === 404) return [...hits.values()];
      throw error;
    }
    for (const id of notes.text.match(CVE) ?? []) if (!hits.has(id)) hits.set(id, { id, url: notes.url });
  }
  throw new Error(`${GIT_RELNOTES_BASE} answered for 50 releases after git ${version}; the walk stopped`);
}

/** The tools checked, in the order the report lists them. */
export const ADVISORY_TOOLS = [
  { key: 'git', name: 'git', versionKey: 'GIT_VERSION', source: `git's own release notes, ${GIT_RELNOTES_BASE}`, read: gitAdvisories },
  { key: 'curl', name: 'curl', versionKey: 'CURL_VERSION', source: CURL_VULN_URL, read: curlAdvisories },
];

const links = (hits) => hits.map((h) => `[${h.id}](${h.url})`).join(', ');

/**
 * Every advisory tool against its pin. Returns `notes` (for the weekly issue:
 * an advisory that affects the pin, or a source that could not be read) and
 * `lines` (one plain line per tool for the run summary). `applied` is the
 * set's bumps, so a note can say whether this week's pull request clears it.
 */
export async function checkAdvisories({ env, applied = [], http, tools = ADVISORY_TOOLS }) {
  const notes = [];
  const lines = [];
  for (const tool of tools) {
    const result = await checkOneTool(tool, env[tool.versionKey], applied, http);
    if (result.note) notes.push(result.note);
    lines.push(result.line);
  }
  return { notes, lines };
}

const errorText = (error) => error?.message || String(error);

/** One tool against its pin: `{ line }` when clean, `{ note, line }` otherwise. */
async function checkOneTool(tool, pinned, applied, http) {
  const label = `Published advisories: ${tool.name}`;
  let hits;
  try {
    if (!pinned) throw new Error(`versions.env has no ${tool.versionKey}`);
    hits = await tool.read(http, pinned);
  } catch (error) {
    const reason = `${errorText(error)}. This run could not tell whether a published advisory affects the pinned ${tool.name}, so it does not count as none.`;
    return {
      note: { label, from: pinned ?? '—', to: '—', reason },
      line: `- ${tool.name} ${pinned ?? '—'}: the advisory source could not be read (${tool.source}); see the note.`,
    };
  }
  const bump = applied.find((b) => b.key === tool.key);
  if (hits.length === 0) return checkBumpTarget(tool, pinned, bump, http, label);
  const next = await whatTheBumpDoes(tool, bump, http);
  const reason = `${links(hits)} affect${hits.length === 1 ? 's' : ''} the pinned ${tool.name} ${pinned} (source: ${tool.source}). ${next}`;
  return {
    note: { label, from: pinned, to: bump?.to ?? '—', reason },
    line: `- ${tool.name} ${pinned}: affected by ${hits.map((h) => h.id).join(', ')}; see the note.`,
  };
}

/** The sentence saying whether this week's pull request moves the pin past the advisories. */
async function whatTheBumpDoes(tool, bump, http) {
  if (!bump) return `This run did not move the pin: no newer release is published yet, or a note above for ${tool.name} says why.`;
  const pr = `The \`chore/lab-pins-image-tools\` pull request moves it to ${bump.to}`;
  let still;
  try {
    still = await tool.read(http, bump.to);
  } catch (error) {
    return `${pr}, but whether that release is clear could not be read (${errorText(error)}).`;
  }
  if (still.length === 0) return `${pr}, which none of them affects: merge that pull request.`;
  return `${pr}, which ${links(still)} still affect${still.length === 1 ? 's' : ''}.`;
}

/**
 * The pin is clear, but this week's pull request may move it to a release an
 * advisory already names, or one whose record cannot be read: either is a
 * note, so the pull request is not merged unchecked.
 */
async function checkBumpTarget(tool, pinned, bump, http, label) {
  const clear = `- ${tool.name} ${pinned}: no published advisory affects it (checked ${tool.source}).`;
  if (!bump) return { line: clear };
  const pr = `The \`chore/lab-pins-image-tools\` pull request moves ${tool.name} from ${pinned} to ${bump.to}`;
  let target;
  try {
    target = await tool.read(http, bump.to);
  } catch (error) {
    return {
      note: { label, from: pinned, to: bump.to, reason: `${pr}, but whether ${bump.to} is affected could not be read (${errorText(error)}), so it does not count as none.` },
      line: `${clear} The advisory source could not be read for ${bump.to}; see the note.`,
    };
  }
  if (target.length === 0) return { line: `${clear} ${bump.to}, the release this week's pull request moves to, is clear too.` };
  return {
    note: {
      label,
      from: pinned,
      to: bump.to,
      reason: `${pr}, which ${links(target)} affect${target.length === 1 ? 's' : ''} (source: ${tool.source}). Do not merge that pull request until a release that is clear is published.`,
    },
    line: `${clear} But ${bump.to}, the release this week's pull request moves to, is affected by ${target.map((h) => h.id).join(', ')}; see the note.`,
  };
}
