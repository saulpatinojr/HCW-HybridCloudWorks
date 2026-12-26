/**
 * The Events page's add-and-edit form for one event (#2228). Amounts are
 * typed as plain numbers; the server checks every value again and answers a
 * sentence naming the field when one is refused. Each box is wrapped in its
 * own label, so every box has a spoken name.
 *
 * The "Speaking" section joins the event to talks on Speaking and, for each
 * talk, to the sessions from the Session Catalog given there. A new event
 * can ask for its talk to be made on Speaking as it is saved (`makeTalk`, a
 * choice of this form only, never sent as a field).
 */
import React, { useId } from 'react';
import { Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  APPROVAL_LABELS,
  APPROVAL_STATUSES,
  COLOR_LABELS,
  COLOR_SWATCH,
  COST_LINES,
  COST_LINE_LABELS,
  EVENT_COLORS,
  EVENT_STATUSES,
  MAX_REMINDERS,
  MAX_SESSIONS_PER_TALK,
  MAX_TALKS,
  PAYERS,
  PAYER_LABELS,
  REMINDER_SUGGESTIONS,
  STATUS_LABELS,
  mapLink,
} from './eventsModel';
import { sessionName, talkName } from './useLinkChoices';

export const selectClass =
  'flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring';

/**
 * A label wrapped around its box: the words above, an optional hint below.
 * A field with a hint is given `hintId` (from `useId`), and its box names the
 * same id as its description (`aria-describedby`), so a screen reader reads
 * the hint with the box. The box is named by its own `aria-label`, so the
 * hint is read once, as the description, and not as part of the name.
 */
export function Field({ label, hint, hintId, children, className = '' }) {
  return (
    <label className={`block space-y-1 text-sm ${className}`}>
      <span className="font-medium text-foreground">{label}</span>
      {children}
      {hint && (
        <span id={hintId} className="block text-xs text-muted-foreground">
          {hint}
        </span>
      )}
    </label>
  );
}

/**
 * A titled group of fields. `describedBy` is the id of a line that explains
 * the whole group; the group names it, so a screen reader reads the line
 * when it comes to the group.
 */
function Section({ title, describedBy, children }) {
  return (
    <fieldset
      className="space-y-3 rounded-xl border border-border p-4"
      aria-describedby={describedBy}
    >
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      {children}
    </fieldset>
  );
}

