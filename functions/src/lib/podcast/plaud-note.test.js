/** Plaud's own summary of a recording: read when it is there, never a failure when it is not. */
import { describe, it, expect, vi } from 'vitest';
import { MAX_SUMMARY_CHARS, noteTextOf, readPlaudSummary, summaryText } from './plaud-note.js';

const ok = (result, raw = {}) => ({ ok: true, result, raw });

describe('noteTextOf', () => {
  it('reads Markdown as it is, and the text inside a JSON answer', () => {
    expect(noteTextOf(ok(' ## Summary\n\n- Hub owns DNS '))).toBe('## Summary\n\n- Hub owns DNS');
    expect(noteTextOf(ok(JSON.stringify({ file_id: 'rec-1', note: 'The note' })))).toBe('The note');
    expect(noteTextOf(ok(JSON.stringify({ data: [{ content: 'One' }, { content: 'Two' }] })))).toBe('One\n\nTwo');
    expect(noteTextOf(ok('', { structuredContent: { summary: 'Structured' } }))).toBe('Structured');
  });

  it('answers null for a failure, an empty note and an answer with no text in it', () => {
    for (const outcome of [null, { ok: false, error: 'x' }, ok(''), ok('null'), ok('{}'), ok('{"file_id":"rec-1"}')]) {
      expect(noteTextOf(outcome)).toBeNull();
    }
  });

  it('cuts a very long note', () => {
    expect(noteTextOf(ok('a'.repeat(MAX_SUMMARY_CHARS + 50)))).toHaveLength(MAX_SUMMARY_CHARS);
    expect(summaryText(42)).toBeNull();
  });
});

describe('readPlaudSummary', () => {
  it('asks for the note with a short wait, and a failure is no summary', async () => {
    const callTool = vi.fn(async () => ok('Note'));
    expect(await readPlaudSummary({ callTool, recordingId: 'rec-1' })).toBe('Note');
    expect(callTool).toHaveBeenCalledWith({
      tool: 'get_note',
      arguments: { file_id: 'rec-1' },
      timeoutMs: 8_000,
    });
    callTool.mockRejectedValue(new Error('down'));
    expect(await readPlaudSummary({ callTool, recordingId: 'rec-1' })).toBeNull();
  });
});
