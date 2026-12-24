/**
 * The list of /admin/doc-vault: a toolbar (search, the tag and type filters,
 * the order, and a switch between rows and tiles) over the documents. A row
 * shows the name, the category, what kind of thing it is, its size and when
 * it last changed, with its actions at the end: Download, and Move to Trash
 * (in Trash: Put back and Delete forever). The name is a button that opens
 * the document.
 *
 * It is a list, not a <table>: on a phone each row folds into a card, which a
 * table cannot do without losing its headings. The column headings above the
 * rows are for the eye only; each row's facts are read out in order.
 *
 * The filters and the order work on the list the page already has (a few
 * hundred rows of titles and tags, never the text), so typing answers at once.
 */
import React from 'react';
import {
  Download,
  File,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Loader2,
  Paperclip,
  Trash2,
  Undo2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatFileSize, kindLabel } from './attachmentsModel';
import {
  EMPTY_FILTERS,
  LIST_LIMIT,
  SORTS,
  TYPE_GROUPS,
  anyFilter,
  fileOf,
  formatBytes,
  formatWhen,
  sizeOf,
  typeGroupOf,
} from './docVaultModel';

const SELECT_CLASS =
  'h-10 w-full rounded-md border border-input bg-background px-3 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';

const SHOWN_TAGS = 4;
const GROUP_ICONS = { text: FileText, pdf: File, office: FileSpreadsheet, image: ImageIcon };

/** The columns of a row on a wide screen: name, category, type, size, changed, actions. */
const ROW_GRID =
  'md:grid-cols-[minmax(0,1fr)_7.5rem_7.5rem_5.5rem_7rem_5.5rem] md:items-center md:gap-3';

/** What a stored file's row says its type and size are; the file list may not name it. */
function fileFacts(file, size) {
  return {
    type: file ? kindLabel(file.kind) : 'Stored file',
    detail: '',
    size: size === null ? '' : formatFileSize(size),
  };
}

/** What a row says about a document, worked out once for the row and the tile. */
function factsOf(doc, byDocument) {
  const file = fileOf(doc, byDocument);
  const size = sizeOf(doc, byDocument);
  return {
    file,
    Icon: GROUP_ICONS[typeGroupOf(doc, byDocument)] ?? Paperclip,
    when: formatWhen(doc.updatedAt),
    ...(doc.fileRecord
      ? fileFacts(file, size)
      : { type: 'Text', detail: `Version ${doc.version}`, size: formatBytes(size) }),
  };
}

function Tags({ tags = [] }) {
  if (tags.length === 0) return null;
  const extra = Math.max(0, tags.length - SHOWN_TAGS);
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {tags.slice(0, SHOWN_TAGS).map((tag) => (
        <span key={tag} className="rounded bg-muted px-1.5 py-0.5 text-xs">
          {tag}
        </span>
      ))}
      {extra > 0 && <span className="text-xs text-muted-foreground">+{extra} more</span>}
    </span>
  );
}

function IconAction({ label, icon: Icon, busy = false, ...props }) {
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      aria-label={label}
      title={label}
      className="h-8 w-8 p-0"
      {...props}
    >
      {busy ? (
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      ) : (
        <Icon className="h-4 w-4" aria-hidden="true" />
      )}
    </Button>
  );
}

/** A row's buttons. Each names the document, so a screen reader hears which one it acts on. */
function RowActions({ doc, file, inTrash, actions, busyId, locked }) {
  const busy = locked || busyId === doc.id;
  if (inTrash) {
    return (
      <span className="flex justify-end gap-1">
        <IconAction
          label={`Put back ${doc.title}`}
          icon={Undo2}
          disabled={busy}
          onClick={() => actions.onPutBack(doc)}
        />
        <IconAction
          label={`Delete ${doc.title} forever`}
          icon={Trash2}
          disabled={busy}
          onClick={() => actions.onDeleteForever(doc)}
        />
      </span>
    );
  }
  return (
    <span className="flex justify-end gap-1">
      <IconAction
        label={`Download ${doc.title}`}
        icon={Download}
        busy={busyId === doc.id}
        disabled={busy}
        onClick={() => actions.onDownload(doc, file)}
      />
      <IconAction
        label={`Move ${doc.title} to Trash`}
        icon={Trash2}
        disabled={busy}
        onClick={() => actions.onTrash(doc)}
      />
    </span>
  );
}

/** The name, as the button that opens the document; what is under it is not part of the button's name. */
function OpenButton({ doc, Icon, onOpen, children }) {
  return (
    <span className="flex min-w-0 items-start gap-2">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="min-w-0">
        {/* `break-words`: a title that is one long word ran 300px past a
            phone's edge (#1951). */}
        <button
          type="button"
          onClick={() => onOpen(doc.id)}
          title={doc.title}
          className="line-clamp-2 break-words rounded-sm text-left font-medium leading-snug underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {doc.title}
        </button>
        {children}
      </span>
    </span>
  );
}