function TextBox({ form, set, name, label, hint, type = 'text', multiline = false }) {
  const Box = multiline ? Textarea : Input;
  const hintId = useId();
  return (
    <Field label={label} hint={hint} hintId={hintId}>
      <Box
        aria-label={label}
        aria-describedby={hint ? hintId : undefined}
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
      <MapPosition form={form} set={set} />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextBox form={form} set={set} name="sponsor" label="Sponsor" />
        <ColorChoice form={form} set={set} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextBox
          form={form}
          set={set}
          name="websiteUrl"
          label="Event web page"
          type="url"
          hint="The event's own page. Starts with https://"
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

/** The map position: "lat, lng", as a talk on Speaking stores it, with a link to check it. */
function MapPosition({ form, set }) {
  const href = mapLink(form.locationCoords);
  return (
    <div className="space-y-1">
      <TextBox
        form={form}
        set={set}
        name="locationCoords"
        label="Map position"
        hint="Latitude and longitude with a comma between, such as 12.5, -45.25. Copy it from any map."
      />
      {href && (
        <a href={href} target="_blank" rel="noopener noreferrer" className="text-xs underline">
          Check it on a map (new tab)
        </a>
      )}
    </div>
  );
}

/** The event's colour: its entries on the Calendar take it, beside the event's name. */
function ColorChoice({ form, set }) {
  const hintId = useId();
  return (
    <Field
      label="Colour on the Calendar"
      hint="The event and its reminders show in this colour."
      hintId={hintId}
    >
      <span className="flex items-center gap-2">
        <select
          aria-label="Colour on the Calendar"
          aria-describedby={hintId}
          className={selectClass}
          value={form.color}
          onChange={(e) => set({ color: e.target.value })}
        >
          <option value="">No colour</option>
          {EVENT_COLORS.map((color) => (
            <option key={color} value={color}>
              {COLOR_LABELS[color]}
            </option>
          ))}
        </select>
        {form.color && (
          <span
            className={`h-4 w-4 shrink-0 rounded-full ${COLOR_SWATCH[form.color]}`}
            aria-hidden="true"
          />
        )}
      </span>
    </Field>
  );
}

function KeyDates({ form, set }) {
  const hintId = useId();
  return (
    <Section title="Reminders" describedBy={hintId}>
      <p id={hintId} className="text-xs text-muted-foreground">
        One line and a date each: when the early price ends, a price goes up, your card is charged,
        talk submissions close or a decision is due. Each shows on the Calendar on its date.
      </p>
      <datalist id="event-reminder-suggestions">
        {REMINDER_SUGGESTIONS.map((text) => (
          <option key={text} value={text} />
        ))}
      </datalist>
      <Rows
        rows={form.keyDates}
        onChange={(keyDates) => set({ keyDates })}
        blank={() => ({ label: '', date: '' })}
        addLabel="Add a reminder"
        max={MAX_REMINDERS}
        render={(row, change) => (
          <>
            <Field label="Reminder" className="min-w-48 flex-1">
              <Input
                aria-label="Reminder"
                list="event-reminder-suggestions"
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
  const actualHintId = useId();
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
      <Field label={`${COST_LINE_LABELS[line]}: actual`} hint="Once booked" hintId={actualHintId}>
        <Input
          aria-label={`${COST_LINE_LABELS[line]}: actual`}
          aria-describedby={actualHintId}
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
  const currencyHintId = useId();
  const windowsId = useId();
  return (
    <Section title="Costs">
      <Field
        label="Currency"
        hint="Three letters, such as USD or EUR."
        hintId={currencyHintId}
        className="max-w-40"
      >
        <Input
          aria-label="Currency"
          aria-describedby={currencyHintId}
          value={form.currency}
          maxLength={3}
          onChange={(e) => set({ currency: e.target.value.toUpperCase() })}
        />
      </Field>
      {COST_LINES.map((line) => (
        <CostLine key={line} form={form} set={set} line={line} />
      ))}
      {/* The rows are one group, named by its title and described by the
          line under it, so a screen reader reads both with the group. */}
      <div
        role="group"
        aria-labelledby={`${windowsId}-title`}
        aria-describedby={`${windowsId}-hint`}
        className="space-y-2"
      >
        <p id={`${windowsId}-title`} className="text-sm font-medium">
          Registration price windows
        </p>
        <p id={`${windowsId}-hint`} className="text-xs text-muted-foreground">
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

/** One talk at this event, with the sessions from the library given there. */
function TalkRow({ talk, index, choices, change, remove }) {
  const talks = choices?.talks;
  const sessions = choices?.sessions || [];
  const offered = sessions.filter((session) => !talk.sessionIds.includes(session.id));
  const label = `Talk ${index + 1}`;
  return (
    <li className="space-y-2 rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-end gap-2">
        <Field label={label} className="min-w-48 flex-1">
          {talks ? (
            <select
              aria-label={label}
              className={selectClass}
              value={talk.id}
              onChange={(e) => change({ id: e.target.value })}
            >
              {!talks.some((choice) => choice.id === talk.id) && (
                <option value={talk.id}>
                  {talk.id ? talkName(choices, talk.id) : 'Choose a talk'}
                </option>
              )}
              {talks.map((choice) => (
                <option key={choice.id} value={choice.id}>
                  {choice.date ? `${choice.name} (${choice.date})` : choice.name}
                </option>
              ))}
            </select>
          ) : (
            <span className="block text-sm">{talkName(choices, talk.id)}</span>
          )}
        </Field>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`Remove ${label}`}
          onClick={remove}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
      <div className="space-y-1">
        <p className="text-xs font-medium text-muted-foreground">
          Sessions from the Session Catalog
        </p>
        <ul className="flex flex-wrap gap-1">
          {talk.sessionIds.map((id) => (
            <li key={id}>
              <span className="inline-flex items-center gap-1 rounded border border-border bg-muted px-2 py-0.5 text-xs">
                {sessionName(choices, id)}
                <button
                  type="button"
                  aria-label={`Remove ${sessionName(choices, id)} from ${label}`}
                  onClick={() => change({ sessionIds: talk.sessionIds.filter((s) => s !== id) })}
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </span>
            </li>
          ))}
        </ul>
        {offered.length > 0 && talk.sessionIds.length < MAX_SESSIONS_PER_TALK && (
          <select
            aria-label={`Add a session to ${label}`}
            className={selectClass}
            value=""
            onChange={(e) =>
              e.target.value && change({ sessionIds: [...talk.sessionIds, e.target.value] })
            }
          >
            <option value="">Add a session from the Session Catalog…</option>
            {offered.map((session) => (
              <option key={session.id} value={session.id}>
                {session.name}
              </option>
            ))}
          </select>
        )}
      </div>
    </li>
  );
}

/**
 * The talks at this event. A new event can have its talk made on Speaking as
 * it is saved; any event can be joined to talks already on Speaking, each
 * with the sessions from the library given there.
 */
function Speaking({ mode, form, set, choices }) {
  const setTalk = (index, patch) =>
    set({ talks: form.talks.map((talk, i) => (i === index ? { ...talk, ...patch } : talk)) });
  const freeTalk = choices?.talks?.find((choice) => !form.talks.some((t) => t.id === choice.id));
  const makeTalkHintId = useId();
  return (
    <Section title="Speaking">
      {mode === 'new' && (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            aria-label="I am speaking at this event"
            aria-describedby={makeTalkHintId}
            checked={form.makeTalk === true}
            onChange={(e) => set({ makeTalk: e.target.checked })}
          />
          <span>
            <span className="font-medium">I am speaking at this event</span>
            <span id={makeTalkHintId} className="block text-xs text-muted-foreground">
              Also makes its talk on Speaking, hidden from the public site, with the event&apos;s
              name, date and place. You fill in the rest there.
            </span>
          </span>
        </label>
      )}
      {choices?.loaded && !choices.talks && (
        <p className="text-xs text-muted-foreground">
          The talks on Speaking could not be read, so new ones cannot be chosen just now.
        </p>
      )}
      {form.talks.length > 0 && (
        <ul className="space-y-2" aria-label="Talks at this event">
          {form.talks.map((talk, index) => (
            <TalkRow
              key={`${talk.id}-${index}`}
              talk={talk}
              index={index}
              choices={choices}
              change={(patch) => setTalk(index, patch)}
              remove={() => set({ talks: form.talks.filter((_, i) => i !== index) })}
            />
          ))}
        </ul>
      )}
      {freeTalk && form.talks.length < MAX_TALKS && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1"
          onClick={() =>
            set({
              talks: [...form.talks, { id: freeTalk.id, sessionIds: [], needsDetails: false }],
            })
          }
        >
          <Plus className="h-4 w-4" aria-hidden="true" /> Link a talk already on Speaking
        </Button>
      )}
    </Section>
  );
}

export default function EventForm({ mode, form, onChange, onSubmit, onCancel, busy, choices }) {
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
      <Speaking mode={mode} form={form} set={set} choices={choices} />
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
