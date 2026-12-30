/** The Session catalog's list: one button an entry, with its year box and what came of its submissions. */
import React from 'react';
import YearBox from './YearBox';
import { countsInWords } from './profileModel';

function facts(item) {
  return [
    item.status,
    item.sessionFormat,
    item.level ? `L${item.level}` : null,
    `v${item.version}`,
    countsInWords(item.profile?.tracker),
  ]
    .filter(Boolean)
    .join(' · ');
}

export default function EntryList({ items, selectedId, onSelect, loading }) {
  if (loading && items.length === 0)
    return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (items.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No entries yet. Press New entry to add your first talk.
      </p>
    );
  }
  return (
    <ul className="space-y-1" aria-label="Catalog entries">
      {items.map((item) => (
        <li key={item.catalogId}>
          <button
            type="button"
            onClick={() => onSelect(item.catalogId)}
            aria-current={item.catalogId === selectedId ? 'true' : undefined}
            className={`w-full rounded-lg border px-3 py-2 text-left text-sm ${
              item.catalogId === selectedId
                ? 'border-primary bg-muted'
                : 'border-border hover:bg-muted'
            }`}
          >
            <span className="flex items-start justify-between gap-2">
              <span className="min-w-0 break-words font-medium text-foreground">
                {item.title || item.catalogId}
              </span>
              <YearBox year={item.profile?.yearCreated} />
            </span>
            <span className="block text-sm text-muted-foreground">{facts(item)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
