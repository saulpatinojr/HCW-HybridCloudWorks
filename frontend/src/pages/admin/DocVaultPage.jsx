/**
 * /admin/doc-vault — the Doc Vault (owner request 2026-10-26): the owner's
 * own templates, applications, letters, agreements, certificates, invoices,
 * pictures and notes, kept in the site and shown to nobody else. Paste a
 * document or upload files of any of these kinds; open one to look at it, copy it (as saved, or as plain text for
 * a form or an email), edit it, see its history and restore an earlier
 * version, or move it to Trash.
 *
 * WHERE THE PAPERS ARE KEPT (owner instruction 2026-12-23). The vault is the one
 * place a file is stored. An Ambassador application, or an evidence item, picks
 * from it and keeps a reference to the file (components/admin/shared/
 * vault-files/), so a certificate is stored once however many records use it.
 * The Evidence tab still holds the RECORD of a contribution: what it was, when,
 * and which requirement it meets.
 *
 * PRIVATE, AND IT SAYS SO. The banner under the title stays on screen in every
 * state. The routes need the publisher role (functions/src/lib/doc-vault/
 * model.js says why), so a signed-in editor or viewer is told so here and
 * nothing is requested for them. No document is ever public: the container is
 * named by no public read (functions/src/lib/doc-vault/no-leak.test.js).
 *
 * THE LAYOUT (owner request 2026-12-23). The categories are a rail on the
 * left, the way a file manager shows folders, with Trash at its foot. Since
 * 2026-12-24 the owner can add folders of their own there ("New folder") and
 * remove one while it is empty; a server from before that sends no folder
 * list, and the rail then shows the built-in ones only. The
 * right is one thing at a time: the list (docVault/DocTable.jsx), or the
 * document, form or upload panel that was opened from it, full width, under a
 * "Back to the list" button.
 *
 * The state is in hooks beside this file (docVault/): the list, the open
 * document and the writes, the form, and the file uploads. This component lays
 * them out, and asks first before any exit that would lose typed text.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, FilePlus, FileUp, RefreshCw } from 'lucide-react';
import ConfirmModal from '@/components/admin/ConfirmModal';
import SharedPageHeader from '@/components/admin/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { satisfiesRole } from '@/config/adminNav';
import { useAdminRole } from '@/hooks/useAdminRole';
import { useAuthReady } from '@/hooks/useAuthReady';
import { useUnsavedGuard } from './drafts/useUnsavedGuard';
import useVaultFiles from '@/components/admin/shared/vault-files/useVaultFiles';
import CategoryRail from './docVault/CategoryRail';
import DocPane, { paneKind } from './docVault/DocPane';
import DocTable from './docVault/DocTable';
import { Alert, NeedsPublisher, NotProvisioned, PrivateBanner } from './docVault/Notices';
import {
  DEFAULT_SORT,
  DOC_VAULT_MIN_ROLE,
  EMPTY_FILTERS,
  KEPT_VERSIONS,
  TRASH_DAYS,
  canAddFolders,
  filesByDocument,
  filterDocuments,
  folderNamesOf,
  foldersOf,
  payloadFromForm,
  sortDocuments,
} from './docVault/docVaultModel';
import { downloadRow } from './docVault/rowDownload';
import { useDocForm } from './docVault/useDocForm';
import { useDocUploads } from './docVault/useDocUploads';
import { useDocVault } from './docVault/useDocVault';
import { useVaultFolders } from './docVault/useVaultFolders';

/**
 * The "How this works" lines. Kept short enough to fit a small phone without
 * scrolling (#1951). That nothing here is published is said by the private
 * line under the title, which stays on the page.
 */
const HELP = [
  'How it is laid out: the categories on the left work like folders, and Trash is at the bottom. Press New folder there to add a folder of your own; an empty one of yours can be removed with the small cross beside it. The list can be searched, filtered by tag or type, put in another order, and shown as rows or tiles. Press a name to open it; the buttons at the end of a row download it or move it to Trash.',
  'What goes here: agreements, certificates, invoices, pictures, letters, templates and notes. A PDF, picture or Office file is kept exactly as it is; text can be read and copied.',
  'An Ambassador application or evidence item can use any file kept here: press Choose from the vault there. The record of a contribution itself stays on the Evidence tab.',
  `Adding a document with the same title and category as one already here does not make a copy: it becomes the newest version. The newest ${KEPT_VERSIONS} versions are kept, and any of them can be restored.`,
  `Deleting moves a document to Trash for ${TRASH_DAYS} days. Put it back, or delete it for good, from the Trash list.`,
];

