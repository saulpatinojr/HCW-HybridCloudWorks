/**
 * The pre-submission checklist in the profile form (#2451): tick an item,
 * remove one, add one of your own, and put back a standard item that was
 * removed.
 */
import React, { useId, useState } from 'react';
import AdminField from '@/components/admin/shared/AdminField';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PROFILE_LIMITS } from './catalogModel';
import { missingStandardItems, withOwnItem } from './profileModel';

function Item({ entry, onTick, onRemove }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2">
      <label className="flex min-w-0 items-center gap-2 break-words text-sm">
        <input type="checkbox" checked={entry.done} onChange={onTick} />
        {entry.label}
      </label>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        onClick={onRemove}
        aria-label={`Remove from the checklist: ${entry.label}`}
      >
        Remove
      </Button>
    </li>
  );
}

function AddItem({ full, onAdd }) {
  const id = `${useId()}-own-item`;
  const [label, setLabel] = useState('');
  const add = () => {
    if (full || !label.trim()) return;
    onAdd(label);
    setLabel('');
  };
  // Enter here adds the item; without this it would save the whole form.
  const onKeyDown = (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    add();
  };
  return (
    <div className="flex flex-wrap items-end gap-2">
      <AdminField id={id} label="An item of your own" className="min-w-0 flex-1 space-y-1">
        <Input
          id={id}
          value={label}
          maxLength={PROFILE_LIMITS.checklistLabelChars}
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={onKeyDown}
        />
      </AdminField>
      <Button type="button" variant="outline" disabled={full || !label.trim()} onClick={add}>
        Add item
      </Button>
    </div>
  );
}

export default function ChecklistEditor({ items, onChange }) {
  const tick = (key) =>
    onChange(items.map((entry) => (entry.key === key ? { ...entry, done: !entry.done } : entry)));
  const missing = missingStandardItems(items);
  return (
    <fieldset className="space-y-3 rounded-lg border border-border p-3">
      <legend className="px-1 text-sm font-medium">Pre-submission checklist</legend>
      <ul className="space-y-1">
        {items.map((entry) => (
          <Item
            key={entry.key}
            entry={entry}
            onTick={() => tick(entry.key)}
            onRemove={() => onChange(items.filter(({ key }) => key !== entry.key))}
          />
        ))}
      </ul>
      <AddItem
        full={items.length >= PROFILE_LIMITS.checklistItems}
        onAdd={(label) => onChange(withOwnItem(items, label))}
      />
      {missing.length > 0 && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onChange([...items, ...missing])}
        >
          Put back the standard items
        </Button>
      )}
    </fieldset>
  );
}
