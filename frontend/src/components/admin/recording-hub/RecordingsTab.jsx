/**
 * Recordings — the Plaud library, stored recordings, and the two ways to add
 * audio by hand (#576).
 *
 * The Plaud tab's Library and Upload sub-tabs were two halves of one duty:
 * getting a recording into the hub so it can be transcribed and scripted.
 * Sub-tabs inside a tab are a second navigation to learn, so they are sections
 * of this one instead — the live library first, then what is stored, then the
 * two ways to add something.
 *
 * "Script this" queues a ContentForge job; the transcript it produces appears
 * on the Transcripts tab. That routing is unchanged.
 *
 * The live library needs a connected Plaud MCP token. When there is none this
 * tab still lists the stored recordings and says where to connect, rather than
 * rendering empty — connecting is a Settings job now.
 *
 * The card, the stored list and the two upload forms live beside this file
 * (recordingCards.jsx, StoredRecordings.jsx, uploadForms.jsx): together they
 * put one module at Qlty's file-complexity limit.
 *
 * Create Content on a Plaud recording stores a copy and opens that copy
 * under Stored recordings (`?recording=<id>`), where its "In the pipeline"
 * box starts a piece through the Pipeline hand-off (#1951 phase 4). The
 * full-screen routing box that used to open here is gone.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/use-toast';
import { Loader2, RefreshCw, Link } from 'lucide-react';
import LabelledSearch from '@/components/admin/shared/LabelledSearch';
import { postJSON } from '@/lib/api';
import { aiEngine } from '@/lib/aiEngine';
import { LINK_PARAMS } from '@/lib/itemLinks';
import { SCRIPT_QUEUED_TOAST } from './recordingView';
import { PlaudRecordingCard } from './recordingCards';
import { StoredRecordings, storedCopyOf } from './StoredRecordings';

export { StoredRecordings };

/**
 * `list_files` answers JSON text that is either the array itself or an object
 * wrapping it under one of four keys. A list rather than a chain of `||`
 * feeding a ternary, which is the one expression `qlty:boolean-logic` objects
 * to here; an unparseable body is an empty list, never a throw.
 */
const FILE_LIST_KEYS = ['data', 'files', 'recordings', 'items'];

function readFileList(result) {
  let parsed;
  try {
    parsed = JSON.parse(result);
  } catch {
    return [];
  }
  if (Array.isArray(parsed)) return parsed;
  const wrapped = FILE_LIST_KEYS.map((key) => parsed?.[key]).find(Array.isArray);
  return wrapped || [];
}
import { AudioUploadForm, ManualPaste } from './uploadForms';

function useScriptThis() {
  const [scripting, setScripting] = useState('');
  const { toast } = useToast();
  const scriptThis = async (payload, key) => {
    setScripting(key);
    try {
      await postJSON('cms/podcast/transcripts/generate-from-recording', payload);
      toast({ title: 'Podcast script queued', description: SCRIPT_QUEUED_TOAST });
    } catch (err) {
      toast({ title: 'Not queued', description: err.message, variant: 'destructive' });
    } finally {
      setScripting('');
    }
  };
  return { scripting, scriptThis };
}

/** The `list_files` arguments for one filter state. Paging only when unfiltered. */
function listArgs({ search, dateFrom, dateTo, page }) {
  const args = {};
  if (search) args.query = search;
  if (dateFrom) args.date_from = dateFrom;
  if (dateTo) args.date_to = dateTo;
  if (!search && !dateFrom && !dateTo) {
    args.page = page;
    args.page_size = 20;
  }
  return args;
}

/** What a refused list call should say. The unauthenticated case names the fix. */
function listFailure(res) {
  if (res.code === 'UNAUTHENTICATED') {
    return {
      title: 'Not connected',
      description: 'Add your Plaud OAuth token on the Settings tab.',
      variant: 'destructive',
    };
  }
  return { title: 'Could not load recordings', description: res.error, variant: 'destructive' };
}

/**
 * One read of the live Plaud library.
 *
 * Module-level over one state bag, because Qlty counts a closure's branches
 * into the function that holds it and this one put `LibraryTab` at 19.
 */
async function listRecordings(state) {
  state.setLoading(true);
  try {
    const res = await aiEngine.mcpTool('plaud', 'list_files', listArgs(state));
    if (res.ok) state.setRecordings(readFileList(res.result));
    else state.toast(listFailure(res));
  } catch (err) {
    state.toast({ title: 'Error', description: err.message, variant: 'destructive' });
  } finally {
    state.setLoading(false);
  }
}

/** Keyword, date range and refresh for the live library. */
function LibraryFilters({ search, dateFrom, dateTo, loading, onSearch, onFrom, onTo, onRefresh }) {
  return (
    <div className="flex flex-wrap gap-2 items-end">
      <LabelledSearch
        id="recordings-search"
        label="Search recordings"
        placeholder="Keyword…"
        value={search}
        onChange={onSearch}
      />
      <div>
        <Label htmlFor="recordings-from" className="text-xs">
          From
        </Label>
        <Input
          id="recordings-from"
          type="date"
          className="h-8 text-xs mt-1 w-36"
          value={dateFrom}
          onChange={(e) => onFrom(e.target.value)}
        />
      </div>
      <div>
        <Label htmlFor="recordings-to" className="text-xs">
          To
        </Label>
        <Input
          id="recordings-to"
          type="date"
          className="h-8 text-xs mt-1 w-36"
          value={dateTo}
          onChange={(e) => onTo(e.target.value)}
        />
      </div>
      <Button
        size="sm"
        variant="outline"
        className="h-8"
        onClick={onRefresh}
        disabled={loading}
        aria-label="Refresh recordings"
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
      </Button>
    </div>
  );
}

