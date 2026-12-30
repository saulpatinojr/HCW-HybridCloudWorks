/**
 * The admin command palette (AP-F13, #937).
 *
 * Ctrl-K or Cmd-K anywhere in the admin, or Search in the menu, opens a dialog
 * that lists every page in the navigation registry (config/adminNav.js) and, under them for two to a hundred typed characters,
 * the content items whose title or summary match — read from the list route's
 * `search` parameter (#1178, lib/api.js listContentItems). Enter opens the
 * highlighted entry: a page goes to its route, a content item to its editor.
 * Twenty-eight pages and no search was the finding; this is one keystroke to
 * any of them.
 *
 * It is a Radix dialog (components/ui/dialog), so it is `role="dialog"`,
 * labelled, focus-trapped and closed by Escape like the phone drawer and the
 * confirm modal. The search box is a combobox over one flat listbox — every
 * child an option, each tagged with its group or "content", rather than
 * heading rows the list role has no place for — and the arrow keys move the
 * highlight while focus stays in the box.
 *
 * The body is mounted only while the dialog is open (Radix unmounts the
 * content when it closes), so every opening starts from an empty box and
 * every page, with nothing to reset. The content search runs once per pause
 * in typing, not per keystroke, and its answer is kept with the query it
 * answered: a slow reply to an earlier query is simply not the answer to the
 * current one. The pause is a prop so a test can shorten it.
 *
 * CUT TO THE ROLE, LIKE THE MENU (AP-F4, #928). The pages listed are the
 * ones `visibleNavFor` gives the signed-in role, the same set the side
 * bar and the drawer draw, so the palette is not a way round the menu to a page
 * whose every call the server refuses. The content search reads the list
 * route the Editor page reads and its results open the Editor, so it is
 * asked only for a role the Editor is shown to; below that the box offers
 * the pages alone. A missing role (no AdminRoleProvider, which the guard
 * always supplies in the app) reads as the viewer's, as the menu reads it.
 *
 * TABS AND SETTINGS TOO (2026-12-30). Once two characters are typed, the list
 * also holds the Tabs and the settings whose name matches, under the Pages.
 * They come from config/adminSearchIndex.js, which reads every Page's own
 * `tabs.js` and the settings index, so nothing is listed here by hand. That
 * file is loaded the first time the palette opens, not with the shell, and
 * until it has arrived (or if it cannot be loaded) the palette lists Pages
 * and content as it always did. Each entry says the Page and Tab it is on,
 * opens that Tab, and is offered only when the role is shown its Page and
 * the Tab. A Page that moved to another Blade is still found by the name of
 * the Blade it left.
 */
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { FileText, Search } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import {
  NAV_ITEMS,
  formerGroupFor,
  navGroupFor,
  navItemById,
  satisfiesRole,
  visibleNavFor,
} from '@/config/adminNav';
import { useAdminRole } from '@/hooks/useAdminRole';
import { listContentItems } from '@/lib/api';
import { brainApi } from '@/lib/brainApi';
import { useBrainAccess } from '@/hooks/useBrainAccess';
import { wordsOf } from '@/lib/searchWords';
import { cn } from '@/lib/utils';

/** How many content items one search lists; every page the role is shown is always listed. */
export const CONTENT_SEARCH_LIMIT = 8;

/** Whether `role` may search content here: the Editor page, where a result opens, is shown to it. */
export function canSearchContent(role) {
  return satisfiesRole(role, navItemById('editor')?.minRole);
}

/** The registry pages `role` is shown, flat and in menu order. */
export function pagesFor(role, capabilities = {}) {
  return visibleNavFor(role, capabilities).flatMap((group) => group.items);
}
/**
 * The content search is asked only for a trimmed term of
 * CONTENT_SEARCH_MIN_LENGTH to CONTENT_SEARCH_MAX_LENGTH characters. These
 * mirror the list route's own bounds (LIST_SEARCH_MIN_CHARS and
 * LIST_SEARCH_MAX_CHARS in functions/src/lib/cms-content.js, #1184), which
 * answers 400 outside them: a term the API would refuse never becomes a
 * request, and a longer one says so instead of showing the refusal.
 */