/** The three questions the page asks before it acts, by name. */
const QUESTIONS = {
  trash: {
    title: 'Move this document to Trash?',
    description: `It leaves the vault list and waits in Trash for ${TRASH_DAYS} days, with its history. You can put it back until then. While it is there, an Ambassador application or evidence item that uses its file cannot open it.`,
    confirmLabel: 'Move to Trash',
    destructive: true,
  },
  forever: {
    title: 'Delete this document for good?',
    description:
      'The document, all of its earlier versions and its attached files are removed from the vault now. This cannot be undone. Backup copies of the text are kept for up to 35 days, and of the attached files for up to about 37 days, then deleted automatically.',
    confirmLabel: 'Delete forever',
    destructive: true,
  },
  restore: {
    title: 'Make this version the newest?',
    description:
      'The text that is newest now becomes the next entry in History, so nothing is lost by restoring.',
    confirmLabel: 'Restore this version',
    destructive: false,
  },
};

const LAYOUT_KEY = 'hcw.docVault.layout';
const NO_DOCUMENTS = Object.freeze([]);

/** Rows or tiles, as chosen last time in this browser; rows when nothing is kept or readable. */
function readLayout() {
  try {
    return window.localStorage.getItem(LAYOUT_KEY) === 'tiles' ? 'tiles' : 'rows';
  } catch {
    return 'rows';
  }
}

function rememberLayout(layout) {
  try {
    window.localStorage.setItem(LAYOUT_KEY, layout);
  } catch {
    // A browser that keeps nothing still shows the layout chosen, until the page is left.
  }
}

/** The list's heading: the place on the rail it is showing. */
function headingFor(view, category) {
  if (view === 'trash') return 'Trash';
  return category || 'All documents';
}

function PageActions({ onPaste, onUpload, onRefresh, loading }) {
  return (
    // The shared header's actions box wraps its buttons on a phone (#2054),
    // so this row needs no width cap of its own.
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" onClick={onPaste} className="gap-1">
        <FilePlus className="h-4 w-4" aria-hidden="true" /> Paste a document
      </Button>
      <Button size="sm" variant="outline" onClick={onUpload} className="gap-1">
        <FileUp className="h-4 w-4" aria-hidden="true" /> Upload files
      </Button>
      <Button size="sm" variant="outline" onClick={onRefresh} disabled={loading} className="gap-1">
        <RefreshCw className="h-4 w-4" aria-hidden="true" /> Refresh
      </Button>
    </div>
  );
}

/** The vault laid out from its hooks, asking first on any exit that would lose typed text. */
/**
 * The vault's own counts, kept while Trash is on screen (its list answers
 * Trash's). Set while rendering, not in an effect: the rail then never shows
 * a count one paint behind the list beside it. The counts are the vault's as
 * last read, so after a Put back in Trash they are one behind until the vault
 * is opened again. `folders` is the server's folder list, kept the same way;
 * null from a server that sends none.
 */
function useVaultCounts({ list, view, loading, listError }) {
  const [kept, setKept] = useState({ counts: null, folders: null, total: null });
  const fresh = view === 'active' && !loading && !listError;
  if (fresh && kept.counts !== list.counts) {
    setKept({ counts: list.counts, folders: list.folders, total: list.total });
  }
  return kept;
}

/** A download or a write started from a list row. `busyRow` is the row whose answer is awaited. */
function useRowWork({ toast, listHeading }) {
  const [busyRow, setBusyRow] = useState(null);

  const download = async (doc, file) => {
    setBusyRow(doc.id);
    try {
      await downloadRow(doc, file);
    } catch (error) {
      toast({ title: 'Not downloaded', description: error.message, variant: 'destructive' });
    } finally {
      setBusyRow(null);
    }
  };

  /** Afterwards focus goes to the list's heading, because the row may be gone. */
  const onRow = async (doc, write) => {
    setBusyRow(doc.id);
    try {
      await write(doc);
    } finally {
      setBusyRow(null);
      listHeading.current?.focus();
    }
  };

  return { busyRow, download, onRow };
}

/** Can a folder be added here: yes, not until the next server deploy, or not known yet. */
function newFoldersState(vaultCounts) {
  if (vaultCounts.counts === null) return 'unknown';
  return canAddFolders(vaultCounts) ? 'yes' : 'later';
}

/** Do what a confirmed question asked: about a list row, or about the open document. */
async function answerQuestion(asked, vault, onRow) {
  if (asked?.name === 'restore') return vault.restoreVersion(asked.version);
  const write = { trash: vault.moveToTrash, forever: vault.deleteForever }[asked?.name];
  if (!write) return undefined;
  return asked.doc ? onRow(asked.doc, write) : write();
}

/**
 * Keyboard focus follows the swap between the list and what was opened from
 * it: the button that was pressed is gone from the page, and focus left on
 * nothing starts a keyboard or screen reader user again from the top. Not on
 * the first paint, which must not take focus from the page's own start.
 */
