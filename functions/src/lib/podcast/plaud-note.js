/**
 * plaud-note.js — Plaud's own AI summary of a library recording (ADR 0055).
 *
 * The Recording Hub has always shown it (`get_note`) and then dropped it.
 * It is now kept on the stored recording (`summary`) and given to the script
 * and article writers as extra private context. It is a help, never a need:
 * a recording with no summary, a tool the server does not allow, or a Plaud
 * that is down answers null here, and the work goes on without it.
 *
 * It is as private as the transcript: nothing here logs it, and no agent key
 * may read a recording.
 */
import { callMcpTool } from '../ai/mcp.js';

/** The MCP server document the Connect tab writes the token pair onto. */
export const PLAUD_MCP_SERVER_ID = 'plaud';

/** The most characters of a summary kept or handed to a writer (the drafter cuts a document at 18,000). */
export const MAX_SUMMARY_CHARS = 16_000;

/** How long to wait for a summary: it must not hold up the work it only helps. */
const NOTE_TIMEOUT_MS = 8_000;

/** The names a note's text may stand under, first match wins. */
const NOTE_FIELDS = ['note', 'summary', 'content', 'markdown', 'text', 'data', 'result', 'notes', 'note_list'];

/** A summary as it is used: trimmed and cut to MAX_SUMMARY_CHARS; null when there is none. */
export function summaryText(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  return text ? text.slice(0, MAX_SUMMARY_CHARS).trimEnd() : null;
}

/** The note's text inside a parsed answer, at most four levels down; '' when it holds none. */
function noteIn(value, depth = 0) {
  if (typeof value === 'string') return value.trim();
  if (!value || typeof value !== 'object' || depth > 3) return '';
  if (Array.isArray(value)) {
    return value.map((item) => noteIn(item, depth + 1)).filter(Boolean).join('\n\n');
  }
  for (const field of NOTE_FIELDS) {
    const text = noteIn(value[field], depth + 1);
    if (text) return text;
  }
  return '';
}

/**
 * The summary in a `get_note` answer. The tool returns Markdown; some answers
 * wrap it in JSON, so an answer that parses as an object or a list is searched
 * for its text, and one that does not is the text.
 */
export function noteTextOf(outcome) {
  if (!outcome?.ok) return null;
  const text = String(outcome.result ?? '').trim();
  let parsed = outcome.raw?.structuredContent ?? null;
  if (!parsed) {
    try {
      parsed = JSON.parse(text);
    } catch {
      return summaryText(text);
    }
  }
  return summaryText(noteIn(parsed));
}

/** Calls one Plaud MCP tool with the token the Connect tab stored. */
export const plaudToolCaller =
  (store, env = process.env) =>
  (args) =>
    callMcpTool({ store, serverId: PLAUD_MCP_SERVER_ID, env, ...args });

/**
 * The summary of one library recording, or null. Never throws.
 *
 * @param {{ callTool: Function, recordingId: string }} params
 * @returns {Promise<string|null>}
 */
export async function readPlaudSummary({ callTool, recordingId }) {
  try {
    return noteTextOf(
      await callTool({ tool: 'get_note', arguments: { file_id: recordingId }, timeoutMs: NOTE_TIMEOUT_MS })
    );
  } catch {
    // An extra, so its absence is not a failure.
    return null;
  }
}