const Category = ({ name }) => (
  <span className="inline-block max-w-full truncate rounded-full border px-2 py-0.5 text-xs">
    {name}
  </span>
);

/** A fact's second part: under it in a column, after a dot on a phone's one line. */
function Second({ children }) {
  if (!children) return null;
  return (
    <span className="text-xs md:block">
      <span className="md:hidden"> · </span>
      {children}
    </span>
  );
}

function Row({ doc, byDocument, inTrash, actions, busyId, locked }) {
  const facts = factsOf(doc, byDocument);
  const gone = inTrash && doc.purgeAt ? `gone for good ${formatWhen(doc.purgeAt)}` : '';
  return (
    // On a phone: the name with its buttons beside it, then one line of facts.
    <li
      className={`grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 border-b px-3 py-2 text-sm last:border-b-0 hover:bg-muted/40 ${ROW_GRID}`}
    >
      <OpenButton doc={doc} Icon={facts.Icon} onOpen={actions.onOpen}>
        <Tags tags={doc.tags} />
      </OpenButton>
      <span className="order-3 col-span-2 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground md:order-none md:contents md:text-sm">
        <span>
          <Category name={doc.category} />
        </span>
        <span>
          {facts.type}
          <Second>{facts.detail}</Second>
        </span>
        <span>
          {facts.size && <span className="sr-only">Size </span>}
          {facts.size}
        </span>
        <span>
          <span className="sr-only">Changed </span>
          {facts.when}
          <Second>{gone}</Second>
        </span>
      </span>
      <span className="order-2 md:order-none">
        <RowActions
          doc={doc}
          file={facts.file}
          inTrash={inTrash}
          actions={actions}
          busyId={busyId}
          locked={locked}
        />
      </span>
    </li>
  );
}

function Tile({ doc, byDocument, inTrash, actions, busyId, locked }) {
  const facts = factsOf(doc, byDocument);
  const line = [facts.type, facts.detail, facts.size, facts.when].filter(Boolean).join(' · ');
  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-lg border p-3 text-sm hover:bg-muted/40">
      <OpenButton doc={doc} Icon={facts.Icon} onOpen={actions.onOpen}>
        <span className="mt-0.5 block text-xs text-muted-foreground">{line}</span>
        {inTrash && doc.purgeAt && (
          <span className="block text-xs text-muted-foreground">
            gone for good {formatWhen(doc.purgeAt)}
          </span>
        )}
        <Tags tags={doc.tags} />
      </OpenButton>
      <span className="mt-auto flex items-center justify-between gap-2">
        <Category name={doc.category} />
        <RowActions
          doc={doc}
          file={facts.file}
          inTrash={inTrash}
          actions={actions}
          busyId={busyId}
          locked={locked}
        />
      </span>
    </li>
  );
}

