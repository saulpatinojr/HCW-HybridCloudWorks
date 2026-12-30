/**
 * The Second Brain page's views (Inbox and Topics, Library, Map) and the
 * pieces around them: the item list, the page header, the panel for the
 * selected item and the "workspace unavailable" screen. They lived inside
 * SecondBrainPage.jsx until it grew too long to follow; the page now holds
 * only the state and passes it down.
 */
import React, { useState } from 'react';
import { Link } from 'react-router';
import { Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import PageHeader from '@/components/admin/shared/PageHeader';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import { reauthenticateForApi } from '@/lib/entraAuth';
import BrainMap from './BrainMap';
import ErrorNote from './ErrorNote';
import NoteEditor, { Markdown } from './NoteEditor';
import { nodeHeading } from './mapPreferences';

/** The "How this works" lines behind the question mark beside the Page's title. */
const HELP = [
  'A private workspace for your notes, ideas, topics and projects. Only an account given access to it can open it.',
  'Inbox holds new ideas, Library searches everything indexed, Map shows how notes connect, and Ask answers from your notes with their sources.',
  'Bee shows the conversations your Bee recorded, for you to keep or dismiss. Its voice notes come into the Inbox by themselves.',
  'Captures shows what your agents sent here, what became of each one, and why.',
];

export function ItemList({
  items,
  onSelect,
  empty = 'Nothing here yet. Capture an idea to get started.',
}) {
  return (
    <ul className="space-y-2">
      {items.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            onClick={() => onSelect(item.id)}
            className="w-full rounded-xl border bg-card p-4 md:p-6 text-left transition-colors hover:bg-muted/50 focus-visible:outline focus-visible:outline-2"
          >
            <span className="block text-sm first-letter:uppercase text-muted-foreground">
              {item.type} {item.status ? `· ${item.status}` : ''}
            </span>
            <span className="mt-1 block break-words font-medium">{nodeHeading(item)}</span>
            {nodeHeading(item) !== item.title && (
              <span className="mt-1 line-clamp-1 block text-sm text-muted-foreground">
                {item.title}
              </span>
            )}
            {item.excerpt && (
              <span className="mt-2 line-clamp-2 block text-sm text-muted-foreground">
                {item.excerpt}
              </span>
            )}
            <span className="mt-2 block break-words text-sm text-muted-foreground">
              {(item.tags || []).join(' · ')}
            </span>
          </button>
        </li>
      ))}
      {!items.length && (
        <li className="rounded-xl bg-low p-4 text-muted-foreground md:p-6">{empty}</li>
      )}
    </ul>
  );
}

function ReferencePreview({ item, backlinks, onSelect, onClose, onCapture }) {
  return (
    <section className="space-y-4 rounded-xl border p-4 md:p-6">
      <div className="flex justify-between gap-3">
        <h2 className="type-section-title min-w-0 break-words">{item.title}</h2>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Reference copy · Edit through the existing HCW workflow
      </p>
      {item.truncated && (
        <p className="text-sm text-muted-foreground">
          This reference is shortened. Open the source tool for the full item.
        </p>
      )}
      <Link className="inline-block underline" to={item.href}>
        Open source tool
      </Link>
      <Button variant="outline" onClick={onCapture}>
        Capture linked research
      </Button>
      <Markdown>{item.body}</Markdown>
      <h3 className="type-card-title">Linked research</h3>
      <ItemList items={backlinks} onSelect={onSelect} empty="No linked notes yet." />
    </section>
  );
}

export function WorkspaceUnavailable({ access, title = 'Second Brain' }) {
  const [error, setError] = useState('');
  const needsRenewal =
    access.errorStatus === 401 && access.wwwAuthenticate?.error === 'invalid_token';
  async function renew() {
    try {
      await reauthenticateForApi();
    } catch (err) {
      setError(err.message || 'Could not renew your session.');
    }
  }
  return (
    <div className="rounded-xl border p-4 md:p-6">
      <h1 className="type-page-title">{title}</h1>
      <p className="mt-3">
        This private workspace is unavailable for this account or has not been enabled.
      </p>
      {access.accountLabel && (
        <p className="mt-2 text-sm text-muted-foreground">Signed in as {access.accountLabel}</p>
      )}
      {needsRenewal && (
        <p className="mt-2 text-sm">Your HCW website session needs to be renewed.</p>
      )}
      {error && <p role="alert">{error}</p>}
      {needsRenewal && (
        <Button className="mt-4 mr-4" onClick={renew}>
          Renew website session
        </Button>
      )}
      <Button className="mt-4 mr-4" variant="outline" onClick={access.refresh}>
        Check access again
      </Button>
      <Link className="mt-4 inline-block underline" to="/admin">
        Return to admin
      </Link>
    </div>
  );
}

