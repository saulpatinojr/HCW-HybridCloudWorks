/**
 * /admin/drafts — the Drafts stage (owner request 2026-10-03), the step
 * before the Review queue.
 *
 * Articles are written and kept here, saved in the site: a save is one API
 * call from any device, with no GitHub credential and no pull request. When
 * one is ready, Send for review moves it onto the Review queue's In review
 * filter — the same place the old "Import drafts from the repository" panel
 * landed files — where the provider is set and it goes on to the Publish
 * Queue. An article In review that came from here can come back with Back to
 * Drafts; one that is live is never touched from this page.
 *
 * The "Paste or upload" card brings whole `.md` files in (the owner's
 * private vault; several at once, one request each) or one pasted draft, as
 * drafts. There is no import from the repository: pre-publish drafts do not
 * live in the public repository (owner rule 2026-10-25). After the upload,
 * this page is the article's source of truth.
 *
 * TWO TABS. Every write carries the etag of the version on screen, and the
 * API refuses it (412, code CONFLICT) when the stored version has moved on.
 * The page keeps the owner's text and offers to reload the latest; it never
 * retries a save over someone else's.
 *
 * The state is in hooks beside this file — the list, the open article, the
 * writes and the markdown upload — and this component lays them out. Server side:
 * functions/src/lib/cms/drafts-handlers.js, drafts.js and drafts-stage.js.
 */
import React, { useEffect, useRef, useState } from 'react';
import { toneClasses } from '@/lib/status';
import { useSearchParams } from 'react-router';
import BrainContextPanel from '@/components/admin/BrainContextPanel';
import { FilePen, Loader2, Plus, RefreshCw } from 'lucide-react';
import ConfirmModal from '@/components/admin/ConfirmModal';
import DeletePieceModal from '@/components/admin/shared/piece-outputs/DeletePieceModal';
import SharedPageHeader from '@/components/admin/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { useAuthReady } from '@/hooks/useAuthReady';
import DraftList from './drafts/DraftList';
import DraftEditor from './drafts/DraftEditor';
import DraftWriterCard, { WRITER_CARD_ID } from './drafts/DraftWriterCard';
import NewDraftDialog from './drafts/NewDraftDialog';
import DeepReviewPanel from '@/components/admin/deep-review/DeepReviewPanel';
import MarkdownDraftPanel from './drafts/MarkdownDraftPanel';
import { deleteConfirmCopy, describeSaveState } from './drafts/draftForm';
import { useDraftList } from './drafts/useDraftList';
import { useOpenDraft } from './drafts/useOpenDraft';
import { useDraftWrites } from './drafts/useDraftWrites';
import { useDraftWriter } from './drafts/useDraftWriter';
import { NEW_STORY } from './drafts/useWriterStories';
import { useMarkdownDrafts } from './drafts/useMarkdownDrafts';
import { LEAVE_CONFIRM, LEAVE_WRITER_CONFIRM, useUnsavedGuard } from './drafts/useUnsavedGuard';

function Alert({ tone = 'error', children }) {
  const toneClass =
    tone === 'conflict'
      ? toneClasses('warn').box
      : 'border-destructive/50 bg-destructive/10 text-destructive';
  return (
    <div
      role="alert"
      className={`flex flex-wrap items-center justify-between gap-3 rounded-md border px-4 py-3 text-sm ${toneClass}`}
    >
      {children}
    </div>
  );
}

const DRAFTS_HELP = [
  'What this page is: the writing desk before the pipeline. Articles written here are saved in the site from any device; nothing is published from this page.',
  'New draft starts a blank one, or writes a first version from a web link you paste. Improve this draft suggests a better version of one you have; nothing changes until you accept it.',
  'The AI button beside Title and Subtitle suggests three new ones in your voice; pick one or keep yours. The caret on Body and on Preview shows that one alone.',
  'Paste or upload brings in whole markdown files from your vault (or one pasted draft). Save keeps your text; two tabs cannot overwrite each other.',
  'Say what the draft becomes and how it started before you send it on, so the right tools pick it up.',
  'Where it goes next: Send for review puts the draft on the Review queue under In review. Back to Drafts brings it here again until it is approved.',
];

function PageHeader({ onNew, onRefresh, refreshing }) {
  return (
    <SharedPageHeader
      icon={FilePen}
      title="Drafts"
      help={DRAFTS_HELP}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={onNew} className="gap-1">
            <Plus className="h-4 w-4" /> New draft
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={onRefresh}
            disabled={refreshing}
            className="gap-1"
          >
            <RefreshCw className="h-4 w-4" /> Refresh
          </Button>
        </div>
      }
    />
  );
}

/**
 * The Deep review card under the editor (ADR 0051). When a review ends the
 * draft is opened again, so the page holds the version the review wrote and a
 * save does not meet a conflict; that happens only for the draft that was
 * reviewed, only if it is still the one open (the card is keyed by its id,
 * so it unmounts when another opens), and only with no unsaved edits on
 * screen. Otherwise the conflict banner keeps the text if a save meets one.
 */
