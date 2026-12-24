/**
 * The left rail of /admin/doc-vault: the vault's categories shown the way a
 * file manager shows folders. "All documents" first, then each category with
 * how many documents it holds, then Trash. One of them is always the place
 * the list on the right is showing.
 *
 * A category is a label a document already carries, not a folder that is
 * stored anywhere, so nothing is moved or created here (owner decision
 * 2026-12-23). On a phone the rail is one row that scrolls sideways.
 */
import React from 'react';
import { Files, Folder, FolderOpen, Trash2 } from 'lucide-react';
import { categoriesOf } from './docVaultModel';

/** What a screen reader hears: "Letter, 3 documents". The count beside it is for the eye. */
const spoken = (label, count) =>
  Number.isFinite(count) ? `${label}, ${count} ${count === 1 ? 'document' : 'documents'}` : label;

function RailButton({ icon: Icon, label, count, current, onClick }) {
  return (
    <li className="shrink-0">
      <button
        type="button"
        onClick={onClick}
        aria-label={spoken(label, count)}
        aria-current={current ? 'true' : undefined}
        className={`flex w-full items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
          current ? 'bg-primary/10 font-medium text-foreground' : 'hover:bg-muted/60'
        }`}
      >
        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {Number.isFinite(count) && (
          <span className="rounded-full border px-2 text-xs text-muted-foreground">{count}</span>
        )}
      </button>
    </li>
  );
}

/**
 * @param {{
 *   view: 'active'|'trash',
 *   category: string,
 *   counts: Record<string, number>|null,
 *   total: number|null,
 *   onAll: () => void,
 *   onCategory: (category: string) => void,
 *   onTrash: () => void,
 * }} props `counts` and `total` are the vault's, not Trash's; null before they are known.
 */
export default function CategoryRail({
  view,
  category,
  counts,
  total,
  onAll,
  onCategory,
  onTrash,
}) {
  const inTrash = view === 'trash';
  return (
    <nav aria-label="Categories" className="min-w-0 rounded-xl border bg-card p-2">
      <ul className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
        <RailButton
          icon={Files}
          label="All documents"
          count={total}
          current={!inTrash && !category}
          onClick={onAll}
        />
        {categoriesOf(counts).map((name) => {
          const current = !inTrash && category === name;
          return (
            <RailButton
              key={name}
              icon={current ? FolderOpen : Folder}
              label={name}
              count={counts ? (counts[name] ?? 0) : null}
              current={current}
              onClick={() => onCategory(name)}
            />
          );
        })}
        <li aria-hidden="true" className="hidden border-t lg:my-1 lg:block" />
        <RailButton icon={Trash2} label="Trash" current={inTrash} onClick={onTrash} />
      </ul>
    </nav>
  );
}
