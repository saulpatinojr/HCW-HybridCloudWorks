/**
 * answer-clean-up.js — what an answer leaves out for a caller to whom some
 * Pages are hidden (an agent key whose switch for a Page is off, or a Page
 * that names no switch). Pure functions over plain JSON; which Pages are
 * hidden is worked out in origin-ref.js (`hiddenOriginPages`). Split from
 * origin-ref.js to keep each file small (#2096).
 */
import { ORIGIN_PAGES } from "./origin-pages.js";

/**
 * Fields no agent key ever reads, whatever its switches: the draft writer's
 * record holds the owner's private answers and note picks. Added whenever
 * anything is hidden, which is always so for an agent key, because the
 * Recording Hub names no switch (origin-pages.js).
 */
const NEVER_FOR_A_KEY = Object.freeze(["draftWriter"]);

/**
 * The fields the hidden Pages take out of an answer besides the reference:
 * each one's `hiddenFields` (origin-pages.js), such as the older field an AI
 * draft names its recording in (#2096). Worked out once per answer.
 */
function hiddenFieldsOf(hidden) {
  // Compared without regard to capitals, so the same name in another case
  // (`SourceRecordingId`) is left out too (review of #2103).
  return new Set(
    [...NEVER_FOR_A_KEY, ...hidden.flatMap((page) => ORIGIN_PAGES[page]?.hiddenFields || [])].map((name) =>
      name.toLowerCase(),
    ),
  );
}

function withoutHiddenIn(value, hidden, dropped) {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value))
    return value.map((entry) => withoutHiddenIn(entry, hidden, dropped));
  const out = {};
  for (const [key, entry] of Object.entries(value)) {
    if (key === "originRef" && hidden.includes(entry?.page)) continue;
    if (dropped.has(key.toLowerCase())) continue;
    out[key] = withoutHiddenIn(entry, hidden, dropped);
  }
  return out;
}

/**
 * `value` with every `originRef` that names a hidden Page removed, however
 * deep it sits (a list, a snapshot, one draft), and with the other fields
 * that name a hidden Page's records (`hiddenFields` in origin-pages.js) left
 * out the same way. The same value when nothing is hidden. Plain JSON data
 * only, as every answer here is.
 */
export function withoutHiddenOrigins(value, hidden) {
  if (!hidden.length || value === null || typeof value !== "object")
    return value;
  return withoutHiddenIn(value, hidden, hiddenFieldsOf(hidden));
}

/**
 * The same for an answer whose hidden Pages were read already: a route that
 * must clean its error answers too reads them once, before its work, so the
 * clean-up cannot itself fail inside an error path.
 */
export function stripHiddenOrigins(response, hidden) {
  if (!hidden.length || typeof response?.body !== "string") return response;
  let body;
  try {
    body = JSON.parse(response.body);
  } catch {
    return response;
  }
  return {
    ...response,
    body: JSON.stringify(withoutHiddenOrigins(body, hidden)),
  };
}