// ─── Library sub-tab (Live Plaud MCP) ────────────────────────────────────────

function LibraryTab({ isConnected, reloadKey, onStored, findStoredCopy, onStoredLoaded }) {
  const [recordings, setRecordings] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  // No filter set, so a full page means there is probably a next one.
  const unfiltered = !search && !dateFrom && !dateTo;
  const { toast } = useToast();
  const [, setSearchParams] = useSearchParams();
  const { scripting, scriptThis } = useScriptThis();

  const fetchRecordings = useCallback(
    () => listRecordings({ search, dateFrom, dateTo, page, setLoading, setRecordings, toast }),
    [search, dateFrom, dateTo, page, toast]
  );

  useEffect(() => {
    if (!isConnected) return undefined;
    const timer = setTimeout(() => {
      fetchRecordings();
    }, 0);
    return () => clearTimeout(timer);
  }, [isConnected, fetchRecordings]);

  return (
    <div className="space-y-6">
      {!isConnected ? (
        <div className="text-center py-10 space-y-3">
          <Link className="h-10 w-10 text-muted-foreground mx-auto" aria-hidden="true" />
          <p className="text-sm text-muted-foreground">Connect your Plaud account first.</p>
          <p className="text-xs text-muted-foreground">
            Go to the <strong>Settings</strong> tab and paste your OAuth token.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <LibraryFilters
            search={search}
            dateFrom={dateFrom}
            dateTo={dateTo}
            loading={loading}
            onSearch={(value) => {
              setSearch(value);
              setPage(1);
            }}
            onFrom={setDateFrom}
            onTo={setDateTo}
            onRefresh={fetchRecordings}
          />

          {/* Results */}
          {loading && (
            <div className="flex justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          )}

          {!loading && recordings.length === 0 && (
            <div className="text-center py-12 text-sm text-muted-foreground">
              No recordings found. Try adjusting your filters or check your Plaud app.
            </div>
          )}

          {!loading && recordings.length > 0 && (
            <div className="space-y-2">
              {recordings.map((r) => (
                <PlaudRecordingCard
                  key={r.id}
                  recording={r}
                  findStoredCopy={findStoredCopy}
                  onCreateContent={(stored) => {
                    // Open the stored copy where its pieces are started and
                    // listed; the list re-reads so the new copy is in it.
                    setSearchParams({ tab: 'recordings', [LINK_PARAMS.recording]: stored.id });
                    onStored(stored);
                  }}
                  onScriptThis={scriptThis}
                  scripting={scripting}
                />
              ))}
            </div>
          )}

          {/* Pagination — only when no filters */}
          {unfiltered && recordings.length === 20 && (
            <div className="flex justify-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </Button>
              <span className="text-xs self-center text-muted-foreground">Page {page}</span>
              <Button variant="outline" size="sm" onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          )}
        </div>
      )}

      <StoredRecordings
        onScriptThis={scriptThis}
        scripting={scripting}
        reloadKey={reloadKey}
        onLoaded={onStoredLoaded}
      />
    </div>
  );
}

// ─── Upload sub-tab: audio for transcription, and the manual paste ───────────

/**
 * Library and Upload were two halves of one duty, so they are sections here
 * rather than sub-tabs. `reloadKey` is bumped by an upload so the stored list
 * below the library picks it up without a second read being wired between two
 * components that no longer need to know about each other.
 */
export default function RecordingsTab({ hub }) {
  const [reloadKey, setReloadKey] = useState(0);
  // The stored list as last read, so Create Content can open the copy a Plaud
  // recording already has instead of storing a second one. Read only when the
  // button is pressed, never while rendering, so a ref is enough.
  const stored = useRef([]);
  // `copy` is the stored copy Create Content just made or reused. It is
  // remembered at once, so a second press before the list has been read
  // again opens it instead of storing another (review of #1951 phase 4).
  const onStored = (copy) => {
    if (copy?.id && copy?.plaudId && !storedCopyOf(stored.current, copy.plaudId)) {
      stored.current = [{ id: copy.id, plaudId: copy.plaudId }, ...stored.current];
    }
    setReloadKey((k) => k + 1);
  };
  const onStoredLoaded = (items) => {
    stored.current = items;
  };
  const findStoredCopy = (plaudId) => storedCopyOf(stored.current, plaudId);

  return (
    <div className="space-y-8">
      <LibraryTab
        isConnected={hub.connection === 'connected'}
        reloadKey={reloadKey}
        onStored={onStored}
        findStoredCopy={findStoredCopy}
        onStoredLoaded={onStoredLoaded}
      />
      <hr className="border-border" />
      <AudioUploadForm onQueued={onStored} />
      <hr className="border-border" />
      <ManualPaste onSaved={onStored} />
    </div>
  );
}
