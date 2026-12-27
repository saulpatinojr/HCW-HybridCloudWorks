/**
 * Settings (ADR 0033 §4; last on purpose): the program catalogue — add, edit,
 * disable and re-enable, reorder — each program's requirements and evidence
 * types, the reminder lead times (stored here; the Calendar slice reads the
 * deadlines), and custom fields an application can carry. Writes need the
 * super_admin role; the API refuses others and the toast says so.
 */
import React, { useState, useRef } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ArrowDown, ArrowUp, Check, Loader2, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import ConfirmModal from '@/components/admin/ConfirmModal';
import SettingChip from '@/components/admin/shared/SettingChip';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import EmptyState from '@/components/admin/shared/EmptyState';
import TechnologiesField from '@/components/admin/shared/TechnologiesField';
import {
  AMBASSADOR_STATUS,
  APPLICATION_STATUSES,
  EVIDENCE_SOURCES,
  MEMBERSHIP_STATUS,
  PROGRAM_STATE,
  allowedCorrections,
  allowedTransitions,
  currentState,
  hasLifecycle,
  isProfile,
  latestApplicationFor,
  membershipOf,
  programById,
  programGate,
  sourceLabel,
} from './ambassadorModel';
import { EMPTY_REQUIREMENT, programForm, programPayload } from './programFormModel';
import { ChecklistEditor } from './ProgramChecklist';
import DataTable from './DataTable';
import QuietSelect from './QuietSelect';
import { OFFERED, catalogueRows } from './listViews';
import { nextSort } from './tableSort';
import RecordLink from '@/components/admin/shared/RecordLink';
import { applicationHref, programHref } from '@/lib/itemLinks';
import { DecisionDialog } from './StateControls';
import {
  Field,
  ReadsStatus,
  SelectField,
  SourcePicker,
  groupLabelId,
  TextAreaField,
  TextField,
  allLanded,
} from './Parts';
import OrganisationLogo from '@/components/admin/shared/OrganisationLogo';
import { organisationAccent } from '@/lib/organisationLogos';
import { cn } from '@/lib/utils';

