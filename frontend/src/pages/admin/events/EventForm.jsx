/**
 * The Events page's add-and-edit form for one event (#2228). Amounts are
 * typed as plain numbers; the server checks every value again and answers a
 * sentence naming the field when one is refused. Each box is wrapped in its
 * own label, so every box has a spoken name.
 */
import React from 'react';
import { Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  APPROVAL_LABELS,
  APPROVAL_STATUSES,
  COST_LINES,
  COST_LINE_LABELS,
  EVENT_STATUSES,
  PAYERS,
  PAYER_LABELS,
  STATUS_LABELS,
} from './eventsModel';

export const selectClass =
  'flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring';

/** A label wrapped around its box: the words above, an optional hint below. */
export function Field({ label, hint, children, className = '' }) {
  return (
    <label className={`block space-y-1 text-sm ${className}`}>
      <span className="font-medium text-foreground">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

function Section({ title, children }) {
  return (
    <fieldset className="space-y-3 rounded-xl border border-border p-4">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      {children}
    </fieldset>
  );
}

function TextBox({ form, set, name, label, hint, type = 'text', multiline = false }) {
  const Box = multiline ? Textarea : Input;
  return (
    <Field label={label} hint={hint}>
      <Box
        aria-label={label}
        type={multiline ? undefined : type}
        rows={multiline ? 4 : undefined}
        value={form[name]}
        onChange={(e) => set({ [name]: e.target.value })}
      />
    </Field>
  );
}

function Choice({ value, onChange, label, choices, labels, blank }) {
  return (
    <Field label={label}>
      <select
        aria-label={label}
        className={selectClass}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {blank && <option value="">{blank}</option>}
        {choices.map((choice) => (
          <option key={choice} value={choice}>
            {labels[choice]}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** A list of small rows (key dates, price windows) with add and remove buttons. */
function Rows({ rows, onChange, blank, addLabel, render, max }) {
  const setRow = (index, patch) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  return (
    <div className="space-y-2">
      {rows.map((row, index) => (
        // The rows have no ids of their own until saved; their place is their identity while typed.

        <div key={index} className="flex flex-wrap items-end gap-2">
          {render(row, (patch) => setRow(index, patch))}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={`Remove row ${index + 1}`}
            onClick={() => onChange(rows.filter((_, i) => i !== index))}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      ))}
      {rows.length < max && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1"
          onClick={() => onChange([...rows, blank()])}
        >
          <Plus className="h-4 w-4" aria-hidden="true" /> {addLabel}
        </Button>
      )}
    </div>
  );
}

function EventBasics({ form, set }) {
  return (
    <Section title="The event">
      <TextBox form={form} set={set} name="name" label="Event name" />
      <div className="grid gap-3 sm:grid-cols-3">
        <TextBox form={form} set={set} name="startDate" label="First day" type="date" />
        <TextBox
          form={form}
          set={set}
          name="endDate"
          label="Last day"
          type="date"
          hint="Leave empty for a one-day event."
        />
        <Choice
          label="Where you stand"
          value={form.status}
          onChange={(status) => set({ status })}
          choices={EVENT_STATUSES}
          labels={STATUS_LABELS}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextBox form={form} set={set} name="city" label="City" />
        <TextBox form={form} set={set} name="venue" label="Venue" />
      </div>
      <TextBox form={form} set={set} name="venueAddress" label="Venue address" />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextBox
          form={form}
          set={set}
          name="websiteUrl"
          label="Event website"
          type="url"
          hint="Starts with https://"
        />
        <TextBox
          form={form}
          set={set}
          name="registrationUrl"
          label="Registration page"
          type="url"
          hint="Starts with https://"
        />
      </div>
      <TextBox form={form} set={set} name="notes" label="Notes" multiline />
    </Section>
  );
}

function KeyDates({ form, set }) {
  return (
    <Section title="Key dates">
      <p className="text-xs text-muted-foreground">
        Deadlines to remember, such as when registration closes. They show on the Calendar.
      </p>
      <Rows
        rows={form.keyDates}
        onChange={(keyDates) => set({ keyDates })}
        blank={() => ({ label: '', date: '' })}
        addLabel="Add a date"
        max={20}
        render={(row, change) => (
          <>
            <Field label="What" className="min-w-48 flex-1">
              <Input
                aria-label="What"
                value={row.label}
                onChange={(e) => change({ label: e.target.value })}
              />
            </Field>
            <Field label="Date">
              <Input
                aria-label="Date"
                type="date"
                value={row.date}
                onChange={(e) => change({ date: e.target.value })}
              />
            </Field>
          </>
        )}
      />
    </Section>
  );
}

function CostLine({ form, set, line }) {
  const cost = form.costs[line];
  const change = (patch) => set({ costs: { ...form.costs, [line]: { ...cost, ...patch } } });
  return (
    <div className="grid gap-2 sm:grid-cols-[8rem_1fr_1fr_1.5fr] sm:items-end">
      <span className="text-sm font-medium">{COST_LINE_LABELS[line]}</span>
      <Field label={`${COST_LINE_LABELS[line]}: estimate`}>
        <Input
          aria-label={`${COST_LINE_LABELS[line]}: estimate`}
          inputMode="decimal"
          value={cost.estimate}
          onChange={(e) => change({ estimate: e.target.value })}
        />
      </Field>
      <Field label={`${COST_LINE_LABELS[line]}: actual`} hint="Once booked">
        <Input
          aria-label={`${COST_LINE_LABELS[line]}: actual`}
          inputMode="decimal"
          value={cost.actual}
          onChange={(e) => change({ actual: e.target.value })}
        />
      </Field>
      <Choice
        label={`${COST_LINE_LABELS[line]}: who pays`}
        value={cost.payer}
        onChange={(payer) => change({ payer })}
        choices={PAYERS}
        labels={PAYER_LABELS}
        blank="Same as the event"
      />
    </div>
  );
}

function Costs({ form, set }) {
  return (
    <Section title="Costs">
      <Field label="Currency" hint="Three letters, such as USD or EUR." className="max-w-40">
        <Input
          aria-label="Currency"
          value={form.currency}
          maxLength={3}
          onChange={(e) => set({ currency: e.target.value.toUpperCase() })}
        />
      </Field>
      {COST_LINES.map((line) => (
        <CostLine key={line} form={form} set={set} line={line} />
      ))}
      <div className="space-y-2">
        <p className="text-sm font-medium">Registration price windows</p>
        <p className="text-xs text-muted-foreground">
          For example early, standard and late prices, each with the last day it is offered.
        </p>
        <Rows
          rows={form.priceWindows}
          onChange={(priceWindows) => set({ priceWindows })}
          blank={() => ({ label: '', amount: '', endsOn: '' })}
          addLabel="Add a price window"
          max={6}
          render={(row, change) => (
            <>
              <Field label="Name" className="min-w-32 flex-1">
                <Input
                  aria-label="Name"
                  value={row.label}
                  onChange={(e) => change({ label: e.target.value })}
                />
              </Field>
              <Field label="Price">
                <Input
                  aria-label="Price"
                  inputMode="decimal"
                  value={row.amount}
                  onChange={(e) => change({ amount: e.target.value })}
                />
              </Field>
              <Field label="Last day">
                <Input
                  aria-label="Last day"
                  type="date"
                  value={row.endsOn}
                  onChange={(e) => change({ endsOn: e.target.value })}
                />
              </Field>
            </>
          )}
        />
      </div>
    </Section>
  );
}

function WhoPays({ form, set }) {
  return (
    <Section title="Who pays">
      <div className="grid gap-3 sm:grid-cols-2">
        <Choice
          label="Who pays for this event"
          value={form.payer}
          onChange={(payer) => set({ payer })}
          choices={PAYERS}
          labels={PAYER_LABELS}
        />
        <Choice
          label="Approval to have it paid"
          value={form.approval}
          onChange={(approval) => set({ approval })}
          choices={APPROVAL_STATUSES}
          labels={APPROVAL_LABELS}
        />
      </div>
      <TextBox
        form={form}
        set={set}
        name="reimbursementNotes"
        label="Reimbursement notes"
        multiline
      />
    </Section>
  );
}

export default function EventForm({ mode, form, onChange, onSubmit, onCancel, busy }) {
  const set = (patch) => onChange({ ...form, ...patch });
  return (
    <form
      className="space-y-4"
      aria-label={mode === 'new' ? 'New event' : 'Edit event'}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <EventBasics form={form} set={set} />
      <KeyDates form={form} set={set} />
      <Costs form={form} set={set} />
      <WhoPays form={form} set={set} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || !form.name.trim() || !form.startDate}>
          {mode === 'new' ? 'Save event' : 'Save changes'}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