function Toolbar({ filters, onFilters, tags, sort, onSort, layout, onLayout }) {
  const set = (field) => (event) => onFilters({ ...filters, [field]: event.target.value });
  const layoutButton = (name, label, Icon) => (
    <Button
      type="button"
      size="sm"
      variant={layout === name ? 'default' : 'outline'}
      aria-pressed={layout === name}
      aria-label={label}
      title={label}
      className="h-10 w-10 p-0"
      onClick={() => onLayout(name)}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </Button>
  );
  return (
    // A phone gets the search on its own line and the rest two to a line; a
    // wide screen gets all five in one row.
    <div className="grid grid-cols-2 items-end gap-2 xl:grid-cols-[minmax(10rem,1fr)_minmax(0,9rem)_minmax(0,11rem)_minmax(0,9rem)_auto]">
      <div className="col-span-2 space-y-1 xl:col-span-1">
        <Label htmlFor="doc-search">Search the vault</Label>
        <Input
          id="doc-search"
          type="search"
          value={filters.q}
          onChange={set('q')}
          placeholder="Title, tag or category"
          autoComplete="off"
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="doc-tag">Filter by tag</Label>
        <select id="doc-tag" className={SELECT_CLASS} value={filters.tag} onChange={set('tag')}>
          <option value="">All tags</option>
          {tags.map(({ tag, count }) => (
            <option key={tag} value={tag}>
              {tag} ({count})
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="doc-type">Filter by type</Label>
        <select id="doc-type" className={SELECT_CLASS} value={filters.type} onChange={set('type')}>
          <option value="">All types</option>
          {TYPE_GROUPS.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="doc-sort">Order</Label>
        <select
          id="doc-sort"
          className={SELECT_CLASS}
          value={sort}
          onChange={(event) => onSort(event.target.value)}
        >
          {SORTS.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div
        className="flex justify-end gap-1"
        role="group"
        aria-label="How the documents are laid out"
      >
        {layoutButton('rows', 'Show as rows', List)}
        {layoutButton('tiles', 'Show as tiles', LayoutGrid)}
      </div>
    </div>
  );
}

/** What an empty list says, for each reason it can be empty. */
function emptyMessage({ filtered, inTrash }) {
  if (filtered) return 'Nothing matches that search. Clear it to see everything.';
  if (inTrash) return 'Trash is empty. A deleted document waits here for 30 days.';
  return 'The vault is empty. Use Paste a document or Upload files to add the first one.';
}

const HEADINGS = ['Name', 'Category', 'Type', 'Size', 'Changed'];

/**
 * @param {{
 *   view: 'active'|'trash',
 *   heading: string,
 *   shown: object[],
 *   total: number,
 *   truncated: boolean,
 *   tags: Array<{ tag: string, count: number }>,
 *   filters: { q: string, category: string, tag: string, type: string },
 *   onFilters: (filters: object) => void,
 *   sort: string,
 *   onSort: (sort: string) => void,
 *   layout: 'rows'|'tiles',
 *   onLayout: (layout: string) => void,
 *   byDocument: Map<string, object[]>,
 *   actions: {
 *     onOpen: (id: string) => void,
 *     onDownload: (doc: object, file: object|null) => void,
 *     onTrash: (doc: object) => void,
 *     onPutBack: (doc: object) => void,
 *     onDeleteForever: (doc: object) => void,
 *   },
 *   busyId: string|null,
 *   locked?: boolean,
 *   headingRef?: import('react').Ref<HTMLHeadingElement>,
 *   loading: boolean,
 * }} props
 */
export default function DocTable({
  view,
  heading,
  shown,
  total,
  truncated,
  tags,
  filters,
  onFilters,
  sort,
  onSort,
  layout,
  onLayout,
  byDocument,
  actions,
  busyId,
  locked = false,
  headingRef,
  loading,
}) {
  const inTrash = view === 'trash';
  const filtered = anyFilter(filters);
  const Item = layout === 'tiles' ? Tile : Row;
  // Only the search, tag and type are cleared here: the category is the rail's.
  const clear = () => onFilters({ ...EMPTY_FILTERS, category: filters.category });
  const cleared = Boolean(filters.q.trim() || filters.tag || filters.type);

  return (
    <section
      aria-labelledby="doc-list-heading"
      className="min-w-0 space-y-3 rounded-xl border bg-card p-4"
    >
      <h2
        id="doc-list-heading"
        ref={headingRef}
        tabIndex={-1}
        className="mb-0 text-base font-semibold focus-visible:outline-none"
      >
        {heading}
        {!loading && (
          <span className="ml-2 text-sm font-normal text-muted-foreground">
            {filtered ? `${shown.length} of ${total}` : total}
          </span>
        )}
      </h2>
      <Toolbar
        filters={filters}
        onFilters={onFilters}
        tags={tags}
        sort={sort}
        onSort={onSort}
        layout={layout}
        onLayout={onLayout}
      />
      {cleared && (
        <Button type="button" variant="ghost" size="sm" onClick={clear}>
          Clear the search and filters
        </Button>
      )}
      {loading && (
        <p role="status" className="mb-0 flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
        </p>
      )}
      {!loading && shown.length === 0 && (
        <p className="mb-0 rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          {emptyMessage({ filtered, inTrash })}
        </p>
      )}
      {!loading && shown.length > 0 && (
        <div className={layout === 'tiles' ? '' : 'rounded-lg border'}>
          {layout !== 'tiles' && (
            <div
              aria-hidden="true"
              className={`hidden border-b bg-muted/40 md:grid px-3 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground ${ROW_GRID}`}
            >
              {HEADINGS.map((name) => (
                <span key={name}>{name}</span>
              ))}
              <span className="text-right">Actions</span>
            </div>
          )}
          <ul
            aria-label={inTrash ? 'Documents in Trash' : 'Documents'}
            className={layout === 'tiles' ? 'grid gap-3 sm:grid-cols-2 2xl:grid-cols-3' : ''}
          >
            {shown.map((doc) => (
              <Item
                key={doc.id}
                doc={doc}
                byDocument={byDocument}
                inTrash={inTrash}
                actions={actions}
                busyId={busyId}
                locked={locked}
              />
            ))}
          </ul>
        </div>
      )}
      {truncated && (
        <p className="mb-0 text-xs text-muted-foreground">
          The vault holds more than {LIST_LIMIT} documents; only the newest {LIST_LIMIT} are listed.
        </p>
      )}
    </section>
  );
}