function RequirementsEditor({ rows, onChange }) {
  const update = (index, patch) =>
    onChange(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  return (
    <fieldset className="space-y-3 rounded-md border border-border p-3">
      <legend className="px-1 text-xs font-medium">Requirements</legend>
      <p className="text-xs text-muted-foreground">
        Each is met when the count of relevant evidence of its types reaches the minimum; weight is
        its share of the readiness score.
      </p>
      {rows.length === 0 && <p className="text-xs text-muted-foreground">No requirements yet.</p>}
      {rows.map((req, index) => (
        <div key={index} className="space-y-2 rounded-md border border-border/60 p-3">
          <div className="grid gap-2 md:grid-cols-[2fr_1fr_1fr_auto] md:items-end">
            <TextField
              id={`req-${index}-label`}
              label="Label *"
              value={req.label}
              onChange={(v) => update(index, { label: v })}
            />
            <TextField
              id={`req-${index}-min`}
              label="Minimum count"
              type="number"
              min="0"
              value={req.minCount}
              onChange={(v) => update(index, { minCount: v })}
            />
            <TextField
              id={`req-${index}-weight`}
              label="Weight"
              type="number"
              min="0"
              value={req.weight}
              onChange={(v) => update(index, { weight: v })}
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-destructive"
              aria-label={`Remove requirement ${index + 1}`}
              onClick={() => onChange(rows.filter((_, i) => i !== index))}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
          <TextField
            id={`req-${index}-description`}
            label="Description"
            value={req.description}
            onChange={(v) => update(index, { description: v })}
          />
          <Field group id={`req-${index}-types`} label="Evidence types">
            <SourcePicker
              labelledBy={groupLabelId(`req-${index}-types`)}
              idPrefix={`req-${index}-type`}
              value={req.evidenceTypes}
              onChange={(v) => update(index, { evidenceTypes: v })}
              sources={EVIDENCE_SOURCES}
            />
          </Field>
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => onChange([...rows, { ...EMPTY_REQUIREMENT }])}
      >
        <Plus className="mr-1 h-3.5 w-3.5" /> Add requirement
      </Button>
    </fieldset>
  );
}

function CustomFieldsEditor({ rows, onChange }) {
  const update = (index, patch) =>
    onChange(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  return (
    <fieldset className="space-y-2 rounded-md border border-border p-3">
      <legend className="px-1 text-xs font-medium">Custom fields</legend>
      <p className="text-xs text-muted-foreground">
        Extra values an application for this program records (an id, a label and a type).
      </p>
      {rows.map((f, index) => (
        <div key={index} className="grid gap-2 md:grid-cols-[1fr_2fr_1fr_auto] md:items-end">
          <TextField
            id={`cf-${index}-id`}
            label="Id"
            value={f.id}
            onChange={(v) => update(index, { id: v.replace(/[^a-z0-9_-]/gi, '').toLowerCase() })}
          />
          <TextField
            id={`cf-${index}-label`}
            label="Label"
            value={f.label}
            onChange={(v) => update(index, { label: v })}
          />
          <SelectField
            id={`cf-${index}-type`}
            label="Type"
            value={f.type || 'text'}
            onChange={(v) => update(index, { type: v })}
            options={[
              { value: 'text', label: 'Text' },
              { value: 'date', label: 'Date' },
              { value: 'url', label: 'URL' },
              { value: 'number', label: 'Number' },
            ]}
          />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="text-destructive"
            aria-label={`Remove custom field ${index + 1}`}
            onClick={() => onChange(rows.filter((_, i) => i !== index))}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => onChange([...rows, { id: '', label: '', type: 'text' }])}
      >
        <Plus className="mr-1 h-3.5 w-3.5" /> Add field
      </Button>
    </fieldset>
  );
}

/**
 * The add/edit dialog for one program: every catalogue field, the membership,
 * the upkeep rule and the contribution tracker. Saves through `onSave` and
 * closes when it answers true.
 */
export function ProgramEditor({ program, programs = [], onClose, onSave, saving }) {
  const [form, setForm] = useState(() => programForm(program));
  // A parent is a top-level program other than this one: one level only,
  // as the API enforces.
  const parentOptions = [
    { value: '', label: '— none —' },
    ...programs
      .filter((p) => !p.parentProgramId && p.id !== program?.id)
      .map((p) => ({ value: p.id, label: p.name })),
  ];
  const [error, setError] = useState('');
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const setWindow = (key) => (value) =>
    setForm((f) => ({ ...f, applicationWindow: { ...f.applicationWindow, [key]: value } }));
  const setReminder = (key) => (value) =>
    setForm((f) => ({ ...f, reminders: { ...f.reminders, [key]: value } }));
  const setUpkeep = (key) => (value) =>
    setForm((f) => ({ ...f, upkeep: { ...f.upkeep, [key]: value } }));

  const submit = async (event) => {
    event.preventDefault();
    // The program as it was opened goes too: its technologies are sent only
    // when the boxes were changed (programFormModel.js says why).
    const checked = programPayload(form, program);
    if (checked.error) {
      setError(checked.error);
      return;
    }
    setError('');
    if (await onSave(checked.value)) onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent className="w-[calc(100%-2rem)] min-w-0 [&>*]:min-w-0 max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <form className="space-y-4" noValidate onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{program ? `Edit ${program.name}` : 'Add a program'}</DialogTitle>
            <DialogDescription>
              Match the requirements to the program&apos;s current published rules; the seeded ones
              are starting points.
            </DialogDescription>
          </DialogHeader>
          {error && (
            <p
              role="alert"
              className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {error}
            </p>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            <TextField id="program-name" label="Name *" value={form.name} onChange={set('name')} />
            <TextField
              id="program-provider"
              label="Provider"
              value={form.provider}
              onChange={set('provider')}
            />
            <TechnologiesField
              value={form.technologies}
              onChange={set('technologies')}
              hint="A list opened from one of this program's applications starts on the first of these it has."
              // `pt-2` puts the label as far under the boxes above as the
              // other labels of this form sit (theirs have a taller line).
              className="min-w-0 space-y-2 pt-2 md:col-span-2"
              labelClassName="text-xs font-medium leading-none"
            />
            <TextField
              id="program-category"
              label="Category"
              value={form.category}
              onChange={set('category')}
              hint="community-expert, training, partner…"
            />
            <TextField
              id="program-url"
              label="Application URL"
              type="url"
              placeholder="https://..."
              value={form.applicationUrl}
              onChange={set('applicationUrl')}
            />
            <TextAreaField
              id="program-description"
              label="Description"
              value={form.description}
              onChange={set('description')}
              className="md:col-span-2"
            />
            <TextAreaField
              id="program-eligibility"
              label="Eligibility (one per line)"
              value={form.eligibility}
              onChange={set('eligibility')}
            />
            <TextAreaField
              id="program-criteria"
              label="Criteria (one per line)"
              value={form.criteria}
              onChange={set('criteria')}
            />
            <TextAreaField
              id="program-activities"
              label="Recommended activities (one per line)"
              value={form.recommendedActivities}
              onChange={set('recommendedActivities')}
              className="md:col-span-2"
            />
            <TextField
              id="program-window-opens"
              label="Window opens"
              type="date"
              value={form.applicationWindow.opens}
              onChange={setWindow('opens')}
            />
            <TextField
              id="program-window-closes"
              label="Window closes"
              type="date"
              value={form.applicationWindow.closes}
              onChange={setWindow('closes')}
            />
            <TextField
              id="program-window-note"
              label="Window note"
              value={form.applicationWindow.note}
              onChange={setWindow('note')}
              className="md:col-span-2"
              hint="Leave the dates empty for a rolling program."
            />
            <SelectField
              id="program-parent"
              label="Additional to"
              hint="Its card, questions and application open only while that program's membership is Active; that program's evidence counts here too."
              value={form.parentProgramId}
              onChange={set('parentProgramId')}
              options={parentOptions}
            />
            <TextField
              id="program-renewal"
              label="Renewal cadence"
              value={form.renewalCadence}
              onChange={set('renewalCadence')}
              hint="annual, ongoing…"
            />
            <TextField
              id="program-expiry"
              label="Expiration rule"
              value={form.expirationRule}
              onChange={set('expirationRule')}
            />
            <TextField
              id="program-tracker"
              label="Contribution tracker URL"
              type="url"
              placeholder="https://..."
              value={form.contributionTrackerUrl}
              onChange={set('contributionTrackerUrl')}
              className="md:col-span-2"
              hint="Where the program wants each contribution logged. Kept with this program only; the seeded catalogue never carries one."
            />
            <SelectField
              id="program-upkeep-period"
              label="Activity requirement"
              hint="Evidence filed under this program in every calendar quarter or year, once the membership is held."
              value={form.upkeep.period}
              onChange={setUpkeep('period')}
              options={[
                { value: '', label: '— no rule —' },
                { value: 'quarter', label: 'Every quarter' },
                { value: 'year', label: 'Every year' },
              ]}
            />
            <TextField
              id="program-upkeep-min"
              label="Items each period"
              type="number"
              min="1"
              value={form.upkeep.minCount}
              onChange={setUpkeep('minCount')}
            />
            <TextAreaField
              id="program-upkeep-note"
              label="The program’s own words on it"
              value={form.upkeep.note}
              onChange={setUpkeep('note')}
              className="md:col-span-2"
            />
            <TextField
              id="program-reminder-deadline"
              label="Remind before a deadline (days)"
              type="number"
              min="0"
              value={form.reminders.daysBeforeDeadline}
              onChange={setReminder('daysBeforeDeadline')}
            />
            <TextField
              id="program-reminder-renewal"
              label="Remind before a renewal (days)"
              type="number"
              min="0"
              value={form.reminders.daysBeforeRenewal}
              onChange={setReminder('daysBeforeRenewal')}
              hint="Stored here; the Calendar reads the dates."
            />
            <Field
              group
              id="program-evidence-types"
              label="Evidence types this program values"
              className="md:col-span-2"
            >
              <SourcePicker
                labelledBy={groupLabelId('program-evidence-types')}
                idPrefix="program-type"
                value={form.evidenceTypes}
                onChange={set('evidenceTypes')}
                sources={EVIDENCE_SOURCES}
              />
            </Field>
            <div className="md:col-span-2">
              <RequirementsEditor rows={form.requirements} onChange={set('requirements')} />
            </div>
            <div className="md:col-span-2">
              <ChecklistEditor rows={form.checklist} onChange={set('checklist')} />
            </div>
            <div className="md:col-span-2">
              <CustomFieldsEditor rows={form.customFields} onChange={set('customFields')} />
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {program ? 'Save program' : 'Add program'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const COLUMNS = [
  'Order',
  { id: 'program', label: 'Program' },
  'Requirements',
  'Reminders',
  { id: 'offered', label: 'Offered' },
  { id: 'state', label: 'Program state' },
  { id: 'application', label: 'Application state' },
  '',
];

const ROW_SELECT = 'h-8 rounded-md border border-input bg-background px-2 text-xs';

/** The date a program's state is waiting on, in a few words; '' when there is none. */
function programStateNote(membership) {
  if (!membership) return '';
  if (membership.needsDates) return 'dates missing';
  if (membership.state === 'denied') return `opens ${membership.opens}`;
  if (!membership.due) return '';
  return membership.state === 'expired' ? `ended ${membership.due}` : `until ${membership.due}`;
}

/**
 * The row's program state: worked out by the platform from the application's
 * state and dates, never set here. Under it, the date it is waiting on.
 */
function ProgramStateCell({ program }) {
  const note = programStateNote(program.membership);
  return (
    <div data-testid="program-state">
      <StatusBadge size="xs" status={MEMBERSHIP_STATUS[membershipOf(program)]} />
      {note && <div className="mt-1 text-xs text-muted-foreground">{note}</div>}
    </div>
  );
}

/**
 * The row's Application state select. Interested, Preparing and Ready are
 * set by the platform from the completion percentage, so they can be read
 * here and not chosen; the states that can be chosen are the moves the API
 * lists for where the application stands (and, for a decision, the
 * corrections). A program with no application has nothing to set.
 */
function ApplicationStateSelect({ program, application, busy, onChange }) {
  if (!application) {
    return <span className="text-xs text-muted-foreground">No application</span>;
  }
  const value = currentState(application.status);
  const allowed = new Set([...allowedTransitions(application), ...allowedCorrections(application)]);
  return (
    <select
      className={ROW_SELECT}
      aria-label={`Application state for ${program.name}`}
      title={
        hasLifecycle(application)
          ? undefined
          : 'The state can be changed here once the server is updated'
      }
      value={value}
      disabled={busy || allowed.size === 0}
      onChange={(e) => onChange(e.target.value)}
    >
      {APPLICATION_STATUSES.map((s) => (
        <option key={s} value={s} disabled={s !== value && !allowed.has(s)}>
          {AMBASSADOR_STATUS[s].label}
        </option>
      ))}
    </select>
  );
}

/** Requirement evidence types, each once, by their labels; a dash when there are none. */
function evidenceSummary(program) {
  return (
    (program.requirements || [])
      .flatMap((r) => r.evidenceTypes)
      .filter((v, i, a) => a.indexOf(v) === i)
      .map(sourceLabel)
      .join(', ') || '—'
  );
}

/** " · additional to X", with "(opens when held)" until the parent membership is held. */
function gateNote(gate) {
  if (!gate.gated) return false;
  const opens = gate.unlocked ? '' : ' (opens when held)';
  return ` · additional to ${gate.parent.name || gate.parent.id}${opens}`;
}

/**
 * "Enabled" in a program's row: a plain grey chip with a tick. "Disabled"
 * beside it is the shared grey chip with a crossed circle, so the two are
 * told apart by the word and the icon, not by a colour.
 */
function EnabledChip() {
  return <SettingChip status={PROGRAM_STATE.enabled} icon={Check} />;
}

/** What the program's name opens, said on hover and to a screen reader. */
function programLinkTitle(application) {
  if (!application) return 'Open the program’s details';
  return isProfile(application) ? 'Open the profile' : 'Open the application';
}

/**
 * The width of a row's Disable or Re-enable button: room for the longer
 * word, "Re-enable", on one line, and the same for the shorter one.
 */
const TOGGLE_WIDTH = 'w-24';

/** One program's row in the Settings table. */
export function ProgramSettingsRow({
  program,
  index,
  count,
  arranged = false,
  busy,
  gate,
  application,
  onMove,
  onEdit,
  onDelete,
  onPatch,
  onApplicationState,
  onOpen,
}) {
  const disabled = program.enabled === false;
  // The arrows change the catalogue's own order, so they wait while the list
  // is searched, filtered or sorted and that order is not on the screen.
  const orderTitle = arranged ? 'Press Clear above the table to change the order' : undefined;
  // The row's left edge and a soft wash behind the name are in the
  // organisation's own colour; a program that is not offered keeps them,
  // because the colour says whose program it is, not whether it is on.
  const accent = organisationAccent(program.provider, 'org-row');
  return (
    <tr className={cn(accent.className, disabled && 'bg-muted/50')} style={accent.style}>
      <td className="px-4 py-3">
        <div title={orderTitle} className="flex items-center gap-1">
          <Button
            size="sm"
            variant="ghost"
            className="h-7 w-7 p-0"
            aria-label={`Move ${program.name} up`}
            disabled={busy || arranged || index === 0}
            onClick={() => onMove(index, -1)}
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 w-7 p-0"
            aria-label={`Move ${program.name} down`}
            disabled={busy || arranged || index === count - 1}
            onClick={() => onMove(index, 1)}
          >
            <ArrowDown className="h-3.5 w-3.5" />
          </Button>
        </div>
      </td>
      <td className="px-4 py-3">
        {/* The name opens the program's application (its profile, once it is
            Accepted or Denied); with no application yet, the program's details. */}
        <div className="flex items-start gap-3">
          <OrganisationLogo name={program.provider} className="mt-0.5" />
          <div className="min-w-0">
            <RecordLink
              className="font-medium"
              href={application ? applicationHref(application.id) : programHref(program.id)}
              title={programLinkTitle(application)}
              onOpen={onOpen}
            >
              {program.name}
            </RecordLink>
            <div className="text-xs text-muted-foreground">
              {program.provider}
              {gateNote(gate)}
            </div>
          </div>
        </div>
      </td>
      <td className="px-4 py-3 text-xs">
        {(program.requirements || []).length} · {evidenceSummary(program)}
      </td>
      <td className="px-4 py-3 text-xs text-muted-foreground">
        {program.reminders?.daysBeforeDeadline ?? 14}d before a deadline ·{' '}
        {program.reminders?.daysBeforeRenewal ?? 30}d before a renewal
      </td>
      <td className="px-4 py-3">
        {disabled ? <StatusBadge size="xs" status={PROGRAM_STATE.disabled} /> : <EnabledChip />}
      </td>
      <td className="px-4 py-3">
        <ProgramStateCell program={program} />
      </td>
      <td className="px-4 py-3">
        <ApplicationStateSelect
          program={program}
          application={application}
          busy={busy}
          onChange={onApplicationState}
        />
      </td>
      <td className="px-4 py-3 text-right">
        {/* The three buttons stay on one line and keep their size in a narrow
            table: the middle one is as wide for "Disable" as for "Re-enable",
            so the buttons line up from row to row. */}
        <div className="flex flex-nowrap justify-end gap-1">
          <Button
            size="sm"
            variant="outline"
            className="h-7 shrink-0 whitespace-nowrap px-2"
            onClick={() => onEdit(program)}
          >
            <Pencil className="mr-1 h-3 w-3" /> Edit
          </Button>
          <Button
            size="sm"
            variant="outline"
            className={`h-7 shrink-0 whitespace-nowrap px-2 ${TOGGLE_WIDTH}`}
            disabled={busy}
            onClick={() => onPatch({ enabled: disabled })}
          >
            {disabled ? 'Re-enable' : 'Disable'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-7 shrink-0 px-2 text-destructive"
            disabled={busy}
            onClick={() => onDelete(program)}
          >
            <Trash2 className="h-3 w-3" />
            <span className="sr-only">Delete {program.name}</span>
          </Button>
        </div>
      </td>
    </tr>
  );
}

/**
 * What a click on the program's name does: open its application when it has
 * one, its details otherwise. Undefined without the hub's navigation, and the
 * name is then an ordinary link.
 */
function programOpener(nav, applications, program) {
  if (!nav) return undefined;
  const application = latestApplicationFor(applications, program.id);
  return application
    ? () => nav.openApplication(application.id)
    : () => nav.openProgram(program.id);
}

/** The quiet line above the catalogue: a search, which programs to show, and the way back. */
function CatalogueTools({ view, arranged, shown, total, onView }) {
  const search = useRef(null);
  // Clear goes away once pressed, so the keyboard's place moves to the search.
  const clear = () => {
    onView(CATALOGUE_ORDER);
    search.current?.focus();
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-2 top-2 h-4 w-4 text-muted-foreground"
        />
        <input
          ref={search}
          type="search"
          aria-label="Search the catalogue"
          placeholder="Search"
          className="h-8 w-44 rounded-md border border-transparent bg-background pl-8 pr-2 text-xs text-foreground placeholder:text-muted-foreground hover:border-input focus-visible:border-input focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          value={view.text}
          onChange={(event) => onView({ text: event.target.value })}
        />
      </div>
      <QuietSelect
        label="Programs to show"
        value={view.offered}
        onChange={(offered) => onView({ offered })}
        options={OFFERED}
      />
      <span role="status">{arranged ? `${shown} of ${total} shown` : ''}</span>
      {arranged && (
        <Button size="sm" variant="link" className="h-auto p-0 text-xs" onClick={clear}>
          Clear
        </Button>
      )}
    </div>
  );
}

/** The catalogue as it is kept: nothing searched, filtered or sorted. */
const CATALOGUE_ORDER = Object.freeze({ text: '', offered: '', sort: null });

/** The catalogue's table, with its search, its filter and the columns it can be sorted by. */
function CatalogueList({ hub, nav, ordered, onMove, onEdit, onDelete, onApplicationState }) {
  const applications = hub.applications?.data;
  const byId = programById(ordered);
  const [view, setView] = useState(CATALOGUE_ORDER);
  const onView = (change) => setView((current) => ({ ...current, ...change }));
  const arranged = Boolean(view.text.trim() || view.offered || view.sort);
  const rows = catalogueRows(ordered, applications, view);
  return (
    <div className="space-y-2">
      <CatalogueTools
        view={view}
        arranged={arranged}
        shown={rows.length}
        total={ordered.length}
        onView={onView}
      />
      {rows.length === 0 && arranged ? (
        <EmptyState
          compact
          variant="filtered"
          title="No programs match."
          description="Press Clear to see the whole catalogue."
        />
      ) : (
        <DataTable
          columns={COLUMNS}
          sort={view.sort}
          onSort={(id) => onView({ sort: nextSort(view.sort, id) })}
        >
          {rows.map(({ program, application, index }) => (
            <ProgramSettingsRow
              key={program.id}
              program={program}
              index={index}
              count={ordered.length}
              arranged={arranged}
              busy={hub.busyIds.has(program.id) || hub.busyIds.has(application?.id)}
              gate={programGate(program, byId)}
              application={application}
              onMove={onMove}
              onEdit={onEdit}
              onDelete={onDelete}
              onPatch={(change) => hub.writes.patchProgram(program.id, change)}
              onApplicationState={(value) => onApplicationState(program, value)}
              onOpen={programOpener(nav, applications, program)}
            />
          ))}
        </DataTable>
      )}
    </div>
  );
}

export default function SettingsTab({ hub, nav }) {
  const { programs, applications } = hub;
  const [editing, setEditing] = useState(null); // null | {} (new) | program
  const [confirmDelete, setConfirmDelete] = useState(null);
  const ordered = [...programs.data].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));

  const [decision, setDecision] = useState(null); // { program, application, status, extra }
  const [asking, setAsking] = useState(null); // the same, for a move that carries no dates

  // The Application state select: one of the moves the API lists for the
  // application. A move that corrects a decision is sent as an override,
  // which needs super_admin and is marked in the history. Accepted and
  // Denied are recorded with their dates, so they open the dates dialog.
  const setApplicationState = async (program, status) => {
    const application = latestApplicationFor(applications?.data, program.id);
    if (!application || status === currentState(application.status)) return;
    const extra = allowedCorrections(application).includes(status) ? { statusOverride: true } : {};
    if (status === 'accepted' || status === 'denied') {
      setDecision({ program, application, status, extra });
      return;
    }
    // Asked first, as the application's own page asks: Submitted freezes it.
    setAsking({ program, application, status, extra });
  };

  const MOVE_WORDS = {
    submitted:
      'The application is frozen as it stands, with the time of this confirmation. After that only its state can change: back to Preparing, or on to Accepted or Denied. Anything typed in the application and not saved yet is not part of it.',
    preparing:
      'The application is unfrozen and can be changed again. Its state then follows the completion percentage.',
  };

  const save = async (payload) => {
    const saved = editing?.id
      ? await hub.writes.patchProgram(editing.id, payload)
      : await hub.writes.createProgram(payload);
    return Boolean(saved);
  };

  const move = async (index, direction) => {
    const other = index + direction;
    if (other < 0 || other >= ordered.length) return;
    const a = ordered[index];
    const b = ordered[other];
    await hub.writes.patchProgram(a.id, { order: other + 1 });
    await hub.writes.patchProgram(b.id, { order: index + 1 });
  };

  return (
    <div className="space-y-4">
      {/* The tab opens on its heading (#1951). What the catalogue holds and
          what Membership means are behind its question mark; what the
          Disable switch and the Application state list do stays on the page,
          beside the table that has them. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionHeading as="h2" className="text-base" title="Program catalogue">
          The catalogue, its requirements and evidence types, reminder lead times and custom fields.
          Program state is where you stand with the program; the platform works it out from the
          application.
        </SectionHeading>
        {allLanded([programs, applications]) && (
          <Button size="sm" onClick={() => setEditing({})}>
            <Plus className="mr-1 h-3.5 w-3.5" /> Add program
          </Button>
        )}
      </div>
      <p className="text-sm text-muted-foreground" data-testid="settings-consequences">
        Disabling a program takes it off the Programs tab and keeps its history; nothing here
        deletes an application. Program state is not set by hand: it becomes Active when the
        application is Accepted, Renewal due within 60 days of the end (or renewal) date, and
        Expired the day after it if no new application was submitted. Interested, Preparing and
        Ready follow the application&apos;s completion (25% and 90%); Submitted, Accepted and Denied
        are yours to confirm.
      </p>
      <ReadsStatus reads={[programs, applications]} label="programs and applications" />
      {allLanded([programs, applications]) && (
        <CatalogueList
          hub={hub}
          nav={nav}
          ordered={ordered}
          onMove={move}
          onEdit={setEditing}
          onDelete={setConfirmDelete}
          onApplicationState={setApplicationState}
        />
      )}
      {editing && (
        <ProgramEditor
          program={editing.id ? editing : null}
          programs={programs.data}
          onClose={() => setEditing(null)}
          onSave={save}
          saving={editing.id ? hub.busyIds.has(editing.id) : hub.busyIds.has('program:new')}
        />
      )}
      {decision && (
        <DecisionDialog
          decision={decision.status}
          application={decision.application}
          programName={decision.program.name}
          busy={hub.busyIds.has(decision.application.id)}
          extra={decision.extra}
          onCancel={() => setDecision(null)}
          onConfirm={async (body) => {
            const saved = await hub.writes.patchApplication(decision.application.id, body);
            if (saved) setDecision(null);
          }}
        />
      )}
      <ConfirmModal
        open={Boolean(asking)}
        title={
          asking?.status === 'submitted'
            ? `Confirm ${asking.program.name} was submitted?`
            : `Set ${asking?.program.name || 'it'} back to Preparing?`
        }
        description={MOVE_WORDS[asking?.status] || ''}
        confirmLabel={asking?.status === 'submitted' ? 'Confirm submitted' : 'Back to Preparing'}
        destructive={false}
        onCancel={() => setAsking(null)}
        onConfirm={async () => {
          const asked = asking;
          setAsking(null);
          await hub.writes.patchApplication(asked.application.id, {
            status: asked.status,
            statusNote: 'Set from Settings',
            ...asked.extra,
          });
        }}
      />
      <ConfirmModal
        open={Boolean(confirmDelete)}
        title="Delete this program?"
        description={`${confirmDelete?.name || ''} is kept with a deletion stamp and leaves the catalogue; applications that name it keep their records. Prefer Disable unless it was added by mistake. Deleting needs the publisher role.`}
        confirmLabel="Delete"
        onCancel={() => setConfirmDelete(null)}
        onConfirm={async () => {
          const program = confirmDelete;
          setConfirmDelete(null);
          if (program) await hub.writes.deleteProgram(program.id);
        }}
      />
    </div>
  );
}
