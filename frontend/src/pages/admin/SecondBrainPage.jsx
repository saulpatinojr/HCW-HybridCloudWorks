import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import ConfirmModal from '@/components/admin/ConfirmModal';
import AdminLink from '@/components/admin/shared/AdminLink';
import { useBrainAccess } from '@/hooks/useBrainAccess';
import { CAPTURE_NEW } from '@/lib/brainCapture';
import { trackerHref } from '@/lib/itemLinks';
import AskPanel from './brain/AskPanel';
import BeePanel from './brain/BeePanel';
import WorkspaceHome from './brain/WorkspaceHome';
import { useCapture } from './brain/useCapture';
import { useLeaveGuard } from './brain/useLeaveGuard';
import {
  blank,
  merge,
  useBusy,
  useGraph,
  useLibrary,
  useNotes,
  useSelection,
} from './brain/useWorkspace';
import {
  CollectionsView,
  ItemList,
  LibraryView,
  MapView,
  SelectionPanel,
  WorkspaceHeader,
  WorkspaceNotices,
  WorkspaceUnavailable,
} from './brain/WorkspaceViews';

const VIEWS = ['Home', 'Inbox', 'Bee', 'Library', 'Topics & Projects', 'Map', 'Ask'];

const workspaceClass = (selection, view) =>
  selection && view !== 'Map'
    ? 'grid items-start gap-4 xl:grid-cols-[minmax(20rem,1fr)_minmax(28rem,1fr)]'
    : '';

const newestFirst = (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt));
const inInbox = (n) => n.inbox || n.type === 'conflict';

// Follow `?item=` and `?capture=` on every navigation, not only on mount
// (#1408); `handledLink` is the router key acted on. `?capture=new` is a note
// started from another Page, filled from the router's state (lib/brainCapture.js).
function useFollowLinks(enabled, { open, openCapture, openNew }) {
  const [params] = useSearchParams();
  const location = useLocation();
  const handledLink = useRef('');
  useEffect(() => {
    if (!enabled || handledLink.current === location.key) return;
    handledLink.current = location.key;
    const item = params.get('item');
    const capture = params.get('capture');
    if (item) Promise.resolve().then(() => open(item));
    else if (capture === CAPTURE_NEW) Promise.resolve().then(() => openNew(location.state));
    else if (capture) openCapture(capture);
  }, [enabled, location.key, location.state, params, open, openCapture, openNew]);
}

/** What became of a note started from the Cert tracker, once it is saved, and the way back. */
function CaptureNotice({ notice }) {
  if (!notice) return null;
  return (
    <p role="status" className="text-sm text-foreground">
      {notice.problem
        ? `Your note is saved, but its link could not be kept on the Cert tracker: ${notice.problem} `
        : 'Your note is saved. '}
      <AdminLink to={trackerHref(notice.recordId)}>Back to the Cert tracker</AdminLink>
    </p>
  );
}

/** The views that list notes waiting to be filed or grouped: 'Bee', 'Inbox' and 'Topics & Projects'. */
function NotesView({ view, page }) {
  const { notes, collections, open, newItem, busy } = page;
  if (view === 'Bee') {
    return <BeePanel onOpen={open} onSaved={() => notes.loadNotes().catch(page.reportError)} />;
  }
  return (
    <CollectionsView
      view={view}
      archived={notes.archived}
      onArchived={notes.setArchived}
      items={view === 'Inbox' ? notes.notes.filter(inInbox) : collections}
      onSelect={open}
      onNew={newItem}
      after={notes.after}
      busy={busy}
      onLoadMore={() => notes.loadNotes(notes.after).catch(page.reportError)}
    />
  );
}

/** The view picked with the buttons along the top: one of VIEWS. */
function ActiveView({ view, page }) {
  const { notes, library, graph, collections, open, newItem, busy } = page;
  if (view === 'Home') {
    return (
      <WorkspaceHome
        notes={notes.notes}
        collections={collections}
        status={page.statusData}
        busy={busy}
        onRefresh={() => notes.loadNotes().catch(page.reportError)}
        onReindex={notes.reindex}
      >
        <ItemList items={[...notes.notes].sort(newestFirst).slice(0, 8)} onSelect={open} />
      </WorkspaceHome>
    );
  }
  if (view === 'Library') {
    return (
      <LibraryView
        query={library.query}
        onQuery={library.setQuery}
        onSearch={library.search}
        busy={busy}
        results={library.results}
        cursor={library.cursor}
        onSelect={open}
      />
    );
  }
  if (view === 'Map') {
    return (
      <MapView
        filter={graph.mapFilter}
        onFilter={graph.setMapFilter}
        nodes={graph.nodes}
        edges={graph.edges}
        onSelect={open}
        cursor={graph.graphCursor}
        busy={busy}
        onExpand={graph.loadGraph}
      />
    );
  }
  if (view === 'Ask') {
    return (
      <AskPanel
        context={page.selection}
        enabled={page.statusData.aiEnabled}
        onSaveNote={async (fields) => {
          if (await newItem('note', fields)) page.setView('Inbox');
        }}
      />
    );
  }
  return <NotesView view={view} page={page} />;
}

