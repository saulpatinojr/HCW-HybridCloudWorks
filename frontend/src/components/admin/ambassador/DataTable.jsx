/**
 * The hub's tables (ADR 0033 §4): one wrapper and one head, so Applications
 * and Settings read the same and a column is one entry here. An empty
 * column label renders the bare cell above the row actions.
 *
 * A column written as `{ id, label }` can be sorted by: its name is a button
 * that looks like the other names, with an arrow once it is in use
 * (tableSort.js says what a press does).
 */
import React from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { cn } from '@/lib/utils';

const HEAD_CELL = 'px-4 py-2.5 text-left font-medium text-muted-foreground';
const ARIA_SORT = { asc: 'ascending', desc: 'descending' };

/** One column's name as a button, with a faint arrow on hover or focus and a plain one in use. */
function SortableHead({ column, sort, onSort }) {
  const dir = sort?.id === column.id ? sort.dir : null;
  const Arrow = dir === 'desc' ? ArrowDown : ArrowUp;
  return (
    <th className={HEAD_CELL} aria-sort={ARIA_SORT[dir] || 'none'}>
      <button
        type="button"
        className="group inline-flex items-center gap-1 rounded-sm text-left hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => onSort(column.id)}
      >
        {column.label}
        <Arrow
          aria-hidden="true"
          className={cn(
            'h-3 w-3 shrink-0',
            dir
              ? 'text-foreground'
              : 'opacity-0 group-hover:opacity-50 group-focus-visible:opacity-50'
          )}
        />
      </button>
    </th>
  );
}

function HeadCell({ column, sort, onSort }) {
  if (!column) return <th className="px-4 py-2.5" />;
  if (typeof column === 'string') return <th className={HEAD_CELL}>{column}</th>;
  return <SortableHead column={column} sort={sort} onSort={onSort} />;
}

export default function DataTable({ columns, sort = null, onSort, children }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full text-sm">
        <thead className="bg-muted/50">
          <tr>
            {columns.map((column, index) => (
              <HeadCell
                key={column?.id || column || `actions-${index}`}
                column={column}
                sort={sort}
                onSort={onSort}
              />
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">{children}</tbody>
      </table>
    </div>
  );
}
