/**
 * One Plaud recording as a card (#576 split this out of RecordingsTab, which
 * Qlty put at file-complexity 73 once Library and Upload became one file).
 *
 * "Script this" queues a job whose transcript appears on the Transcripts tab.
 * "Make an audio class" makes a draft lesson in the Audio Library.
 * "Create Content" stores a copy of the recording and hands its id back; the
 * tab then opens that copy under Stored recordings, whose "In the pipeline"
 * box starts a piece (#1951 phase 4). The routing box that used to open from
 * here, and its PATCH marking the recording `routed`, are gone.
 */
import React, { useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { Loader2, Clock, Zap, Mic, CalendarDays } from 'lucide-react';
// `aiEngine` was missing until 2026-10-03 and crashed the transcript button
// (ADR 0033 §1 Amplify).
import { postJSON } from '@/lib/api';
import { aiEngine } from '@/lib/aiEngine';
import { fmtDate, fmtDuration } from './recordingView';
import MakeClassButton from './MakeClassButton';
import { ScriptThisButton, TranscriptToggleIcon } from './shared';

/**
 * The card's three reads, module-level over one state bag.
 *
 * Qlty counts a closure's branches into the function that holds it, so
 * defining these inside the component made them the component's complexity —
 * `PlaudRecordingCard` came back at 19. This is the shape `useCertifications`
 * documents and the fix #623 applied to ComposeTab for the same reason.
 */
async function loadTranscript(state, recording) {
  // Already fetched: the button is a toggle from then on.
  if (state.transcript) {
    state.setExpanded((p) => !p);
    return;
  }
  state.setLoadingTx(true);
  state.setExpanded(true);
  try {
    const res = await aiEngine.mcpTool('plaud', 'get_transcript', { file_id: recording.id });
    if (res.ok) state.setTranscript(res.result);
    else
      state.toast({
        title: 'Could not load transcript',
        description: res.error,
        variant: 'destructive',
      });
  } catch (err) {
    state.toast({ title: 'Error', description: err.message, variant: 'destructive' });
  } finally {
    state.setLoadingTx(false);
  }
}

async function loadNote(state, recording) {
  if (state.note) return;
  state.setLoadingNote(true);
  try {
    const res = await aiEngine.mcpTool('plaud', 'get_note', { file_id: recording.id });
    if (res.ok) state.setNote(res.result);
  } catch {
    /* silent: the note is an extra, and its absence is not an error */
  } finally {
    state.setLoadingNote(false);
  }
}

/** The transcript the stored copy is made with, fetching it if needed. */
async function ensureTranscript(state, recording) {
  if (state.transcript) return state.transcript;
  const res = await aiEngine.mcpTool('plaud', 'get_transcript', { file_id: recording.id });
  if (!res.ok) throw new Error(res.error);
  state.setTranscript(res.result);
  return res.result;
}

async function createContent(state, recording, onCreateContent, findStoredCopy) {
  // A copy stored earlier is opened, not stored again, so every piece written
  // from this recording stays under one copy (review of #1951 phase 4). Only
  // the newest stored recordings are on the list; an older copy is not found
  // and a new one is made, as before.
  const existing = findStoredCopy?.(recording.id);
  if (existing) {
    onCreateContent({ id: existing.id });
    // Said every time, because the link may already name this copy, and then
    // nothing else on the screen changes (pre-PR review of #1951 phase 4).
    state.toast({
      title: 'Opened the stored copy',
      description: 'This recording is already stored; its copy is under Stored recordings.',
    });
    return;
  }
  state.setRouting(true);
  try {
    const tx = await ensureTranscript(state, recording);
    // Store a copy in the recordings container (the server stamps createdAt);
    // the copy is the record a piece names as where it came from.
    const created = await postJSON('cms/recordings', {
      title: recording.name,
      transcript: tx,
      duration: recording.duration,
      recordedAt: recording.start_at || recording.created_at,
      source: 'plaud_mcp',
      plaudId: recording.id,
      status: 'new',
    });
    if (!created?.id) throw new Error(created?.error || 'The recording was not stored.');
    state.toast({
      title: 'Stored',
      description: 'Its In the pipeline box is open under Stored recordings.',
    });
    onCreateContent({ id: created.id, plaudId: recording.id });
  } catch (err) {
    state.toast({ title: 'Error', description: err.message, variant: 'destructive' });
  } finally {
    state.setRouting(false);
  }
}

export function PlaudRecordingCard({
  recording,
  onCreateContent,
  onScriptThis,
  scripting,
  findStoredCopy,
}) {
  const [expanded, setExpanded] = useState(false);
  const [transcript, setTranscript] = useState(null);
  const [note, setNote] = useState(null);
  const [loadingTx, setLoadingTx] = useState(false);
  const [loadingNote, setLoadingNote] = useState(false);
  // The transcript panel only once the fetch has settled and a note has not
  // taken its place — named rather than inlined, so the condition reads.
  const showTranscript = expanded && transcript && !note && !loadingNote;
  const [routing, setRouting] = useState(false);
  const { toast } = useToast();

  const state = {
    transcript,
    note,
    setTranscript,
    setNote,
    setExpanded,
    setLoadingTx,
    setLoadingNote,
    setRouting,
    toast,
  };
  const fetchTranscript = () => loadTranscript(state, recording);
  const fetchNote = () => loadNote(state, recording);
  const handleCreateContent = () =>
    createContent(state, recording, onCreateContent, findStoredCopy);

  const busy = scripting === `plaud:${recording.id}`;

  return (
    <Card className="transition-all hover:shadow-sm">
      <CardContent className="p-4">
        {/* Below 1024px wide the buttons go on a line of their own under the
            title, so they never run off a phone's edge (#1951). */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <div className="rounded-full bg-muted p-2 mt-0.5 shrink-0">
              <Mic className="h-4 w-4 text-muted-foreground" />
            </div>
            <div className="flex-1 min-w-0">
              <p
                className="mb-0 font-semibold text-sm truncate"
                title={recording.name || undefined}
              >
                {recording.name || 'Untitled Recording'}
              </p>
              <div className="flex flex-wrap items-center gap-2 mt-0.5">
                {recording.start_at && (
                  <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    <CalendarDays className="h-3 w-3" />
                    {fmtDate(recording.start_at || recording.created_at)}
                  </span>
                )}
                {recording.duration > 0 && (
                  <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Clock className="h-3 w-3" />
                    {fmtDuration(recording.duration)}
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5 lg:shrink-0 lg:justify-end">
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs px-2"
              onClick={fetchTranscript}
              disabled={loadingTx}
            >
              <TranscriptToggleIcon loading={loadingTx} expanded={expanded} />
              Transcript
            </Button>
            <ScriptThisButton
              label={recording.name || recording.id}
              payload={{ recordingId: recording.id }}
              busyKey={`plaud:${recording.id}`}
              busy={busy}
              onScriptThis={onScriptThis}
            />
            <MakeClassButton
              label={recording.name || recording.id}
              recording={{ recordingId: recording.id }}
            />
            <Button
              size="sm"
              className="h-7 text-xs px-2"
              onClick={handleCreateContent}
              disabled={routing}
            >
              {routing ? (
                <Loader2 className="h-3 w-3 animate-spin mr-1" />
              ) : (
                <Zap className="h-3 w-3 mr-1" />
              )}
              Create Content
            </Button>
          </div>
        </div>

        {/* AI Note preview (loads in background) */}
        {showTranscript && (
          <button
            className="text-xs mt-2 text-foreground underline underline-offset-2"
            onClick={fetchNote}
          >
            Load AI summary & action items →
          </button>
        )}
        {loadingNote && <p className="text-xs text-muted-foreground mt-2">Loading AI notes…</p>}
        {note && (
          <div className="mt-3 p-2 bg-muted rounded text-xs leading-relaxed text-foreground max-h-36 overflow-y-auto">
            <strong className="block mb-1">AI Notes</strong>
            <pre className="whitespace-pre-wrap font-sans">{note}</pre>
          </div>
        )}

        {/* Transcript */}
        {expanded && (
          <div className="mt-3">
            {loadingTx && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-3 w-3 animate-spin" /> Loading transcript…
              </div>
            )}
            {transcript && (
              <div className="p-2 bg-muted rounded text-xs leading-relaxed max-h-48 overflow-y-auto whitespace-pre-wrap font-mono border">
                {transcript}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
