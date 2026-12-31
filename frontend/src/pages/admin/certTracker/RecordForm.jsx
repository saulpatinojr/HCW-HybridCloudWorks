/**
 * The Cert tracker's add-and-edit form (#2436, T3b). A copy button sits
 * beside the fields a vendor's form asks for (exam code, the portal link,
 * the mailbox, the folder, the hint). The server checks every value again
 * and answers a sentence naming the field when one is refused (a voucher
 * code pasted into a hint, for example), which the Page shows above the form.
 *
 * NO VOUCHER CODE. A voucher card says where its code is and never holds the
 * code; the hint beside its boxes says so.
 *
 * What the form does not edit: the exam attempts (Mark as passed and Record
 * a fail), the study sparks (their own box, one at a time), and when a
 * portal was last checked (**Checked today**).
 */
import React, { useId } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import AdminField from '@/components/admin/shared/AdminField';
import CopyButton from './CopyButton';
import ExamFields from './ExamFields';
import { emptyVoucher, statusChoices } from './trackerForm';
import {
  CONTENT_HOOKS,
  HOOK_LABELS,
  KINDS,
  KIND_LABELS,
  LIMITS,
  NO_CODE_HINT,
  OBTAINED_LABELS,
  OBTAINED_VIA,
  SOURCE_KINDS,
  SOURCE_LABELS,
  STATUS_LABELS,
  VOUCHER_STATUSES,
  VOUCHER_STATUS_LABELS,
} from './trackerModel';

const selectClass =
  'flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring';

function Row({ id, label, hint, copy, children }) {
  return (
    <AdminField
      id={id}
      label={label}
      hint={hint}
      className="space-y-1"
      beside={copy !== undefined ? <CopyButton label={label} text={copy} /> : null}
    >
      {children}
    </AdminField>
  );
}

function TextBox({
  label,
  value,
  onChange,
  hint,
  maxLength,
  copy = false,
  type = 'text',
  required,
}) {
  const id = useId();
  return (
    <Row id={id} label={label} hint={hint} copy={copy ? value : undefined}>
      <Input
        id={id}
        type={type}
        value={value}
        maxLength={maxLength}
        required={required}
        onChange={(e) => onChange(e.target.value)}
      />
    </Row>
  );
}

function DayBox({ label, value, onChange, hint }) {
  return <TextBox label={label} value={value} onChange={onChange} hint={hint} type="date" />;
}

function Choice({ label, value, onChange, options, labels }) {
  const id = useId();
  return (
    <Row id={id} label={label}>
      <select
        id={id}
        className={selectClass}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((o) => (
          <option key={o} value={o}>
            {labels?.[o] ?? o}
          </option>
        ))}
      </select>
    </Row>
  );
}

/** One voucher card: how it was obtained, where it is, its dates and status. */
function VoucherCard({ voucher, index, onChange, onRemove }) {
  const set = (patch) => onChange({ ...voucher, ...patch });
  const setSource = (patch) => set({ source: { ...voucher.source, ...patch } });
  const { source } = voucher;
  return (
    <fieldset className="space-y-3 rounded-lg border border-border p-3">
      <legend className="px-1 text-sm font-medium">
        Voucher {index + 1}
        {voucher.label ? `: ${voucher.label}` : ''}
      </legend>
      <div className="grid gap-3 md:grid-cols-2">
        <TextBox
          label="Label"
          value={voucher.label}
          onChange={(label) => set({ label })}
          maxLength={LIMITS.voucherLabel}
          hint={NO_CODE_HINT}
        />
        <Choice
          label="How it was obtained"
          value={voucher.obtainedVia}
          onChange={(obtainedVia) => set({ obtainedVia })}
          options={OBTAINED_VIA}
          labels={OBTAINED_LABELS}
        />
        <Choice
          label="Where it is"
          value={source.kind}
          onChange={(kind) => setSource({ kind })}
          options={SOURCE_KINDS}
          labels={SOURCE_LABELS}
        />
        <Choice
          label="Status"
          value={voucher.status}
          onChange={(status) => set({ status })}
          options={VOUCHER_STATUSES}
          labels={VOUCHER_STATUS_LABELS}
        />
        {source.kind === 'mailbox' && (
          <>
            <TextBox
              label="Mailbox"
              value={source.mailbox}
              onChange={(mailbox) => setSource({ mailbox })}
              maxLength={LIMITS.mailbox}
              copy
            />
            <TextBox
              label="Folder"
              value={source.folder}
              onChange={(folder) => setSource({ folder })}
              maxLength={LIMITS.folder}
              hint={NO_CODE_HINT}
              copy
            />
          </>
        )}
        {source.kind === 'vendor-portal' && (
          <>
            <TextBox
              label="Portal"
              value={source.portal}
              onChange={(portal) => setSource({ portal })}
              maxLength={LIMITS.portal}
              copy
            />
            <TextBox
              label="Portal link"
              value={source.portalUrl}
              onChange={(portalUrl) => setSource({ portalUrl })}
              maxLength={LIMITS.url}
              hint="The portal's sign-in page, starting https://, with nothing after ? or #."
              copy
            />
          </>
        )}
        <TextBox
          label="Hint"
          value={source.hint}
          onChange={(hint) => setSource({ hint })}
          maxLength={LIMITS.hint}
          hint={NO_CODE_HINT}
          copy
        />
        <DayBox
          label="Book by"
          value={voucher.bookingDeadline}
          onChange={(bookingDeadline) => set({ bookingDeadline })}
        />
        <DayBox label="Expires" value={voucher.expires} onChange={(expires) => set({ expires })} />
        <DayBox
          label="Check the portal on"
          value={voucher.portalCheckDate}
          onChange={(portalCheckDate) => set({ portalCheckDate })}
          hint="Needed when a live voucher has no book-by day and no expiry."
        />
      </div>
      {voucher.portalCheckedAt && (
        <p className="text-sm text-muted-foreground">
          Portal last checked {voucher.portalCheckedAt}.
        </p>
      )}
      <Button type="button" size="sm" variant="outline" onClick={onRemove} className="gap-1">
        <Trash2 className="h-4 w-4" aria-hidden="true" /> Remove voucher {index + 1}
      </Button>
    </fieldset>
  );
}

