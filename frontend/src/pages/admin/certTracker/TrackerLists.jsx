/**
 * The Cert tracker's list tabs (#2436, design section 2): Queue, Vouchers,
 * Passed and Closed. Each row opens its record. They are views over the
 * records the list route answers, never a second store.
 */
import React, { useId, useState } from 'react';
import AdminLink from '@/components/admin/shared/AdminLink';
import { certificationHref, trackerHref } from '@/lib/itemLinks';
import { examHours } from './examDetails';
import {
  KIND_LABELS,
  OBTAINED_LABELS,
  STATUS_LABELS,
  TONE_CLASSES,
  TONE_WORDS,
  VOUCHER_STATUSES,
  VOUCHER_STATUS_LABELS,
  closedRows,
  daysWords,
  deadlineTone,
  hasPortalCheck,
  lapsedVouchers,
  passedRows,
  queueRows,
  renewalOf,
  sourceLine,
  voucherRows,
} from './trackerModel';

const rowClass = (selected) =>
  `w-full rounded-lg border px-3 py-2 text-left text-sm ${
    selected ? 'border-primary bg-muted' : 'border-border hover:bg-muted'
  }`;

function Empty({ children }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

/** The nearest deadline as a chip: its label, day and how far, in words and colour. */
export function DeadlineChip({ deadline }) {
  const tone = deadlineTone(deadline);
  const words = TONE_WORDS[tone];
  return (
    <span
      className={`mt-1 inline-block rounded-md border px-2 py-0.5 text-xs ${TONE_CLASSES[tone]}`}
    >
      {words ? <strong className="mr-1">{words}:</strong> : null}
      {deadline.label} {deadline.date}
      {examHours(deadline) ? `, ${examHours(deadline)}` : ''} ({daysWords(deadline.daysLeft)})
    </span>
  );
}

/** `below` is for links: a link cannot sit inside the row's own button. */
function RecordRow({ row, selectedId, onSelect, children, below }) {
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(row.id)}
        aria-current={row.id === selectedId ? 'true' : undefined}
        className={rowClass(row.id === selectedId)}
      >
        <span className="block font-medium text-foreground">{row.name || row.id}</span>
        <span className="block text-muted-foreground">
          {[row.vendor, row.examCode, STATUS_LABELS[row.status], KIND_LABELS[row.kind]]
            .filter(Boolean)
            .join(' · ')}
        </span>
        {children}
      </button>
      {below}
    </li>
  );
}

/** Shown while a voucher past its last day is still marked live. */
function LapsedNote({ vouchers }) {
  if (vouchers.length === 0) return null;
  return (
    <span className="mt-1 block text-xs text-warn">
      {vouchers.length === 1
        ? `A voucher expired ${vouchers[0].expires}. Edit the record to mark it used or expired.`
        : `${vouchers.length} vouchers have expired. Edit the record to mark each used or expired.`}
    </span>
  );
}

export function QueueList({ items, today, selectedId, onSelect }) {
  const rows = queueRows(items);
  if (rows.length === 0) {
    return (
      <Empty>
        Nothing in the queue. Press New record to add a certification you are working on.
      </Empty>
    );
  }
  return (
    <ul className="space-y-1" aria-label="Queue">
      {rows.map((row) => (
        <RecordRow key={row.id} row={row} selectedId={selectedId} onSelect={onSelect}>
          {row.nearestDeadline ? (
            <DeadlineChip deadline={row.nearestDeadline} />
          ) : (
            <span className="mt-1 block text-xs text-muted-foreground">
              {hasPortalCheck(row) ? 'No date: see Portal checks' : 'No date yet'}
            </span>
          )}
          <LapsedNote vouchers={lapsedVouchers(row, today)} />
        </RecordRow>
      ))}
    </ul>
  );
}

export function VoucherList({ items, selectedId, onSelect }) {
  const id = useId();
  const [status, setStatus] = useState('live');
  const rows = voucherRows(items, status);
  return (
    <div className="space-y-2">
      <div className="space-y-1">
        <label htmlFor={`${id}-status`} className="text-sm font-medium">
          Show
        </label>
        <select
          id={`${id}-status`}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
        >
          <option value="">Every voucher</option>
          {VOUCHER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {VOUCHER_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </div>
      {rows.length === 0 ? (
        <Empty>No voucher matches.</Empty>
      ) : (
        <ul className="space-y-1" aria-label="Vouchers">
          {rows.map(({ recordId, recordName, voucher }) => (
            <li key={`${recordId}:${voucher.id}`}>
              <button
                type="button"
                onClick={() => onSelect(recordId, voucher.id)}
                aria-current={recordId === selectedId ? 'true' : undefined}
                className={rowClass(recordId === selectedId)}
              >
                <span className="block font-medium text-foreground">
                  {recordName}
                  {voucher.label ? ` · ${voucher.label}` : ''}
                </span>
                <span className="block text-muted-foreground">
                  {[
                    VOUCHER_STATUS_LABELS[voucher.status],
                    OBTAINED_LABELS[voucher.obtainedVia],
                    sourceLine(voucher.source),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {[
                    voucher.bookingDeadline ? `Book by ${voucher.bookingDeadline}` : '',
                    voucher.expires ? `Expires ${voucher.expires}` : '',
                    voucher.portalCheckDate ? `Check the portal ${voucher.portalCheckDate}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'No dates'}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * When the certification is to be renewed, read live by the server. A server
 * from before the row carried the day answers none, and the row says where
 * renewals are kept instead.
 */
function renewalWords(row) {
  if (row.renewalDate) return `Renewal due ${row.renewalDate}`;
  if (row.renewalDate === null) return 'No renewal day on Certifications';
  return 'Renewals are kept on the Certifications page.';
}

/** A passed row's two links: its entry on Certifications, and the record that renews it. */
function PassedLinks({ row, renewal }) {
  if (!row.certificationId && !renewal) return null;
  return (
    <p className="mb-0 mt-1 flex flex-wrap gap-x-4 px-3 text-xs">
      {row.certificationId && (
        <AdminLink to={certificationHref(row.certificationId)}>
          On Certifications<span className="sr-only">: {row.name}</span>
        </AdminLink>
      )}
      {renewal && (
        <AdminLink to={trackerHref(renewal.id)}>
          Its renewal record<span className="sr-only">: {row.name}</span>
        </AdminLink>
      )}
    </p>
  );
}

export function PassedList({ items, selectedId, onSelect }) {
  const rows = passedRows(items);
  if (rows.length === 0) return <Empty>No passed records yet.</Empty>;
  return (
    <ul className="space-y-1" aria-label="Passed">
      {rows.map((row) => (
        <RecordRow
          key={row.id}
          row={row}
          selectedId={selectedId}
          onSelect={onSelect}
          below={<PassedLinks row={row} renewal={renewalOf(row, items)} />}
        >
          {row.certificationId && (
            <span className="mt-1 block text-xs text-muted-foreground">{renewalWords(row)}</span>
          )}
        </RecordRow>
      ))}
    </ul>
  );
}

/** The Passed record's link to its Certifications record, shown in the open record. */
export function CertificationLink({ id }) {
  if (!id) return null;
  return <AdminLink to={certificationHref(id)}>Open it on the Certifications page</AdminLink>;
}

export function ClosedList({ items, selectedId, onSelect }) {
  const rows = closedRows(items);
  if (rows.length === 0) return <Empty>Nothing has expired unused.</Empty>;
  return (
    <ul className="space-y-1" aria-label="Closed">
      {rows.map((row) => (
        <RecordRow key={row.id} row={row} selectedId={selectedId} onSelect={onSelect} />
      ))}
    </ul>
  );
}