export default function SecondBrainPage() {
  const access = useBrainAccess();
  const [, setParams] = useSearchParams();
  const [view, setView] = useState('Home');
  const { busy, setBusy, error, setError, whileBusy } = useBusy();
  const guard = useLeaveGuard();
  const notes = useNotes(access.enabled, { setError, setBusy });
  const library = useLibrary(whileBusy);
  const graph = useGraph(whileBusy);
  const picked = useSelection(guard, { setBusy, setError });
  const capture = useCapture(picked.openFilled);
  useFollowLinks(access.enabled, {
    open: picked.open,
    openCapture: picked.openCapture,
    openNew: capture.openNew,
  });
  const reportError = (err) => setError(err.message);
  const chooseView = (next) => {
    setView(next);
    if (next === 'Library') library.search();
    if (next === 'Map') graph.loadGraph();
  };
  // Starts a new item, once any unsaved changes may be left. Resolves true
  // when it did, and undefined when the writer chose to stay.
  const newItem = async (type = 'note', fields = {}) => {
    const leave = await guard.canLeave();
    if (leave) picked.select(blank(type, fields), []);
    return leave || undefined;
  };
  const saved = (item) => {
    picked.saved(item);
    capture.saved(item);
    notes.loadNotes().catch(reportError);
  };
  // A note deleted for good: nothing is left to save, so nothing is asked.
  const erased = () => {
    picked.select(null, []);
    setParams({}, { replace: true });
    notes.loadNotes().catch(reportError);
  };
  const close = async () => {
    if (await guard.canLeave()) {
      picked.select(null, []);
      setParams({}, { replace: true });
    }
  };
  const statusData = notes.status || access;
  const collections = notes.notes.filter((n) => ['topic', 'project'].includes(n.type));

  if (access.loading) return <p role="status">Checking workspace access…</p>;
  if (!access.enabled) return <WorkspaceUnavailable access={access} />;
  const { selection } = picked;
  const page = {
    notes,
    library,
    graph,
    collections,
    open: picked.open,
    newItem,
    busy,
    statusData,
    selection,
    setView,
    reportError,
  };
  return (
    // No width of its own: the Page fills the admin's content column (#1951).
    <div className="space-y-6">
      <WorkspaceHeader onCapture={() => newItem()} />
      <ConfirmModal
        open={guard.leavePending}
        title="Leave this note?"
        description="Your changes have not been saved."
        confirmLabel="Leave without saving"
        onConfirm={() => guard.answerLeave(true)}
        onCancel={() => guard.answerLeave(false)}
      />
      <nav aria-label="Second Brain views" className="flex flex-wrap gap-2 border-b pb-3">
        {VIEWS.map((name) => (
          <Button
            key={name}
            variant={view === name ? 'default' : 'ghost'}
            aria-pressed={view === name}
            onClick={() => chooseView(name)}
          >
            {name}
          </Button>
        ))}
      </nav>
      <WorkspaceNotices error={error} busy={busy} />
      <CaptureNotice notice={capture.notice} />
      <div className={workspaceClass(selection, view)}>
        <section aria-label="Workspace view" className="min-w-0 space-y-4">
          <ActiveView view={view} page={page} />
        </section>
        {selection && (
          <SelectionPanel
            panelRef={picked.detailRef}
            selection={selection}
            backlinks={picked.backlinks}
            onSelect={picked.open}
            onClose={close}
            onNew={newItem}
            editor={{
              epoch: picked.editorEpoch,
              collections,
              candidates: merge(notes.notes, library.results),
              onSaved: saved,
              onErased: erased,
              onDirty: guard.reportDirty,
              snapshot: picked.editorSnapshot,
              onSnapshot: picked.setEditorSnapshot,
            }}
          />
        )}
      </div>
    </div>
  );
}
