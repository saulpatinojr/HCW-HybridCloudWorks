/**
 * /admin/session-catalog — the Session catalog (#2161): the owner's reusable
 * talks, each with everything a conference's call for papers usually asks
 * for, to copy field by field into any form. The Speaking Page tracks the
 * events; this holds the talks.
 *
 * PRIVATE. Nothing here is published: the container is named by no public
 * read (functions/src/lib/session-catalog/no-leak.test.js). The title
 * rationale, acceptance score and reviewer notes are the owner's own notes
 * and are kept in a box marked Internal.
 *
 * Every save that changes something makes a new version and adds a line to
 * the entry's change log naming the fields that changed.
 *
 * Under an open entry is its session profile (#2451): the year box, version,
 * Based on, checklist, submission tracker and the private sheet PDF
 * (docs/architecture/session-profiles.md).
 *
 * `?session=<id>` opens one entry (an event or a talk links here that way),
 * and an open entry lists the events it is given at (GivenAtBox, #2228).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Lock, Plus, RefreshCw, Server, ShieldAlert } from 'lucide-react';
import ConfirmModal from '@/components/admin/ConfirmModal';
import EmptyState from '@/components/admin/shared/EmptyState';
import NoStorageYet from '@/components/admin/shared/NoStorageYet';
import SharedPageHeader from '@/components/admin/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { satisfiesRole } from '@/config/adminNav';
import { useAdminRole } from '@/hooks/useAdminRole';
import { useAuthReady } from '@/hooks/useAuthReady';
import DeleteEntryModal from './sessionCatalog/DeleteEntryModal';
import EntryForm from './sessionCatalog/EntryForm';
import EntryList from './sessionCatalog/EntryList';
import EntryView from './sessionCatalog/EntryView';
import GivenAtBox from './sessionCatalog/GivenAtBox';
import ProfileForm from './sessionCatalog/ProfileForm';
import ProfileView from './sessionCatalog/ProfileView';
import { LINK_PARAMS } from '@/lib/itemLinks';
import {
  CATALOG_MIN_ROLE,
  PRIVATE_BANNER,
  emptyForm,
  formFromItem,
  isDirty,
  payloadFromForm,
} from './sessionCatalog/catalogModel';
import { profileFormFromItem, profilePayload } from './sessionCatalog/profileModel';
import { useCatalog } from './sessionCatalog/useCatalog';

const HELP = [
  'Each entry is one talk you can propose, with every field a call for papers usually asks for. Open one and use Copy beside a field to paste it into a form.',
  'The Speaking Page tracks events and proposals; this page holds the talks themselves.',
  'Every save that changes something makes a new version and records which fields changed.',
  'The Session profile under an entry keeps the year it was created, its version, a checklist, where you submitted it, and the PDF of its sheet.',
  'The box marked Internal holds your own notes (title rationale, acceptance score, reviewer notes). It is never meant for a form.',
];

/** The workflow that deploys the server code (the Azure Functions app). */
const SERVER_DEPLOY_URL =
  'https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/deploy-functions.yml';

/**
 * Shown when the server answers the catalog's routes with a plain 404: the
 * website is newer than the server, which has not been deployed since the
 * catalog was added. Nothing can be read or saved until it is.
 */