export const CONTENT_SEARCH_MIN_LENGTH = 2;
export const CONTENT_SEARCH_MAX_LENGTH = 100;

/** The Blade a Page is under, and the one it left if it moved: "Creative, was Pipeline". */
function bladeWords(item) {
  const now = navGroupFor(item)?.label || '';
  const before = formerGroupFor(item)?.label;
  return before ? `${now}, was ${before}` : now;
}

/**
 * What a Page is searched by: its name, its sentence, the Blade it is under
 * and, for a Page that moved, the name of the Blade it left. Only the names:
 * the word "was" that the tag shows is not part of it.
 */
function pageSearchText(item) {
  return [item.label, item.description, navGroupFor(item)?.label, formerGroupFor(item)?.label]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

/**
 * The registry pages whose label, description or group carry every word
 * typed. The group is the Blade the Page is under today and, for a Page that
 * moved, the Blade it was under before.
 */
export function filterPages(query, items = NAV_ITEMS) {
  const words = wordsOf(query);
  if (words.length === 0) return items;
  return items.filter((item) => {
    const haystack = pageSearchText(item);
    return words.every((word) => haystack.includes(word));
  });
}

/** A content result's title, under either casing the list route returns, or "Untitled". */
const contentTitle = (item) => item.Title || item.title || 'Untitled';
const resultPath = (item) => {
  if (!item._brain) return `/admin/editor/${encodeURIComponent(item.id)}`;
  if (item.type === 'reference') return item.href;
  return `/admin/second-brain?item=${encodeURIComponent(item.id)}`;
};
/**
 * The line under a content result: its provider and status, so two items with
 * one title can be told apart.
 */
const contentHint = (item) =>
  [item['Cloud Provider'] || item.cloudProvider || item.provider, item.contentStatus]
    .filter(Boolean)
    .join(' · ');

/**
 * The content items for `query`, asked for once `debounceMs` after the last
 * change. Returns `{ items, error, pending, tooLong }` for the current query
 * only: the answer is stored with the query it answered, so a stale reply is
 * not mistaken for the current one and nothing needs clearing. `query` is
 * already trimmed, as the list route measures it. With `enabled` false
 * (a role the Editor is not shown to) nothing is ever asked.
 */
function useContentSearch(query, debounceMs, enabled, brainEnabled) {
  const [answer, setAnswer] = useState(null);
  const sequence = useRef(0);
  const tooLong = enabled && query.length > CONTENT_SEARCH_MAX_LENGTH;
  const searchable = enabled && query.length >= CONTENT_SEARCH_MIN_LENGTH && !tooLong;

  useEffect(() => {
    if (!searchable) return undefined;
    sequence.current += 1;
    const seq = sequence.current;
    const timer = setTimeout(async () => {
      try {
        const [content, brain] = await Promise.all([
          brainEnabled ? [] : listContentItems({ search: query, limit: CONTENT_SEARCH_LIMIT }),
          brainEnabled ? brainApi.search({ q: query }) : { items: [] },
        ]);
        const items = [
          ...content,
          ...brain.items.slice(0, 8).map((item) => ({ ...item, _brain: true })),
        ];
        if (seq === sequence.current) setAnswer({ query, items, error: '' });
      } catch (err) {
        if (seq === sequence.current) {
          setAnswer({ query, items: [], error: err?.message || 'The content search failed.' });
        }
      }
    }, debounceMs);
    return () => clearTimeout(timer);
  }, [searchable, query, debounceMs, brainEnabled]);

  const current = searchable && answer?.query === query ? answer : null;
  return {
    searchable,
    tooLong,
    items: current?.items ?? [],
    error: current?.error ?? '',
    pending: searchable && !current,
  };
}

/** A page of the admin as an entry in the palette. */
function pageOption(page) {
  return {
    id: `page-${page.id}`,
    icon: page.icon,
    label: page.label,
    hint: page.description,
    tag: bladeWords(page) || 'Page',
    to: page.to,
  };
}

/** What the palette calls each kind of entry from the search index. */
const ENTRY_TAGS = { tab: 'Tab', setting: 'Setting' };

/** A Tab or a setting as an entry in the palette: its name, then the Page and Tab it is on. */
function entryOption(entry) {
  return {
    id: entry.id,
    icon: entry.page.icon,
    label: entry.label,
    hint: entry.place,
    tag: ENTRY_TAGS[entry.kind],
    to: entry.to,
  };
}

/** A content search result (or a Second Brain note) as an entry in the palette. */
function contentOption(item) {
  const isBrain = Boolean(item._brain);
  return {
    id: `content-${item.id}`,
    icon: FileText,
    label: contentTitle(item),
    hint: isBrain ? [item.type, item.status].filter(Boolean).join(' · ') : contentHint(item),
    tag: isBrain && item.type !== 'reference' ? 'Second Brain' : 'Content',
    to: resultPath(item),
  };
}

/**
 * The search index (the Tabs and settings), loaded the first time the palette
 * opens. Null until it arrives, and null for good if it cannot be loaded: the
 * palette then lists Pages and content only, which is what it did before.
 */
function useSearchIndex() {
  const [index, setIndex] = useState(null);
  useEffect(() => {
    let wanted = true;
    import('@/config/adminSearchIndex')
      .then((module) => {
        if (wanted) setIndex(module);
      })
      .catch(() => {});
    return () => {
      wanted = false;
    };
  }, []);
  return index;
}

/**
 * Keep the highlighted row in view as the arrow keys move it past the edge of
 * the list. `nearest` moves the list only as far as it must, and not at all
 * for a row already in view.
 */
function useRowInView(rowId) {
  useEffect(() => {
    if (!rowId) return;
    document.getElementById(rowId)?.scrollIntoView?.({ block: 'nearest' });
  }, [rowId]);
}

// Where each navigation key moves the highlight in a list of `count`; the
// arrows wrap around at either end.
const HIGHLIGHT_MOVES = {
  ArrowDown: (index, count) => (index + 1) % count,
  ArrowUp: (index, count) => (index - 1 + count) % count,
  Home: () => 0,
  End: (index, count) => count - 1,
};

/** The new highlighted index for `key`, or null for a key that does not move it. */
function movedHighlight(key, index, count) {
  return Object.hasOwn(HIGHLIGHT_MOVES, key) ? HIGHLIGHT_MOVES[key](index, count) : null;
}

/** The status line under the list: why there is nothing, or that a search is running. */
function paletteNote(search, optionCount) {
  let note = '';
  if (search.tooLong) {
    note = `Content search takes up to ${CONTENT_SEARCH_MAX_LENGTH} characters; shorten it to search content.`;
  } else if (search.error) note = search.error;
  else if (search.pending) note = 'Searching content…';
  else if (search.searchable && search.items.length === 0) note = 'No content is titled like that.';
  if (optionCount === 0 && !note) note = 'No page, tab or setting matches.';
  return note;
}

function PaletteOptionRow({ option, id, selected, onHover, onChoose }) {
  const Icon = option.icon;
  return (
    // The keyboard drives the list from the combobox above
    // (aria-activedescendant); the row's own handlers are for the
    // pointer, with Enter kept for a row that somehow holds focus.
    <li
      id={id}
      role="option"
      aria-selected={selected}
      onMouseEnter={onHover}
      onClick={() => onChoose(option)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') onChoose(option);
      }}
      className={cn(
        'flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm',
        selected ? 'bg-muted text-foreground' : 'text-muted-foreground'
      )}
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-foreground">{option.label}</span>
        {option.hint && <span className="block truncate text-sm">{option.hint}</span>}
      </span>
      <span className="shrink-0 text-sm">{option.tag}</span>
    </li>
  );
}

