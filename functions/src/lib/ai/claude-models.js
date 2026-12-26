/**
 * claude-models.js — what a Claude model accepts, read from its id. It imports
 * nothing, so the request builder, the model table and the tests share it.
 *
 * The rules (platform.claude.com/docs, read 2026-12-26):
 *   - Opus 4.7 and later, and every model numbered 5 or higher, refuse
 *     `temperature`. The older ones still take it.
 *   - `effort` (how hard the model works) exists from Opus 4.5 and from
 *     Sonnet 4.6. Sonnet 4.5, Haiku 4.5 and older refuse it.
 *   - The current web search and page reading tools need 4.6 or later.
 *
 * An id nobody listed is read by its number, so a newer model saved by the
 * owner gets the new request shape rather than the old one.
 */

/** Claude 4.6 and later, by family and number; dated ids included. */
export const CLAUDE_CURRENT = /^claude-(?:[a-z]+-(?:[5-9]|\d{2})(?!\d)|(?:opus|sonnet|haiku)-4-[6-9](?!\d))/;

/** The models that decide for themselves how much to think, and refuse a temperature. */
const THINKS_BY_DEFAULT = /^claude-(?:[a-z]+-(?:[5-9]|\d{2})(?!\d)|opus-4-[78](?!\d))/;

/** True for a model that takes `output_config.effort`. */
const takesEffort = (model) => CLAUDE_CURRENT.test(model) || /^claude-opus-4-5(?!\d)/.test(model);

/**
 * @param {string} model
 * @returns {{ temperature: boolean, effort: boolean, webTools: boolean, output: number, maxOutput: number }}
 *   `output` is the room an answer gets when nobody says; `maxOutput` the most
 *   this site asks for, because an answer that is not streamed must finish
 *   before the connection gives up (five minutes).
 */
export function claudeModelRules(model) {
  const id = String(model || '');
  const oldest = /^claude-3/.test(id);
  return {
    temperature: !THINKS_BY_DEFAULT.test(id),
    effort: takesEffort(id),
    webTools: CLAUDE_CURRENT.test(id),
    output: oldest ? 4096 : 16_000,
    maxOutput: oldest ? 4096 : 32_000,
  };
}
