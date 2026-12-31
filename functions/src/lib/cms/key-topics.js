/**
 * key-topics.js — the limits on an article's `keyTopics`, and the clean list
 * made from what an AI wrote (#2476). Nothing here does I/O.
 *
 * A save from the admin portal is held to these limits and refused when it
 * breaks them (content-update-validation.js). What an AI writes goes into the
 * document without passing through that save, so it is cleaned here first:
 * otherwise a topic that is not text, or one too many, would be stored and
 * make the owner's next save of the same article fail.
 */
export const MAX_KEY_TOPICS = 40;
export const MAX_KEY_TOPIC_LENGTH = 120;

/** A number is a topic too (a year, a version); any other value that is not text is nothing. */
const textOf = (topic) => (typeof topic === 'string' || Number.isFinite(topic) ? String(topic).replace(/\s+/g, ' ').trim() : '');

/** An AI sometimes writes the list as one line of text. */
const listOf = (value) => {
  if (Array.isArray(value)) return value;
  return typeof value === 'string' ? value.split(/[,;\n]/) : [];
};

/**
 * The topics worth keeping, in the order given: text (a number is made text,
 * anything else is left out), spaces tidied, none longer than the limit, and
 * each once whatever its capitals. Never throws; a value that is no list gives
 * an empty one.
 *
 * @param {unknown} value
 * @param {number} [most]
 * @returns {string[]}
 */
export function cleanKeyTopics(value, most = MAX_KEY_TOPICS) {
  const kept = new Map();
  for (const topic of listOf(value)) {
    const text = textOf(topic);
    if (!text || text.length > MAX_KEY_TOPIC_LENGTH) continue;
    if (!kept.has(text.toLowerCase())) kept.set(text.toLowerCase(), text);
  }
  return [...kept.values()].slice(0, most);
}