function Vouchers({ form, set, today }) {
  const change = (i, next) => set({ vouchers: form.vouchers.map((v, j) => (j === i ? next : v)) });
  const remove = (i) => set({ vouchers: form.vouchers.filter((_, j) => j !== i) });
  const add = () => set({ vouchers: [...form.vouchers, emptyVoucher(today)] });
  return (
    <section className="space-y-3" aria-label="Vouchers">
      <h3 className="type-card-title text-foreground">Vouchers</h3>
      <p className="text-sm text-muted-foreground">
        Any grant of access: a voucher, a pre-approval in a portal, a course. Each says where it can
        be found again. A voucher used on an exam attempt cannot be removed; mark it used instead.
      </p>
      {form.vouchers.map((voucher, i) => (
        <VoucherCard
          key={voucher.key}
          voucher={voucher}
          index={i}
          onChange={(next) => change(i, next)}
          onRemove={() => remove(i)}
        />
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={add}
        disabled={form.vouchers.length >= LIMITS.vouchers}
        className="gap-1"
      >
        <Plus className="h-4 w-4" aria-hidden="true" /> Add voucher
      </Button>
    </section>
  );
}

function ContentTicks({ form, set }) {
  const change = (hook, patch) =>
    set({
      contentHooks: { ...form.contentHooks, [hook]: { ...form.contentHooks[hook], ...patch } },
    });
  return (
    <fieldset className="space-y-2">
      <legend className="type-card-title text-foreground">Content</legend>
      <p className="text-sm text-muted-foreground">
        Your own ticks: they point at drafts kept elsewhere and never publish anything.
      </p>
      {CONTENT_HOOKS.map((hook) => (
        <div key={hook} className="grid gap-2 md:grid-cols-[14rem_1fr] md:items-center">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.contentHooks[hook].done}
              onChange={(e) => change(hook, { done: e.target.checked })}
            />
            {HOOK_LABELS[hook]}
          </label>
          <Input
            aria-label={`${HOOK_LABELS[hook]}: note`}
            value={form.contentHooks[hook].note}
            maxLength={LIMITS.hookNote}
            onChange={(e) => change(hook, { note: e.target.value })}
          />
        </div>
      ))}
    </fieldset>
  );
}

/**
 * @param {object} props
 * @param {'new'|'edit'} props.mode
 * @param {object} props.form the form (trackerModel formFromItem / emptyForm)
 * @param {(form: object) => void} props.onChange
 * @param {string|null} props.storedStatus the record's status as stored, null for a new record
 * @param {string} props.today YYYY-MM-DD, for a new voucher's portal check day
 * @param {boolean} props.keepsExam whether the server keeps an exam's hours and place yet
 */
export default function RecordForm({
  mode,
  form,
  onChange,
  onSubmit,
  onCancel,
  busy,
  storedStatus,
  today,
  keepsExam,
}) {
  const set = (patch) => onChange({ ...form, ...patch });
  const setDates = (patch) => set({ dates: { ...form.dates, ...patch } });
  const setStudy = (patch) => set({ study: { ...form.study, ...patch } });
  const notesId = useId();
  const domainsId = useId();
  const resourcesId = useId();

  const submit = (event) => {
    event.preventDefault();
    onSubmit();
  };

  return (
    <form
      onSubmit={submit}
      className="space-y-6 rounded-xl border border-border bg-card p-4 md:p-6"
      aria-label={mode === 'new' ? 'New record' : 'Edit record'}
    >
      <h2 className="type-section-title text-foreground">
        {mode === 'new' ? 'New record' : `Edit ${form.name || 'record'}`}
      </h2>

      <div className="grid gap-3 md:grid-cols-2">
        <TextBox
          label="Name"
          value={form.name}
          onChange={(name) => set({ name })}
          maxLength={LIMITS.name}
          required
        />
        <TextBox
          label="Vendor"
          value={form.vendor}
          onChange={(vendor) => set({ vendor })}
          maxLength={LIMITS.vendor}
        />
        <TextBox
          label="Exam code"
          value={form.examCode}
          onChange={(examCode) => set({ examCode })}
          maxLength={LIMITS.examCode}
          copy
        />
        {mode === 'new' ? (
          <Choice
            label="Kind"
            value={form.kind}
            onChange={(kind) => set({ kind })}
            options={KINDS}
            labels={KIND_LABELS}
          />
        ) : (
          <p className="self-end text-sm text-muted-foreground">{KIND_LABELS[form.kind]}</p>
        )}
        <Choice
          label="Status"
          value={form.status}
          onChange={(status) => set({ status })}
          options={statusChoices(storedStatus)}
          labels={STATUS_LABELS}
        />
        <TextBox
          label="Notion link"
          value={form.notionUrl}
          onChange={(notionUrl) => set({ notionUrl })}
          maxLength={LIMITS.url}
          hint="Optional: the page of this certification in your Notion catalog. Nothing is read from Notion."
        />
        {form.kind === 'renewal' && (
          <TextBox
            label="Certifications record id"
            value={form.certificationId}
            onChange={(certificationId) => set({ certificationId })}
            maxLength={LIMITS.ref}
            hint="The certification this renews, on the Certifications page. Its renewal day is read from there."
          />
        )}
        <TextBox
          label="Ambassador program id"
          value={form.ambassadorProgramId}
          onChange={(ambassadorProgramId) => set({ ambassadorProgramId })}
          maxLength={LIMITS.ref}
          hint="Optional: a program on the Ambassador page this certification counts toward."
        />
      </div>
      {storedStatus && (
        <p className="text-sm text-muted-foreground">
          Passed and Failed are set by the Mark as passed and Record a fail buttons, which the
          record shows once it is Scheduled.
        </p>
      )}

      <section className="space-y-3" aria-label="Dates">
        <h3 className="type-card-title text-foreground">Dates</h3>
        <div className="grid gap-3 md:grid-cols-2">
          <DayBox
            label="Exam day"
            value={form.dates.examDate}
            onChange={(examDate) => setDates({ examDate })}
            hint="Needed once the status is Scheduled."
          />
          <DayBox
            label="Course access ends"
            value={form.dates.courseAccessExpiry}
            onChange={(courseAccessExpiry) => setDates({ courseAccessExpiry })}
          />
        </div>
        <ExamFields exam={form.exam} onChange={(exam) => set({ exam })} keepsExam={keepsExam} />
      </section>

      <Vouchers form={form} set={set} today={today} />

      <section className="space-y-3" aria-label="Study plan">
        <h3 className="type-card-title text-foreground">Study plan</h3>
        <div className="grid gap-3 md:grid-cols-2">
          <DayBox
            label="Target day"
            value={form.study.targetDate}
            onChange={(targetDate) => setStudy({ targetDate })}
          />
          <DayBox
            label="Last studied"
            value={form.study.lastStudiedAt}
            onChange={(lastStudiedAt) => setStudy({ lastStudiedAt })}
            hint="Moves forward by itself when you add a spark."
          />
        </div>
        <AdminField
          id={domainsId}
          label="Topic tags"
          hint={`Separated by commas, at most ${LIMITS.domains}.`}
          className="space-y-1"
        >
          <Input
            id={domainsId}
            value={form.study.domains}
            onChange={(e) => setStudy({ domains: e.target.value })}
          />
        </AdminField>
        <AdminField
          id={resourcesId}
          label="Study resources"
          hint="One per line: a label, then | and the https:// link. A bare link works too."
          className="space-y-1"
        >
          <Textarea
            id={resourcesId}
            rows={3}
            value={form.study.resources}
            onChange={(e) => setStudy({ resources: e.target.value })}
          />
        </AdminField>
      </section>

      <ContentTicks form={form} set={set} />

      <AdminField
        id={notesId}
        label="Notes"
        hint={`Short notes of your own, at most ${LIMITS.notes} characters. ${NO_CODE_HINT}`}
        className="space-y-1"
      >
        <Textarea
          id={notesId}
          rows={4}
          maxLength={LIMITS.notes}
          value={form.notes}
          onChange={(e) => set({ notes: e.target.value })}
        />
      </AdminField>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