function ServerNotUpdated({ onRetry }) {
  return (
    <EmptyState
      icon={Server}
      title="The server has not been updated for the Session catalog yet"
      onRetry={onRetry}
      description={
        <>
          This page is live, but the server it talks to is an older version that does not have the
          catalog yet, so nothing can be read or saved here. It works once the server deploy has
          run: in{' '}
          <a
            href={SERVER_DEPLOY_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="underline"
          >
            the server deploy workflow (opens in a new tab)
          </a>
          , press Run workflow on the main branch, then approve the deployment. When it has
          finished, press Try again.
        </>
      }
    />
  );
}

function PrivateBanner() {
  return (
    <p
      role="note"
      className="flex items-center gap-2 rounded-xl border border-border bg-muted px-4 py-3 text-sm font-medium text-foreground"
    >
      <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
      {PRIVATE_BANNER}
    </p>
  );
}

function Alert({ children, tone = 'error' }) {
  const toneClass =
    tone === 'conflict'
      ? 'border-warn-border bg-warn-soft text-warn'
      : 'border-destructive/50 bg-destructive/10 text-destructive';
  return (
    <div
      role="alert"
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${toneClass}`}
    >
      {children}
    </div>
  );
}

/** The open entry: its fields, its session profile (#2451) and where it is given. */
function OpenEntry({ catalog, onEdit, onEditProfile, onDelete, onOpen }) {
  const { current, busy } = catalog;
  return (
    <div className="space-y-4">
      <EntryView item={current} onEdit={onEdit} onDelete={onDelete} busy={busy} />
      <ProfileView
        item={current}
        items={catalog.items}
        busy={busy}
        missing={catalog.profileMissing}
        onEdit={onEditProfile}
        onOpen={onOpen}
        onDownload={catalog.downloadSheet}
      />
      <GivenAtBox key={current.catalogId} sessionId={current.catalogId} />
    </div>
  );
}

/** What the right-hand column shows: a form, an entry, or a prompt. */
function Pane({ mode, form, setForm, catalog, onSubmit, onCancel, ...entryActions }) {
  const formProps = { form, onChange: setForm, onSubmit, onCancel, busy: catalog.busy };
  if (mode === 'profile' && catalog.current) {
    return (
      <ProfileForm
        {...formProps}
        item={catalog.current}
        items={catalog.items}
        missing={catalog.profileMissing}
        sheetActions={{
          onDownload: catalog.downloadSheet,
          onUpload: catalog.uploadSheet,
          onRemove: catalog.removeSheet,
        }}
      />
    );
  }
  if (form && mode !== 'profile') return <EntryForm {...formProps} mode={mode} />;
  if (catalog.opening) return <p className="text-sm text-muted-foreground">Opening…</p>;
  if (catalog.current) return <OpenEntry catalog={catalog} {...entryActions} />;
  return (
    <p className="text-sm text-muted-foreground">
      Choose an entry to read and copy it, or press New entry.
    </p>
  );
}

/** What Save sends from each form. Answers null when it was refused. */
const SAVES = {
  new: (catalog, form) => catalog.create(form.catalogId.trim(), payloadFromForm(form)),
  edit: (catalog, form) => catalog.update(payloadFromForm(form)),
  profile: (catalog, form) => catalog.saveProfile(profilePayload(form)),
};

function CatalogDesk() {
  const { authReady } = useAuthReady();
  const catalog = useCatalog({ authReady });
  const [mode, setMode] = useState(null); // null | 'new' | 'edit' | 'profile'
  const [form, setForm] = useState(null);
  const [original, setOriginal] = useState(null);
  const [asking, setAsking] = useState(null); // null | 'delete' | { next }
  const dirty = useMemo(() => Boolean(form) && isDirty(form, original), [form, original]);

  // `?session=<id>` opens that entry, once per id (#2228).
  const [searchParams] = useSearchParams();
  const linkedSession = searchParams.get(LINK_PARAMS.session);
  const openedLink = useRef(null);
  const { open: openEntry } = catalog;
  useEffect(() => {
    if (!authReady || !linkedSession || openedLink.current === linkedSession) return;
    openedLink.current = linkedSession;
    (async () => {
      await openEntry(linkedSession);
    })();
  }, [authReady, linkedSession, openEntry]);

  const endForm = () => {
    setMode(null);
    setForm(null);
    setOriginal(null);
  };
  const guard = (next) => (dirty ? setAsking({ next }) : next());

  const startForm = (nextMode, filled) => {
    catalog.clearErrors();
    setMode(nextMode);
    setForm(filled);
    setOriginal(filled);
  };
  const startNew = () =>
    guard(() => {
      catalog.close();
      startForm('new', emptyForm());
    });
  const startEdit = () => startForm('edit', formFromItem(catalog.current));
  const startProfile = () => startForm('profile', profileFormFromItem(catalog.current));
  const select = (id) =>
    guard(() => {
      endForm();
      catalog.clearErrors();
      catalog.open(id);
    });

  const submit = async () => {
    if (await SAVES[mode](catalog, form)) endForm();
  };

  const answer = async () => {
    const asked = asking;
    setAsking(null);
    if (asked === 'delete') await catalog.remove();
    else {
      endForm();
      asked?.next?.();
    }
  };

  const reloadLatest = () => {
    const id = catalog.current?.catalogId;
    catalog.clearErrors();
    endForm();
    if (id) catalog.open(id);
    catalog.reload();
  };

  return (
    <div className="space-y-6">
      <SharedPageHeader
        help={HELP}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              onClick={startNew}
              disabled={catalog.serverMissing || catalog.notProvisioned}
              className="gap-1"
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> New entry
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={catalog.reload}
              disabled={catalog.loading}
              className="gap-1"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" /> Refresh
            </Button>
          </div>
        }
      />
      <PrivateBanner />
      {catalog.serverMissing && <ServerNotUpdated onRetry={catalog.reload} />}
      {!catalog.serverMissing && catalog.notProvisioned && (
        <NoStorageYet
          title="The Session catalog has no storage yet"
          keeps="The catalog keeps its entries"
          container="session_catalog"
          onRetry={catalog.reload}
        />
      )}
      {!catalog.serverMissing && !catalog.notProvisioned && (
        <>
          {catalog.error && <Alert>{catalog.error}</Alert>}
          {catalog.conflict && (
            <Alert tone="conflict">
              <span>
                {catalog.conflict} Your text is still in the form; copy anything you want to keep
                before reloading.
              </span>
              <Button size="sm" variant="outline" onClick={reloadLatest}>
                Reload latest
              </Button>
            </Alert>
          )}
          <div className="grid gap-4 lg:grid-cols-[minmax(16rem,20rem)_1fr]">
            <EntryList
              items={catalog.items}
              selectedId={catalog.current?.catalogId ?? null}
              onSelect={select}
              loading={catalog.loading}
            />
            <div className="min-w-0">
              <Pane
                mode={mode}
                form={form}
                setForm={setForm}
                catalog={catalog}
                onSubmit={submit}
                onCancel={() => guard(endForm)}
                onEdit={startEdit}
                onEditProfile={startProfile}
                onOpen={select}
                onDelete={() => setAsking('delete')}
              />
            </div>
          </div>
        </>
      )}
      {asking === 'delete' && catalog.current && (
        <DeleteEntryModal
          catalogId={catalog.current.catalogId}
          onConfirm={answer}
          onCancel={() => setAsking(null)}
        />
      )}
      <ConfirmModal
        open={Boolean(asking && asking !== 'delete')}
        title="Discard what you typed?"
        description="The form has changes that are not saved. Leave it and lose them?"
        confirmLabel="Discard"
        onConfirm={answer}
        onCancel={() => setAsking(null)}
      />
    </div>
  );
}

export default function SessionCatalogPage() {
  const role = useAdminRole();
  // A missing role (no provider above, as in a test) says nothing; the API still answers for itself.
  const allowed = role === null || satisfiesRole(role, CATALOG_MIN_ROLE);
  if (allowed) return <CatalogDesk />;
  return (
    <div className="space-y-6">
      <SharedPageHeader help={HELP} />
      <PrivateBanner />
      <EmptyState
        icon={ShieldAlert}
        title="The Session catalog is the owner's alone"
        description="Ask the owner if you need access."
      />
    </div>
  );
}
