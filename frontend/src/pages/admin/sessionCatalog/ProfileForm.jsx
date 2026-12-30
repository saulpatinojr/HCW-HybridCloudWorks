/**
 * The session profile's form (#2451): the year, the sheet's version, the
 * earlier session it is based on, the checklist and the submission tracker,
 * saved together with one Save. The sheet PDF is under the form with buttons
 * of its own, because it is sent on its own. The server checks every value
 * again and answers a sentence naming the one it refused.
 */
import React, { useId } from 'react';
import AdminField from '@/components/admin/shared/AdminField';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import ChecklistEditor from './ChecklistEditor';
import { selectClass } from './EntryForm';
import SheetEditor from './SheetBox';
import TrackerEditor from './TrackerEditor';
import YearBox from './YearBox';
import { PROFILES_NOT_AVAILABLE, basedOnChoices } from './profileModel';

function YearAndVersion({ form, set }) {
  const base = useId();
  // The box is drawn once the year is a whole one, not while it is being typed.
  const [year] = /^\d{4}$/.exec(form.yearCreated.trim()) ?? [];
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <AdminField
        id={`${base}-year`}
        label="Year created"
        beside={<YearBox year={year} />}
        hint="Four digits, such as 2026. It gives the coloured box."
        className="space-y-1"
      >
        <Input
          id={`${base}-year`}
          inputMode="numeric"
          maxLength={4}
          value={form.yearCreated}
          onChange={(e) => set({ yearCreated: e.target.value })}
        />
      </AdminField>
      <AdminField
        id={`${base}-version`}
        label="Sheet version"
        hint="The edition you name, such as 1.0 or 2.1. It is not the entry's save counter."
        className="space-y-1"
      >
        <Input
          id={`${base}-version`}
          maxLength={5}
          value={form.sheetVersion}
          onChange={(e) => set({ sheetVersion: e.target.value })}
        />
      </AdminField>
    </div>
  );
}

function BasedOnRow({ form, set, choices }) {
  const id = `${useId()}-based-on`;
  return (
    <AdminField
      id={id}
      label="Based on"
      hint="The earlier session this one is a new edition of. If it is not in the list, add it as a retired entry first."
      className="space-y-1"
    >
      <select
        id={id}
        className={selectClass}
        value={form.basedOnId}
        onChange={(e) => set({ basedOnId: e.target.value })}
      >
        <option value="">Not based on another session</option>
        {choices.map((choice) => (
          <option key={choice.id} value={choice.id}>
            {choice.label}
          </option>
        ))}
      </select>
    </AdminField>
  );
}

/**
 * @param {object} props
 * @param {object} props.item the open entry
 * @param {object[]} props.items the catalog's list, for Based on
 * @param {object} props.form profileModel.js profileFormFromItem
 * @param {(form: object) => void} props.onChange
 * @param {() => void} props.onSubmit
 * @param {() => void} props.onCancel
 * @param {boolean} props.busy a request is out: every button that sends one is off
 * @param {boolean} props.missing the server has no profile routes yet
 * @param {{ onDownload: Function, onUpload: Function, onRemove: Function }} props.sheetActions
 */
export default function ProfileForm({
  item,
  items,
  form,
  onChange,
  onSubmit,
  onCancel,
  busy,
  missing,
  sheetActions,
}) {
  const set = (patch) => onChange({ ...form, ...patch });
  const submit = (e) => {
    e.preventDefault();
    if (!busy) onSubmit();
  };
  return (
    <div className="space-y-4">
      {missing && (
        <p
          role="alert"
          className="rounded-xl border border-warn-border bg-warn-soft px-4 py-3 text-sm text-warn"
        >
          {PROFILES_NOT_AVAILABLE} Nothing was saved.
        </p>
      )}
      <form
        onSubmit={submit}
        className="space-y-4 rounded-xl border border-border bg-card p-4 md:p-6"
        aria-label="Session profile"
      >
        <h2 className="type-section-title text-foreground">Session profile: {item.title}</h2>
        <YearAndVersion form={form} set={set} />
        <BasedOnRow
          form={form}
          set={set}
          choices={basedOnChoices(items, item.catalogId, item.profile?.basedOn)}
        />
        <ChecklistEditor items={form.checklist} onChange={(checklist) => set({ checklist })} />
        <TrackerEditor rows={form.tracker} onChange={(tracker) => set({ tracker })} />
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>
            {busy ? 'Working…' : 'Save profile'}
          </Button>
          <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
        </div>
      </form>
      <SheetEditor sheet={item.profile?.sheet ?? null} busy={busy} {...sheetActions} />
    </div>
  );
}