function useSwapFocus(showsList, listHeading, backButton) {
  const lastShowedList = useRef(showsList);
  useEffect(() => {
    if (lastShowedList.current === showsList) return;
    lastShowedList.current = showsList;
    (showsList ? listHeading : backButton).current?.focus();
  }, [showsList, listHeading, backButton]);
}

/** Someone else changed the document first. What to do next depends on whether a form holds typed text. */
function ConflictAlert({ conflict, hasForm, onReload }) {
  if (!conflict) return null;
  return (
    <Alert tone="conflict">
      <span>
        {conflict}{' '}
        {hasForm
          ? 'Your text is still in the form; copy anything you want to keep before reloading.'
          : 'Nothing was changed. Reload to see it as it is now, then try again.'}
      </span>
      <Button size="sm" variant="outline" onClick={onReload}>
        Reload latest
      </Button>
    </Alert>
  );
}

function DocVaultDesk() {
  const { authReady } = useAuthReady();
  const { toast } = useToast();
  const vault = useDocVault({ authReady, toast });
  const vaultCounts = useVaultCounts(vault);
  // The folders a document may be filed in: the server's list when it sent
  // one, the built-in categories from a server that does not yet.
  const folders = useMemo(() => foldersOf(vaultCounts), [vaultCounts]);
  const folderNames = useMemo(() => folderNamesOf(vaultCounts), [vaultCounts]);
  const editor = useDocForm(folderNames);
  const [pane, setPane] = useState('view');
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [sort, setSort] = useState(DEFAULT_SORT);
  const [layout, setLayout] = useState(readLayout);
  const [question, setQuestion] = useState(null);
  const [pendingSwitch, setPendingSwitch] = useState(null);
  const listHeading = useRef(null);
  const backButton = useRef(null);
  const leave = useUnsavedGuard(editor.dirty);
  // What each stored file is (PDF, picture ...) and its size. A server from
  // before the file list answers nothing here, and the rows say "Stored file".
  const library = useVaultFiles({ enabled: authReady });
  const byDocument = useMemo(() => filesByDocument(library.files), [library.files]);
  const reloadAll = () => {
    library.reload();
    return vault.reload();
  };
  const uploads = useDocUploads({ reload: reloadAll, toast });

  const { list } = vault;
  // A read that failed leaves the list of the view before it in state; that is
  // not this view's, so nothing of it is shown or counted.
  const documents = vault.listError ? NO_DOCUMENTS : list.documents;
  const ownFolders = useVaultFolders({ reload: reloadAll, toast });

  const shown = useMemo(
    () => sortDocuments(filterDocuments(documents, filters, byDocument), sort, byDocument),
    [documents, filters, sort, byDocument]
  );
  const { current } = vault;

  /** Run `next` now, or after the owner agrees to drop what is typed. */
  const guardSwitch = (next) => {
    if (editor.dirty) setPendingSwitch(() => next);
    else next();
  };

  const select = (id) =>
    guardSwitch(() => {
      editor.cancel();
      vault.clearErrors();
      setPane('view');
      vault.open(id);
    });

  const startPaste = () =>
    guardSwitch(() => {
      vault.clearErrors();
      setPane('view');
      editor.startNew(filters.category);
    });

  const startUpload = () =>
    guardSwitch(() => {
      vault.clearErrors();
      editor.cancel();
      setPane('upload');
    });

  /** Back to the list: whatever was open on the right is closed. */
  const backToList = () =>
    guardSwitch(() => {
      editor.cancel();
      vault.clearErrors();
      setPane('view');
      vault.close();
    });

  /** A place on the rail: a category (or all of them) of the vault, or Trash. */
  const goTo = (nextView, category = '') =>
    guardSwitch(() => {
      editor.cancel();
      vault.clearErrors();
      setPane('view');
      vault.close();
      // The search, tag and type belong to the list they were typed over: the
      // vault's tags are not Trash's, so a tag kept across would filter unseen.
      setFilters((before) =>
        nextView === vault.view ? { ...before, category } : { ...EMPTY_FILTERS, category }
      );
      vault.setView(nextView);
    });

  /** Remove an empty folder; if the list was showing it, show all documents instead. */
  const removeFolder = async (name) => {
    const gone = await ownFolders.remove(name);
    if (gone && filters.category === name) setFilters((before) => ({ ...before, category: '' }));
  };

  const chooseLayout = (next) => {
    setLayout(next);
    rememberLayout(next);
  };

  const { busyRow, download, onRow } = useRowWork({ toast, listHeading });

  const rowActions = {
    onOpen: select,
    onDownload: download,
    onTrash: (doc) => setQuestion({ name: 'trash', doc }),
    onPutBack: (doc) => onRow(doc, vault.putBack),
    onDeleteForever: (doc) => setQuestion({ name: 'forever', doc }),
  };

  const submit = async () => {
    const fields = payloadFromForm(editor.form);
    const saved = editor.mode === 'edit' ? await vault.update(fields) : await vault.create(fields);
    if (saved) editor.cancel();
  };

  const reloadLatest = () => {
    vault.clearErrors();
    editor.cancel();
    if (current) vault.open(current.document.id);
    vault.reload();
  };

  const answer = () => {
    const asked = question;
    setQuestion(null);
    return answerQuestion(asked, vault, onRow);
  };

  const wording = QUESTIONS[question?.name] ?? QUESTIONS.trash;
  const error = vault.listError || vault.openError || vault.actionError;
  const kind = paneKind({
    formMode: editor.mode,
    pane,
    opening: vault.opening,
    hasDocument: Boolean(current),
  });

  useSwapFocus(kind === 'empty', listHeading, backButton);

  return (
    // No width of its own: the Page fills the admin's content column (#1951).
    <div className="space-y-6">
      <SharedPageHeader
        help={HELP}
        actions={
          <PageActions
            onPaste={startPaste}
            onUpload={startUpload}
            onRefresh={reloadAll}
            loading={vault.loading}
          />
        }
      />
      <PrivateBanner />

      {vault.notProvisioned ? (
        <NotProvisioned onRetry={vault.reload} />
      ) : (
        <>
          {error && <Alert>{error}</Alert>}
          <ConflictAlert
            conflict={vault.conflict}
            hasForm={Boolean(editor.mode)}
            onReload={reloadLatest}
          />
          <div className="grid gap-4 lg:grid-cols-[13rem_minmax(0,1fr)] lg:items-start">
            <CategoryRail
              view={vault.view}
              category={filters.category}
              folders={folders}
              total={vaultCounts.total}
              onAll={() => goTo('active')}
              onCategory={(name) => goTo('active', name)}
              onTrash={() => goTo('trash')}
              newFolders={newFoldersState(vaultCounts)}
              onAddFolder={ownFolders.add}
              onRemoveFolder={removeFolder}
              removing={ownFolders.removing}
            />
            <div className="min-w-0 space-y-3">
              {kind === 'empty' ? (
                <DocTable
                  view={vault.view}
                  heading={headingFor(vault.view, filters.category)}
                  shown={shown}
                  total={vault.list.total}
                  truncated={vault.list.truncated}
                  tags={vault.list.tags}
                  filters={filters}
                  onFilters={setFilters}
                  sort={sort}
                  onSort={setSort}
                  layout={layout}
                  onLayout={chooseLayout}
                  byDocument={byDocument}
                  actions={rowActions}
                  busyId={busyRow}
                  locked={Boolean(vault.busy)}
                  headingRef={listHeading}
                  loading={vault.loading}
                />
              ) : (
                <>
                  <Button
                    ref={backButton}
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={backToList}
                    className="gap-1"
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to the list
                  </Button>
                  <DocPane
                    kind={kind}
                    editor={editor}
                    vault={vault}
                    uploads={uploads}
                    categories={folderNames}
                    onSubmit={submit}
                    onCloseUpload={() => setPane('view')}
                    onAsk={setQuestion}
                    toast={toast}
                  />
                </>
              )}
            </div>
          </div>
        </>
      )}

      <ConfirmModal
        open={Boolean(question)}
        title={wording.title}
        description={wording.description}
        confirmLabel={wording.confirmLabel}
        destructive={wording.destructive}
        onConfirm={answer}
        onCancel={() => setQuestion(null)}
      />
      <ConfirmModal
        open={Boolean(pendingSwitch)}
        title="Discard what you typed?"
        description="The form has text that is not saved. Leave it and lose that text?"
        confirmLabel="Discard"
        onConfirm={() => {
          const next = pendingSwitch;
          setPendingSwitch(null);
          editor.cancel();
          next?.();
        }}
        onCancel={() => setPendingSwitch(null)}
      />
      <ConfirmModal
        open={leave.leaving}
        title="Leave this page?"
        description="The form has text that is not saved. Leave without saving it?"
        confirmLabel="Leave without saving"
        onConfirm={leave.confirmLeave}
        onCancel={leave.cancelLeave}
      />
    </div>
  );
}

export default function DocVaultPage() {
  const role = useAdminRole();
  // A missing role (no provider above, as in a test) says nothing; the API still answers for itself.
  const allowed = role === null || satisfiesRole(role, DOC_VAULT_MIN_ROLE);
  if (allowed) return <DocVaultDesk />;
  return (
    // No width of its own: the Page fills the admin's content column (#1951).
    <div className="space-y-6">
      <SharedPageHeader help={HELP} />
      <PrivateBanner />
      <NeedsPublisher />
    </div>
  );
}