/** Everything inside the dialog, for the signed-in `role`; mounted fresh each time it opens. */
function PaletteBody({ debounceMs, role, onChoose }) {
  const { enabled: brainEnabled } = useBrainAccess();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();
  const trimmed = query.trim();
  const shown = useMemo(() => pagesFor(role, { brain: brainEnabled }), [role, brainEnabled]);
  const pages = useMemo(() => filterPages(trimmed, shown), [trimmed, shown]);
  // The Tabs and settings this role may open, once two characters are typed
  // and the index has loaded.
  const index = useSearchIndex();
  const entries = useMemo(
    () => (index ? index.findEntries(trimmed, shown, role) : []),
    [index, trimmed, shown, role]
  );
  const contentAllowed = canSearchContent(role);
  const search = useContentSearch(trimmed, debounceMs, contentAllowed, brainEnabled);

  const options = useMemo(
    () => [
      ...pages.map(pageOption),
      ...entries.map(entryOption),
      ...search.items.map(contentOption),
    ],
    [pages, entries, search.items]
  );
  const activeIndex = Math.min(active, Math.max(options.length - 1, 0));
  /**
   * The id an option carries in the DOM, unique to this listbox, which the
   * combobox names as its active descendant.
   */
  const optionId = (option) => `${listId}-${option.id}`;
  const activeId = options[activeIndex] ? optionId(options[activeIndex]) : undefined;
  useRowInView(activeId);

  /**
   * The combobox's keys: the arrows, Home and End move the highlight while
   * focus stays in the box, and Enter opens the highlighted entry.
   */
  const onInputKeyDown = (event) => {
    if (options.length === 0) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      onChoose(options[activeIndex]);
      return;
    }
    const next = movedHighlight(event.key, activeIndex, options.length);
    if (next !== null) {
      event.preventDefault();
      setActive(next);
    }
  };

  const note = paletteNote(search, options.length);

  return (
    <>
      <DialogTitle className="sr-only">Go to a page, tab or setting, or open content</DialogTitle>
      <DialogDescription className="sr-only">
        {contentAllowed
          ? 'Type to find a page, a tab or a setting by name, and to search content by title.'
          : 'Type to find a page, a tab or a setting by name.'}{' '}
        Use the arrow keys to move, Enter to open, Escape to close.
      </DialogDescription>
      <div className="flex items-center gap-2 border-b border-border px-3">
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-autocomplete="list"
          aria-controls={listId}
          aria-activedescendant={activeId}
          aria-label="Search pages, tabs, settings and content"
          placeholder={
            contentAllowed ? 'Page, tab, setting or content title…' : 'Page, tab or setting…'
          }
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onInputKeyDown}
          className="flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
        />
      </div>
      <ul
        id={listId}
        role="listbox"
        aria-label="Pages, tabs, settings and content"
        className="max-h-[60vh] overflow-y-auto p-2"
      >
        {options.map((option, index) => (
          <PaletteOptionRow
            key={option.id}
            option={option}
            id={optionId(option)}
            selected={index === activeIndex}
            onHover={() => setActive(index)}
            onChoose={onChoose}
          />
        ))}
      </ul>
      {note && (
        <p
          role="status"
          className={cn(
            'border-t border-border px-4 py-2 text-sm',
            search.error ? 'text-destructive' : 'text-muted-foreground'
          )}
        >
          {note}
        </p>
      )}
      <p className="border-t border-border px-4 py-2 text-sm text-muted-foreground">
        ↑ ↓ to move · Enter to open · Esc to close
      </p>
    </>
  );
}

/**
 * The palette's dialog, over the pages the signed-in role is shown (see the
 * header). The shell opens it from Search in the menu; Ctrl-K or Cmd-K opens
 * it from anywhere in the admin.
 */
export default function CommandPalette({ open, onOpenChange, debounceMs = 250 }) {
  const navigate = useNavigate();
  const role = useAdminRole();

  // The shortcut, anywhere in the admin. preventDefault, or the browser
  // answers Ctrl-K with its own address-bar search on top of this.
  useEffect(() => {
    /** Ctrl-K or Cmd-K toggles the palette from anywhere in the admin. */
    const onKeyDown = (event) => {
      if ((event.ctrlKey || event.metaKey) && String(event.key).toLowerCase() === 'k') {
        event.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onOpenChange]);

  /**
   * Close the palette and go where the chosen option points; with nothing
   * highlighted there is nowhere to go.
   */
  const choose = (option) => {
    if (!option) return;
    onOpenChange(false);
    navigate(option.to);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[12vh] translate-y-0 gap-0 p-0 sm:max-w-xl">
        <PaletteBody debounceMs={debounceMs} role={role} onChoose={choose} />
      </DialogContent>
    </Dialog>
  );
}