function DraftDeepReview({ draft, dirty, reopen }) {
  // Read when the review ends, which can be minutes after the render that started it.
  const dirtyRef = useRef(dirty);
  const mounted = useRef(true);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return (
    <div className="mt-4">
      <DeepReviewPanel
        contentId={draft.id}
        review={draft.deepReview || null}
        text={draft.fields}
        dirty={dirty}
        onReviewed={() => {
          if (mounted.current && !dirtyRef.current) reopen(draft.id);
        }}
      />
    </div>
  );
}

/** The AI writer card under the editor, for a saved draft that can still be edited (ADR 0053). */
function DraftAiWriter({ editor, writes, writer, onRefresh }) {
  const { current, form, dirty } = editor;
  if (editor.opening || !current?.id || !current.actions?.edit) return null;
  return (
    <div className="mt-4">
      <DraftWriterCard
        draft={current}
        body={form.body}
        dirty={dirty}
        busy={Boolean(writes.busy)}
        running={writer.runningOn(current.id)}
        error={writer.errorOn(current.id)}
        story={writer.storyOf(current)}
        onStory={(story) => writer.setStory(current.id, story)}
        pasted={writer.pastedOn(current.id)}
        onPasted={(text) => writer.setPasted(current.id, text)}
        onRun={(request) => {
          writes.clearErrors();
          writer.run(current, request);
        }}
        onAction={writes.writerAction}
        onBody={(body) => editor.change('body', body)}
        onRefresh={onRefresh}
      />
    </div>
  );
}

/**
 * Says when the writer starts and ends. The region is always on the page,
 * because a screen reader misses one that appears together with its words.
 * The button that was pressed goes away while the writer works, so focus that
 * fell off the page is put on the card.
 */
function WriterNews({ news, currentId }) {
  const heard = useRef(null);
  useEffect(() => {
    if (!news || heard.current === news) return;
    heard.current = news;
    if (news.id === currentId && document.activeElement === document.body) {
      document.getElementById(WRITER_CARD_ID)?.focus({ preventScroll: true });
    }
  }, [news, currentId]);
  return (
    <p aria-live="polite" className="sr-only">
      {news?.text}
    </p>
  );
}

