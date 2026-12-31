/**
 * One Cert tracker record, read-only (#2436, T3b), with a Copy button
 * beside the fields a vendor's form asks for. The exam attempts are shown
 * here and never edited: **Mark as passed** and **Record a fail** add them, and
 * are offered once the record is scheduled (PassDialog.jsx, FailDialog.jsx). The
 * linked Certifications record is read live by the server on every open and
 * shown in its own box; nothing of it is kept on the tracker record.
 */
import React, { useEffect, useRef } from 'react';
import { Award, ExternalLink, Pencil, Trash2 } from 'lucide-react';
import RecordPipeline from '@/components/admin/shared/pipeline/RecordPipeline';
import { Button } from '@/components/ui/button';
import CopyButton from './CopyButton';
import StudySparks from './StudySparks';
import { examHours } from './examDetails';
import { CertificationLink } from './TrackerLists';
import { CERT_TRACKER_PAGE, canRecordResult, draftFor } from './resultModel';
import {
  CONTENT_HOOKS,
  HOOK_LABELS,
  KIND_LABELS,
  OBTAINED_LABELS,
  SOURCE_LABELS,
  STATUS_LABELS,
  VOUCHER_STATUS_LABELS,
  describeChange,
} from './trackerModel';

function Line({ label, text, copy = false }) {
  if (!text) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="min-w-0 break-words text-sm">
        <span className="font-medium text-foreground">{label}:</span>{' '}
        <span className="text-muted-foreground">{text}</span>
      </p>
      {copy && <CopyButton label={label} text={text} />}
    </div>
  );
}

