/**
 * /admin/drafts — the Drafts stage (owner request 2026-10-03), the step
 * before the Review Queue.
 *
 * Articles are written and kept here, saved in the site: a save is one API
 * call from any device, with no GitHub credential and no pull request. When
 * one is ready, Send to In Review moves it onto the Review Queue's In Review
 * filter — the same place the old "Import drafts from the repository" panel
 * landed files — where the provider is set and it goes on to the Publish
 * Queue. An article In Review that came from here can come back with Back to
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
import SharedPageHeader from '@/components/admin/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { useAuthReady } from '@/hooks/useAuthReady';
import DraftList from './drafts/DraftList';
import DraftEditor from './drafts/DraftEditor';
import DeepReviewPanel from '@/components/admin/deep-review/DeepReviewPanel';
import MarkdownDraftPanel from './drafts/MarkdownDraftPanel';
import { deleteConfirmCopy, describeSaveState } from './drafts/draftForm';
import { useDraftList } from './drafts/useDraftList';
import { useOpenDraft } from './drafts/useOpenDraft';
import { useDraftWrites } from './drafts/useDraftWrites';
import { useMarkdownDrafts } from './drafts/useMarkdownDrafts';
import { LEAVE_CONFIRM, useUnsavedGuard } from './drafts/useUnsavedGuard';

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
  'New draft starts one; Paste or upload brings in whole markdown files from your vault (or one pasted draft). Save keeps your text; two tabs cannot overwrite each other.',
  'Kind and idea origin classify the draft (what it becomes, how it started); set them before sending it on so downstream tools pick it up correctly.',
  'Where it goes next: Send to In Review puts the draft on the Review Queue under In Review. Back to Drafts brings it here again until it is approved.',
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

/** The Drafts stage laid out from its four hooks, asking first on any exit that would lose edits. */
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
  // A pending switch away from unsaved changes: () => void, run on confirm.
  const [pendingSwitch, setPendingSwitch] = useState(null);

  const { current, dirty } = editor;
  // A link out of the page with unsaved changes asks first, below, with the
  // same modal the in-page switch uses (AP-F12, #936).
  const leave = useUnsavedGuard(dirty);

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

  const handleSelect = (id) => {
    if (current?.id !== id) guardSwitch(() => editor.open(id));
  };

  /** Back to Drafts on another article than the open one leaves the open one. */
  const handleBackToDrafts = (target) => {
    if (target.id === current?.id) writes.backToDrafts(target);
    else guardSwitch(() => writes.backToDrafts(target));
  };

  const handleReloadLatest = () => {
    writes.clearErrors();
    if (current?.id) editor.open(current.id);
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
        onNew={() => guardSwitch(editor.startNew)}
        onRefresh={list.reload}
        refreshing={list.loading}
      />

      {/* Cards sit 16px apart; the header keeps its 24px. */}
      <div className="space-y-4">
        <MarkdownDraftPanel uploads={markdownDrafts} />
        <BrainContextPanel contentId={current?.id} />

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
            selectedId={current?.id || null}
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
                draft={current}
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
            {!editor.opening && current?.id && (
              <DraftDeepReview
                key={current.id}
                draft={current}
                dirty={dirty}
                reopen={editor.open}
              />
            )}
            {!editor.opening && !current && (
              <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
                Pick a draft from the list, or start one with <strong>New draft</strong>.
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmModal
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
        title={LEAVE_CONFIRM.title}
        description={LEAVE_CONFIRM.description}
        confirmLabel={LEAVE_CONFIRM.confirmLabel}
        onConfirm={leave.confirmLeave}
        onCancel={leave.cancelLeave}
      />
    </div>
  );
}