/** The Drafts stage laid out from its hooks, asking first on any exit that would lose edits. */
export default function DraftsPage() {
  const { authReady } = useAuthReady();
  const { toast } = useToast();
  const list = useDraftList(authReady);
  const editor = useOpenDraft(list.upsert);
  // A link into this page (`?draft=<id>`, the editUrl every draft answer
  // carries) opens that draft once the list has loaded. Once only: after that
  // the page is the owner's, and the parameter is not kept in step with what
  // they open next.
  const [searchParams] = useSearchParams();
  const linkedId = searchParams.get('draft');
  const linkOpened = useRef(false);
  const writes = useDraftWrites({ editor, list, toast });
  const markdownDrafts = useMarkdownDrafts({ list, toast });
  const writer = useDraftWriter({ editor, list });
  const [choosingNew, setChoosingNew] = useState(false);
  // A pending switch away from unsaved changes: () => void, run on confirm.
  const [pendingSwitch, setPendingSwitch] = useState(null);

  const { current, dirty } = editor;
  const currentId = current?.id ?? null;
  // A link out of the page with unsaved changes asks first, below, with the
  // same modal the in-page switch uses (AP-F12, #936).
  const leave = useUnsavedGuard(dirty || writer.hasUnsent);

  /** Run `next` now, or after the owner agrees to drop unsaved changes. */
  const guardSwitch = (next) => {
    const run = () => {
      writes.clearErrors();
      next();
    };
    if (dirty) setPendingSwitch(() => run);
    else run();
  };
  useEffect(() => {
    // Also wait out a write in flight: when it returns, useDraftWrites shows
    // its result, which would replace a linked draft opened in the meantime.
    // And hold while a failed write's error or conflict is on screen, so the
    // switch (which clears them) does not hide what went wrong.
    const waiting = list.loading || writes.busy || writes.actionError || writes.conflict;
    if (!linkedId || linkOpened.current || waiting) return;
    linkOpened.current = true;
    // Through the same guard as an in-page switch: if the owner started a new
    // draft while the list was still loading, the link asks before replacing
    // it. Deferred a tick so the guard's state change is not made inside the
    // effect body itself.
    if (editor.current?.id !== linkedId)
      queueMicrotask(() => guardSwitch(() => editor.open(linkedId)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open once, when the list first loads with no write in flight
  }, [linkedId, list.loading, writes.busy, writes.actionError, writes.conflict]);

  /** Open a draft fresh: its own record says how the writer's last run went. */
  const reopen = (id) => {
    writer.clearError(id);
    editor.open(id);
  };

  const handleSelect = (id) => {
    if (currentId !== id) guardSwitch(() => reopen(id));
  };

  /** Back to Drafts on another article than the open one leaves the open one. */
  const handleBackToDrafts = (target) => {
    if (target.id === currentId) writes.backToDrafts(target);
    else guardSwitch(() => writes.backToDrafts(target));
  };

  const handleReloadLatest = () => {
    writes.clearErrors();
    if (currentId) editor.open(current.id);
    list.reload();
  };

  const saveState = describeSaveState({
    saving: writes.busy === 'save',
    error: Boolean(writes.actionError || writes.conflict) && dirty,
    dirty,
    isNew: editor.isNew,
  });
  const deleteCopy = deleteConfirmCopy(current);
  const actionError = writes.actionError || editor.openError;

  return (
    <div className="space-y-6">
      <PageHeader
        onNew={() => guardSwitch(() => setChoosingNew(true))}
        onRefresh={list.reload}
        refreshing={list.loading}
      />

      {/* Cards sit 16px apart; the header keeps its 24px. */}
      <div className="space-y-4">
        <MarkdownDraftPanel uploads={markdownDrafts} />
        <BrainContextPanel contentId={currentId} />

        {list.error && <Alert>{list.error}</Alert>}
        {writes.conflict && (
          <Alert tone="conflict">
            <span>
              {writes.conflict} Your text is still in the editor; copy anything you want to keep
              before reloading.
            </span>
            <Button size="sm" variant="outline" onClick={handleReloadLatest}>
              Reload latest
            </Button>
          </Alert>
        )}
        {actionError && <Alert>{actionError}</Alert>}

        {/* Each column may shrink to the screen, so a long unbroken title breaks
            instead of pushing the Page sideways on a phone (#2064, item 21). */}
        <div
          className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(16rem,20rem)_minmax(0,1fr)] [&>*]:min-w-0"
          data-testid="drafts-columns"
        >
          <DraftList
            drafts={list.drafts}
            loading={list.loading}
            selectedId={currentId}
            unsavedNew={editor.isNew}
            busy={Boolean(writes.busy)}
            onSelect={handleSelect}
            onBackToDrafts={handleBackToDrafts}
          />
          <div>
            {editor.opening && (
              <p className="mb-0 flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Opening…
              </p>
            )}
            {!editor.opening && current && (
              <DraftEditor
                key={editor.sitting}
                draft={writer.lock(current, writes.replacing)}
                form={editor.form}
                onChange={editor.change}
                saveState={saveState}
                dirty={dirty}
                busy={writes.busy}
                onSave={writes.save}
                onSendToReview={writes.sendToReview}
                onDelete={writes.askDelete}
                onBackToDrafts={() => writes.backToDrafts(current)}
              />
            )}
            <DraftAiWriter
              key={`writer-${currentId}`}
              editor={editor}
              writes={writes}
              writer={writer}
              onRefresh={() => guardSwitch(() => reopen(current.id))}
            />
            {!editor.opening && currentId && (
              <DraftDeepReview
                key={current.id}
                draft={current}
                dirty={dirty}
                reopen={editor.open}
              />
            )}
            {!editor.opening && !current && (
              <div className="rounded-xl bg-low p-4 text-muted-foreground md:p-6">
                Pick a draft from the list, or start one with <strong>New draft</strong>.
              </div>
            )}
          </div>
        </div>
      </div>

      <WriterNews news={writer.news} currentId={currentId} />
      <NewDraftDialog
        open={choosingNew}
        story={writer.newStory}
        onStory={(story) => writer.setStory(NEW_STORY, story)}
        onClose={() => setChoosingNew(false)}
        onBlank={() => {
          setChoosingNew(false);
          editor.startNew();
        }}
        onWrite={async (from) => {
          await writer.startFromLink(from);
          setChoosingNew(false);
        }}
      />
      <DeletePieceModal
        contentId={current?.id}
        open={writes.confirmingDelete}
        title={deleteCopy.title}
        description={deleteCopy.description}
        confirmLabel="Delete"
        onConfirm={writes.confirmDelete}
        onCancel={writes.cancelDelete}
      />
      <ConfirmModal
        open={Boolean(pendingSwitch)}
        title="Discard unsaved changes?"
        description="This draft has changes that are not saved. Leave it and lose them?"
        confirmLabel="Discard changes"
        onConfirm={() => {
          const next = pendingSwitch;
          setPendingSwitch(null);
          next?.();
        }}
        onCancel={() => setPendingSwitch(null)}
      />
      <ConfirmModal
        open={leave.leaving}
        {...(dirty ? LEAVE_CONFIRM : LEAVE_WRITER_CONFIRM)}
        onConfirm={leave.confirmLeave}
        onCancel={leave.cancelLeave}
      />
    </div>
  );
}