function ExternalAnchor({ href, children }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 underline"
    >
      {children} <ExternalLink className="h-3 w-3" aria-hidden="true" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

/** One voucher. `focused` is the one a row of the Vouchers tab was pressed for: it is scrolled to. */
function VoucherBox({ voucher, index, focused }) {
  const s = voucher.source || {};
  const box = useRef(null);
  useEffect(() => {
    if (!focused) return;
    box.current?.focus({ preventScroll: true });
    box.current?.scrollIntoView?.({ block: 'center' });
  }, [focused]);
  return (
    <li
      ref={box}
      tabIndex={-1}
      className={`space-y-1 rounded-lg border p-3 ${focused ? 'border-primary' : 'border-border'}`}
    >
      <p className="text-sm font-medium text-foreground">
        Voucher {index + 1}
        {voucher.label ? `: ${voucher.label}` : ''} · {VOUCHER_STATUS_LABELS[voucher.status]} ·{' '}
        {OBTAINED_LABELS[voucher.obtainedVia]}
      </p>
      <Line label="Where it is" text={SOURCE_LABELS[s.kind]} />
      <Line label="Mailbox" text={s.mailbox} copy />
      <Line label="Folder" text={s.folder} copy />
      <Line label="Portal" text={s.portal} copy />
      <Line label="Portal link" text={s.portalUrl} copy />
      <Line label="Hint" text={s.hint} copy />
      <Line label="Book by" text={voucher.bookingDeadline} />
      <Line label="Expires" text={voucher.expires} />
      <Line label="Check the portal on" text={voucher.portalCheckDate} />
      <Line label="Portal last checked" text={voucher.portalCheckedAt} />
      {s.portalUrl && <ExternalAnchor href={s.portalUrl}>Open the portal</ExternalAnchor>}
    </li>
  );
}

function LiveCertification({ item }) {
  const c = item.certification;
  if (!item.certificationId) return null;
  return (
    <section
      className="space-y-1 rounded-lg border border-border p-3"
      aria-label="On the Certifications page"
    >
      <h3 className="type-card-title text-foreground">On the Certifications page</h3>
      {c ? (
        <>
          <p className="text-sm text-muted-foreground">
            {[c.name, c.issuer].filter(Boolean).join(' · ')}
            {c.display ? ' · shown on the site' : ' · hidden from the site'}
          </p>
          <p className="text-sm text-muted-foreground">
            {[
              c.issueDate ? `Issued ${c.issueDate}` : '',
              c.expDate ? `Expires ${c.expDate}` : '',
              c.renewalDate ? `Renewal due ${c.renewalDate}` : '',
            ]
              .filter(Boolean)
              .join(' · ') || 'No dates there yet.'}
          </p>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          That record could not be read just now, or it is gone. Nothing on this record changed.
        </p>
      )}
      <p className="text-sm">
        <CertificationLink id={item.certificationId} /> to change its dates or whether the site
        shows it.
      </p>
    </section>
  );
}

function Attempts({ item }) {
  return (
    <section className="space-y-1" aria-label="Exam attempts">
      <h3 className="type-card-title text-foreground">Exam attempts</h3>
      {(item.attempts || []).length === 0 ? (
        <p className="text-sm text-muted-foreground">No attempts yet.</p>
      ) : (
        <ul className="space-y-1 text-sm text-muted-foreground">
          {item.attempts.map((a, i) => (
            <li key={a.id ?? i}>
              {[a.examDate, a.result, a.retakeFrom ? `retake from ${a.retakeFrom}` : '']
                .filter(Boolean)
                .join(' · ')}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function StudyPlan({ item }) {
  return (
    <section className="space-y-1" aria-label="Study plan">
      <h3 className="type-card-title text-foreground">Study plan</h3>
      <Line label="Target day" text={item.study?.targetDate} />
      <Line label="Last studied" text={item.study?.lastStudiedAt} />
      <Line label="Topic tags" text={(item.study?.domains || []).join(', ')} />
      {(item.study?.resources || []).length > 0 && (
        <ul className="space-y-1 text-sm">
          {item.study.resources.map((r, i) => (
            <li key={`${i}-${r.url}`}>
              <ExternalAnchor href={r.url}>{r.label || r.url}</ExternalAnchor>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** How the exam went, asked only of a booked one. Each button opens its dialog. */
function ResultButtons({ item, onResult, busy }) {
  if (!canRecordResult(item)) return null;
  return (
    <section
      className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-3"
      aria-label="Exam result"
    >
      <p className="m-0 mr-auto text-sm text-foreground">Sat the exam?</p>
      <Button size="sm" onClick={() => onResult('pass')} disabled={busy} className="gap-1">
        <Award className="h-4 w-4" aria-hidden="true" /> Mark as passed
      </Button>
      <Button size="sm" variant="outline" onClick={() => onResult('fail')} disabled={busy}>
        Record a fail
      </Button>
    </section>
  );
}

export default function RecordView({
  item,
  voucherId = null,
  onEdit,
  onDelete,
  onResult,
  onAddSpark,
  onRemoveSpark,
  busy,
}) {
  const hooks = item.contentHooks || {};
  return (
    <article
      className="space-y-6 rounded-xl border border-border bg-card p-4 md:p-6"
      aria-label={item.name}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="type-section-title text-foreground">{item.name}</h2>
          <p className="text-sm text-muted-foreground">
            {[STATUS_LABELS[item.status], KIND_LABELS[item.kind], `version ${item.version}`].join(
              ' · '
            )}
            {item.updatedAt ? ` · updated ${new Date(item.updatedAt).toLocaleString()}` : ''}
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={onEdit} disabled={busy} className="gap-1">
            <Pencil className="h-4 w-4" aria-hidden="true" /> Edit
          </Button>
          <Button size="sm" variant="outline" onClick={onDelete} disabled={busy} className="gap-1">
            <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete
          </Button>
        </div>
      </header>

      <ResultButtons item={item} onResult={onResult} busy={busy} />

      <div className="space-y-1">
        <Line label="Name" text={item.name} copy />
        <Line label="Vendor" text={item.vendor} copy />
        <Line label="Exam code" text={item.examCode} copy />
        <Line label="Exam day" text={item.dates?.examDate} />
        <Line label="Exam time" text={examHours(item.exam)} />
        <Line label="Where" text={item.exam?.place} copy />
        {item.exam?.onOutlook && <Line label="Outlook" text="Sent to your Outlook calendar" />}
        <Line label="Course access ends" text={item.dates?.courseAccessExpiry} />
        <Line label="Ambassador program" text={item.ambassadorProgramId} />
        {item.notionUrl && (
          <ExternalAnchor href={item.notionUrl}>Open the Notion page</ExternalAnchor>
        )}
      </div>

      <LiveCertification item={item} />

      <section className="space-y-2" aria-label="Vouchers">
        <h3 className="type-card-title text-foreground">Vouchers</h3>
        {(item.vouchers || []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No vouchers on this record.</p>
        ) : (
          <ul className="space-y-2">
            {item.vouchers.map((v, i) => (
              <VoucherBox key={v.id} voucher={v} index={i} focused={v.id === voucherId} />
            ))}
          </ul>
        )}
      </section>

      <Attempts item={item} />

      <StudyPlan item={item} />

      <StudySparks
        record={item}
        sparks={item.study?.sparks}
        onAdd={onAddSpark}
        onRemove={onRemoveSpark}
        busy={busy}
      />

      <RecordPipeline
        // Afresh once passed: the draft then opens with the outline and its title.
        key={item.status}
        originRef={{ page: CERT_TRACKER_PAGE, id: item.id }}
        recordLabel={item.name}
        intro={
          item.status === 'passed'
            ? 'Pieces started for this certification. Draft a piece opens a “How I passed” outline, with none of your spark text in it.'
            : 'Pieces started for this certification, such as study notes. Each is written, reviewed, scheduled and published in the Pipeline.'
        }
        emptyText="Nothing started for this certification yet."
        draft={draftFor(item)}
      />

      <section className="space-y-1" aria-label="Content">
        <h3 className="type-card-title text-foreground">Content</h3>
        <ul className="space-y-1 text-sm text-muted-foreground">
          {CONTENT_HOOKS.map((hook) => (
            <li key={hook}>
              {hooks[hook]?.done ? 'Done' : 'Not yet'}: {HOOK_LABELS[hook]}
              {hooks[hook]?.note ? ` · ${hooks[hook].note}` : ''}
            </li>
          ))}
        </ul>
      </section>

      {item.notes && (
        <section className="space-y-1" aria-label="Notes">
          <h3 className="type-card-title text-foreground">Notes</h3>
          <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">
            {item.notes}
          </p>
        </section>
      )}

      {(item.changeLog || []).length > 0 && (
        <details className="text-sm text-muted-foreground">
          <summary className="cursor-pointer">Change log ({item.changeLog.length})</summary>
          <ul className="mt-2 space-y-1">
            {[...item.changeLog].reverse().map((entry) => (
              <li key={`${entry.version}-${entry.at}`}>{describeChange(entry)}</li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}
