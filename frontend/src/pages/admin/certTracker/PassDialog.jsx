/**
 * **Mark as passed** (#2436, T4c; design section 3). Says what will happen as
 * boxes the owner can untick, sends one request, and ends on what was done
 * and the links for the rest: Notion, Ambassador and a "how I passed" draft.
 *
 * Nothing here makes a certification public. A new entry on Certifications is
 * hidden, and Display stays the owner's own tick there.
 */
import React, { useId, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import AdminField from '@/components/admin/shared/AdminField';
import AdminLink from '@/components/admin/shared/AdminLink';
import SendToPipelineButton from '@/components/admin/shared/pipeline/SendToPipelineButton';
import { programHref, trackerHref } from '@/lib/itemLinks';
import { DayField, ResultDialog, VoucherField } from './ResultFields';
import { CertificationLink } from './TrackerLists';
import { CERT_TRACKER_PAGE, draftFor, passBody, passForm, passSummary } from './resultModel';
import { useSendResult } from './useSendResult';

function Tick({ label, hint, checked, onChange, disabled = false }) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          aria-describedby={id}
          onChange={(event) => onChange(event.target.checked)}
        />
        {label}
      </label>
      <p id={id} className="text-sm text-muted-foreground">
        {hint}
      </p>
    </div>
  );
}

/** Shown once the server says several entries fit: which one is this pass for? */
function WhichEntry({ matches, value, onChange }) {
  const id = useId();
  if (matches.length === 0) return null;
  return (
    <AdminField id={id} label="Which entry on Certifications" className="space-y-1">
      <select
        id={id}
        value={value}
        required
        onChange={(event) => onChange(event.target.value)}
        className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
      >
        <option value="">Choose one</option>
        {matches.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {[
              entry.name || entry.id,
              entry.issueDate ? `issued ${entry.issueDate}` : '',
              entry.display ? 'shown on the site' : 'hidden',
            ]
              .filter(Boolean)
              .join(', ')}
          </option>
        ))}
      </select>
    </AdminField>
  );
}

function CertificationStep({ form, set, matches }) {
  return (
    <>
      <Tick
        label="Save it on Certifications, hidden from the site"
        hint="Adds the certification there, or updates the entry with the same vendor and exam code. Whether the site shows it stays your own tick there."
        checked={form.saveCertification}
        onChange={(saveCertification) => set({ saveCertification })}
      />
      {form.saveCertification && (
        <div className="grid gap-3 sm:grid-cols-2">
          <DayField
            label="Expires"
            hint="Leave empty if it has no expiry, or to keep the day already there."
            value={form.expDate}
            onChange={(expDate) => set({ expDate })}
          />
          <DayField
            label="Renewal due"
            hint="The day to renew by. It starts the renewal record below."
            value={form.renewalDate}
            onChange={(renewalDate) => set({ renewalDate })}
          />
          <WhichEntry
            matches={matches}
            value={form.certificationId}
            onChange={(certificationId) => set({ certificationId })}
          />
        </div>
      )}
      <Tick
        label="Start a record for the renewal"
        hint="A separate record, linked to this one. It starts only when there is a renewal day after this exam. After a renewal, give the new day above."
        checked={form.saveCertification && form.startRenewal}
        disabled={!form.saveCertification}
        onChange={(startRenewal) => set({ startRenewal })}
      />
    </>
  );
}

/** What is left for the owner, each shown only when the record has it. */
function NextLinks({ item }) {
  const { transition } = item;
  return (
    <ul className="m-0 list-none space-y-2 p-0 text-sm">
      {item.certificationId && (
        <li>
          <CertificationLink id={item.certificationId} />
        </li>
      )}
      {transition?.renewalId && (
        <li>
          <AdminLink to={trackerHref(transition.renewalId)}>Open the renewal record</AdminLink>
        </li>
      )}
      {item.notionUrl && (
        <li>
          In Notion, move this row to Done:{' '}
          <a
            href={item.notionUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 underline"
          >
            open the Notion page <ExternalLink className="h-3 w-3" aria-hidden="true" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </li>
      )}
      {item.ambassadorProgramId && (
        <li>
          <AdminLink to={programHref(item.ambassadorProgramId)}>
            Record it as evidence on Ambassador
          </AdminLink>
        </li>
      )}
    </ul>
  );
}

/** The last screen, from the record as the server answered it: what is left to do, and the draft. */
function Afterwards({ item }) {
  return (
    <>
      <NextLinks item={item} />
      <div className="space-y-1">
        <SendToPipelineButton
          originRef={{ page: CERT_TRACKER_PAGE, id: item.id }}
          recordLabel={item.name}
          label="Draft “How I passed”"
          {...draftFor(item)}
        />
        <p className="text-sm text-muted-foreground">
          Opens an outline on Drafts, with none of your spark text in it. Nothing is published.
        </p>
      </div>
    </>
  );
}

function PassFields({ item, today, form, set, matches }) {
  return (
    <>
      <DayField
        label="Exam day"
        value={form.examDate}
        max={today}
        required
        onChange={(examDate) => set({ examDate })}
      />
      <VoucherField
        vouchers={item.vouchers}
        value={form.voucherId}
        onChange={(voucherId) => set({ voucherId })}
      />
      <CertificationStep form={form} set={set} matches={matches} />
    </>
  );
}

const IDLE = Object.freeze({ busy: false, problem: null });

export default function PassDialog({ item, today, onSend, onClose, onReload }) {
  const [form, setForm] = useState(() => passForm(item, today));
  const [passed, setPassed] = useState(null);
  const sending = useSendResult(onSend);
  const set = (patch) => setForm((now) => ({ ...now, ...patch }));
  const submit = async () => {
    const answer = await sending.press(passBody(form, item.etag));
    if (answer) setPassed(answer.item);
  };
  // One dialog for both screens, so the second takes the first one's place.
  const frame = passed
    ? { title: `Passed: ${passed.name}`, about: passSummary(passed).join(' '), state: IDLE }
    : {
        title: `Mark as passed: ${item.name}`,
        about:
          'Keeps the attempt, marks its voucher used and closes this record as passed. That cannot be undone from here. Untick what you do not want.',
        action: 'Mark as passed',
        onSubmit: submit,
        state: sending,
      };
  return (
    <ResultDialog {...frame} onClose={onClose} onReload={onReload}>
      {passed ? (
        <Afterwards item={passed} />
      ) : (
        <PassFields item={item} today={today} form={form} set={set} matches={sending.matches} />
      )}
    </ResultDialog>
  );
}