/**
 * The page's title, with the "Capture an idea" button. It is the shared
 * PageHeader since the spacing pass (#1951): it drew a title band of its own
 * (a tinted box with a slogan under the title) and, unlike the other
 * admin Pages, had no question mark saying what the Page is for.
 */
export function WorkspaceHeader({ onCapture }) {
  return (
    <PageHeader
      help={HELP}
      actions={
        <Button onClick={onCapture}>
          <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
          Capture an idea
        </Button>
      }
    />
  );
}

/** The error line and the "Loading workspace…" line under the view buttons. */
export function WorkspaceNotices({ error, busy }) {
  return (
    <>
      {error && <ErrorNote>{error}</ErrorNote>}
      {busy && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading workspace…
        </p>
      )}
    </>
  );
}

/** "Inbox" and "Topics & Projects": a list of notes, with the archived switch. */
export function CollectionsView({
  view,
  archived,
  onArchived,
  items,
  onSelect,
  onNew,
  after,
  busy,
  onLoadMore,
}) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="type-section-title">{view}</h2>
        <label className="text-base">
          <input
            type="checkbox"
            checked={archived}
            onChange={(e) => onArchived(e.target.checked)}
            className="mr-2"
          />
          Show archived
        </label>
        {view === 'Topics & Projects' && (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => onNew('topic')}>
              New topic
            </Button>
            <Button size="sm" variant="outline" onClick={() => onNew('project')}>
              New project
            </Button>
          </div>
        )}
      </div>
      <ItemList items={items} onSelect={onSelect} />
      {after && (
        <Button variant="outline" disabled={busy} onClick={onLoadMore}>
          Load more notes
        </Button>
      )}
    </>
  );
}

/** "Library": keyword search across the indexed notes and content. */
export function LibraryView({ query, onQuery, onSearch, busy, results, cursor, onSelect }) {
  return (
    <>
      {/* The view opened on its search box with a grey line under it; it
          opens on a heading, and the line is behind the question mark (#1951). */}
      <SectionHeading as="h2" title="Library" className="text-lg">
        Keyword search across indexed titles, text, and tags. Source records are checked before
        results are shown.
      </SectionHeading>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          onSearch();
        }}
      >
        <label className="sr-only" htmlFor="brain-search">
          Search your notes and creator content
        </label>
        <input
          id="brain-search"
          className="site-field min-w-0 flex-1"
          maxLength={300}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder="Search notes, drafts, sources, and topics…"
        />
        <Button type="submit" disabled={busy}>
          <Search className="mr-2 h-4 w-4" aria-hidden="true" />
          Search
        </Button>
      </form>
      <ItemList
        items={results}
        onSelect={onSelect}
        empty="No matching indexed material. Try another phrase or index your creator content from Home."
      />
      {cursor && (
        <Button variant="outline" disabled={busy} onClick={() => onSearch(cursor)}>
          Load more results
        </Button>
      )}
    </>
  );
}

const MAP_TYPES = ['note', 'topic', 'project', 'reference', 'conflict'];

/** "Map": the connected-knowledge graph, with a type filter. */
export function MapView({ filter, onFilter, nodes, edges, onSelect, cursor, busy, onExpand }) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="type-section-title">Your connected knowledge</h2>
        <label className="text-base">
          Show
          <select
            className="site-field ml-2"
            value={filter}
            onChange={(e) => onFilter(e.target.value)}
          >
            <option value="">All types</option>
            {MAP_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
      </div>
      <BrainMap nodes={nodes} edges={edges} type={filter} onSelect={onSelect} />
      {cursor && (
        <Button variant="outline" disabled={busy} onClick={() => onExpand(cursor)}>
          Expand map
        </Button>
      )}
    </>
  );
}

/**
 * The selected item beside the view: a read-only preview for a reference,
 * the editor for anything else. `editor` carries the editor's own props.
 */
export function SelectionPanel({
  panelRef,
  selection,
  backlinks,
  onSelect,
  onClose,
  onNew,
  editor,
}) {
  return (
    <aside
      ref={panelRef}
      tabIndex={-1}
      aria-label="Selected item"
      className="min-w-0 focus:outline-none"
    >
      {selection.type === 'reference' ? (
        <ReferencePreview
          item={selection}
          backlinks={backlinks}
          onSelect={onSelect}
          onClose={onClose}
          onCapture={() =>
            onNew('note', {
              title: `Research: ${selection.title}`.slice(0, 300),
              links: [selection.id],
            })
          }
        />
      ) : (
        <NoteEditor
          key={`${selection.id}:${editor.epoch}`}
          item={selection}
          collections={editor.collections}
          candidates={editor.candidates}
          backlinks={backlinks}
          onSaved={editor.onSaved}
          onErased={editor.onErased}
          onSelect={onSelect}
          onClose={onClose}
          onDirty={editor.onDirty}
          snapshot={editor.snapshot}
          onSnapshot={editor.onSnapshot}
        />
      )}
    </aside>
  );
}
