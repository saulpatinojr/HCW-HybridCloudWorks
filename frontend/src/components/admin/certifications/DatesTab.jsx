/**
 * Dates: every certification that runs out, every exam booked and every
 * voucher, on one line of twelve months, soonest first. It took the place of
 * Renewals on 2026-12-28 (the owner's calendar design): the same
 * certifications are here, with what will renew them beside each.
 *
 * Exams and vouchers are the owner's own (`usePlans`). To another role, and
 * while the server is older than this page, the certifications show alone.
 *
 * The weekly re-verify timer (`reVerifyCertifications`, Sundays 00:00 UTC,
 * functions/src/lib/timers/cert-reverify.js) marks expired and Credly-revoked
 * certs inactive, re-activates a renewed one whose expiry moved ahead, and
 * republishes the snapshot.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import EmptyState from '@/components/admin/shared/EmptyState';
import PlanDialog from '@/components/admin/cert-plans/PlanDialog';
import usePlans, { SERVER_WAITS } from '@/components/admin/cert-plans/usePlans';
import {
  dateRows,
  longDay,
  rowWords,
  trackAt,
  trackMonths,
} from '@/components/admin/cert-plans/planModel';
import { satisfiesRole } from '@/config/adminNav';
import { useAdminRole } from '@/hooks/useAdminRole';
import AdminLink from '@/components/admin/shared/AdminLink';
import { LINK_PARAMS, trackerHref } from '@/lib/itemLinks';
import { hoursWords } from '@/lib/wallTime';
import { cn } from '@/lib/utils';
import { todayIso } from '@/lib/certStatus';
import { TabLoading } from '@/components/admin/integrations/TabNotice';
import { CertListNotice, TabIntro } from './shared';
import { toIso } from './certView';

/** The role the server asks for (functions/src/lib/cert-plans/fields.js CERT_PLANS_ROLE). */
export const PLANS_MIN_ROLE = 'super_admin';

const MONTH = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });

/** The bars of one row. Its words say the same, so a screen reader is not read a drawing. */
function Track({ row, today }) {
  const { cert, exam, voucher } = row;
  return (
    <div className="cal-year-track" aria-hidden="true">
      {cert?.endsOn && (
        <i className="cal-year-valid" style={{ width: `${trackAt(cert.endsOn, today)}%` }} />
      )}
      {voucher && !voucher.used && (
        <i
          className="cal-year-voucher"
          style={{ width: `${trackAt(voucher.expiresOn, today)}%` }}
        />
      )}
      {exam?.status === 'booked' && exam.date >= today && (
        <i className="cal-year-exam" style={{ left: `max(14px, ${trackAt(exam.date, today)}%)` }} />
      )}
    </div>
  );
}

function YearSheet({ rows, today, picked, onPick }) {
  return (
    <div className="cal-sheet">
      <div className="cal-year-head">
        <span className="text-sm text-muted-foreground">Pick one to see its dates</span>
        <div
          className="cal-year-months text-sm font-semibold text-muted-foreground"
          aria-hidden="true"
        >
          {trackMonths(today).map((month) => (
            <span key={month.toISOString()}>{MONTH.format(month)}</span>
          ))}
        </div>
      </div>
      {rows.map((row) => {
        const { words, warn } = rowWords(row, today);
        return (
          <button
            key={row.key}
            type="button"
            className="cal-year-row"
            aria-pressed={row.key === picked}
            onClick={() => onPick(row.key)}
          >
            <span className="min-w-0">
              <b className="type-card-title block break-words">{row.name}</b>
              <span
                className={cn(
                  'text-sm',
                  warn ? 'font-semibold text-warn' : 'text-muted-foreground'
                )}
              >
                {words}
              </span>
            </span>
            <Track row={row} today={today} />
          </button>
        );
      })}
    </div>
  );
}

function TrackKey() {
  const marks = [
    ['h-4 w-7 rounded-sm bg-tone', 'Valid until the bar ends'],
    ['cal-square cal-k-exam', 'Exam booked'],
    ['cal-k-out h-2 w-7 rounded-sm bg-(--c)', 'Voucher good until the line ends'],
  ];
  return (
    <ul
      aria-label="What the shapes mean"
      className="m-0 flex list-none flex-wrap gap-x-6 gap-y-2 p-0 text-sm text-muted-foreground"
    >
      {marks.map(([look, words]) => (
        <li key={words} className="flex items-center gap-2">
          <i className={`block ${look}`} aria-hidden="true" />
          {words}
        </li>
      ))}
    </ul>
  );
}

/** One of the three cards: what it is, the line that matters, the facts, and what can be done. */
function DateCard({ title, big, facts, children }) {
  return (
    <section aria-label={title} className="flex flex-col rounded-xl border bg-card p-6">
      <h3 className="m-0 text-sm font-medium text-muted-foreground">{title}</h3>
      <p className="m-0 mt-3 text-2xl font-semibold">{big}</p>
      <dl className="m-0 mt-4 space-y-3">
        {facts
          .filter(([, value]) => value)
          .map(([name, value]) => (
            <div key={name}>
              <dt className="text-sm text-muted-foreground">{name}</dt>
              <dd className="m-0 break-words font-medium">{value}</dd>
            </div>
          ))}
      </dl>
      <div className="mt-6 flex flex-wrap gap-2">{children}</div>
    </section>
  );
}

/** Said on an exam the Cert tracker took over: this copy no longer reaches the Calendar. */
const MOVED =
  'The Cert tracker keeps this exam now, and your Calendar follows it there. This is the old copy.';

const EXAM_ENDED = { passed: 'Passed', missed: 'Not passed' };

function ExamCard({ row, vouchers, canPlan, onOpen }) {
  const { exam } = row;
  if (!exam) {
    return (
      <DateCard
        title="Exam"
        big="Not booked"
        facts={[['When you book', 'Put the date here and your Calendar holds the time.']]}
      >
        {canPlan && (
          <Button onClick={() => onOpen('exams', null, row)} size="sm">
            Add the exam date
          </Button>
        )}
      </DateCard>
    );
  }
  const paid = vouchers.find((voucher) => voucher.id === exam.voucherId);
  return (
    <DateCard
      title="Exam"
      big={longDay(exam.date)}
      facts={[
        ['How it went', EXAM_ENDED[exam.status]],
        ['Time', hoursWords(exam) || 'Not set, so the whole day is held'],
        ['Where', exam.place],
        ['Paid with', paid?.name],
        ['Moved', exam.trackerId && MOVED],
      ]}
    >
      {exam.trackerId && (
        <Button asChild size="sm">
          <AdminLink to={trackerHref(exam.trackerId)}>Open it on the Cert tracker</AdminLink>
        </Button>
      )}
      <Button variant="outline" size="sm" onClick={() => onOpen('exams', exam, row)}>
        Change
      </Button>
      {exam.status !== 'booked' && (
        <Button variant="outline" size="sm" onClick={() => onOpen('exams', null, row)}>
          Add the next one
        </Button>
      )}
    </DateCard>
  );
}

function VoucherCard({ row, canPlan, onOpen }) {
  const { voucher, vouchers } = row;
  const shown = voucher || vouchers[0];
  const add = canPlan && (
    <Button variant="outline" size="sm" onClick={() => onOpen('vouchers', null, row)}>
      {shown ? 'Add another' : 'Add a voucher'}
    </Button>
  );
  if (!shown) {
    return (
      <DateCard
        title="Voucher"
        big="None saved"
        facts={[['When you get one', 'Save its last day and what it pays for.']]}
      >
        {add}
      </DateCard>
    );
  }
  return (
    <DateCard
      title="Voucher"
      big={shown.used ? 'Used' : `Good until ${longDay(shown.expiresOn)}`}
      facts={[
        ['Name', shown.name],
        ['What it pays for', shown.covers],
        ['Where its code is', shown.codeAt],
      ]}
    >
      <Button variant="outline" size="sm" onClick={() => onOpen('vouchers', shown, row)}>
        Change
      </Button>
      {add}
    </DateCard>
  );
}

function CertCard({ row, today, onEdit }) {
  const doc = row.cert?.doc;
  if (!doc) {
    return (
      <DateCard
        title="Certification"
        big="Not held yet"
        facts={[['When you pass', 'Add it on the Catalog tab, and it shows on your site.']]}
      />
    );
  }
  const ends = row.cert.endsOn;
  let big = 'Never runs out';
  if (ends) big = `${ends < today ? 'Ran out' : 'Runs out'} ${longDay(ends)}`;
  return (
    <DateCard
      title="Certification"
      big={big}
      facts={[
        ['Renew by', longDay(toIso(doc.renewalDate))],
        ['How to renew', doc.renewalRequirements],
        ['On your site', doc.display === true ? 'Shown' : 'Hidden'],
        ['Marked inactive', doc.certState === false ? 'By the Sunday check, or by you' : ''],
      ]}
    >
      <Button variant="outline" size="sm" onClick={() => onEdit(doc)}>
        Change
      </Button>
    </DateCard>
  );
}

/** The row a Calendar link names (`?plan=<id>`), opened once when the rows have landed. */
function useLinkedPlan(rows, onPick) {
  const [params] = useSearchParams();
  const linked = params.get(LINK_PARAMS.plan) || params.get(LINK_PARAMS.certification);
  const done = useRef(null);
  useEffect(() => {
    if (!linked || done.current === linked) return;
    const row = rows.find(
      ({ key, exams, vouchers }) =>
        key === linked || [...exams, ...vouchers].some((record) => record.id === linked)
    );
    if (!row) return;
    done.current = linked;
    onPick(row.key);
  }, [linked, rows, onPick]);
}

function PlanNotice({ plans, canPlan }) {
  if (!canPlan) return null;
  if (plans.missing) {
    return (
      <p role="status" className="m-0 rounded-lg bg-low px-4 py-3">
        {SERVER_WAITS}
      </p>
    );
  }
  if (plans.loading) return <TabLoading>Reading your exams and vouchers…</TabLoading>;
  if (!plans.error) return null;
  return (
    <EmptyState
      compact
      variant="error"
      title="Your exam dates and vouchers could not be read"
      description={plans.error}
      onRetry={plans.refresh}
    />
  );
}

export default function DatesTab({ certs, nowMs, actions }) {
  const role = useAdminRole();
  const owner = role === null || satisfiesRole(role, PLANS_MIN_ROLE);
  const plans = usePlans(owner && certs.loaded);
  const [picked, setPicked] = useState(null);
  const [open, setOpen] = useState(null); // { type, record, start }
  const today = todayIso(new Date(nowMs));
  const known = useMemo(
    () =>
      certs.items.map((doc) => ({
        id: doc._docId,
        name: doc.name,
        endsOn: toIso(doc.expDate),
        doc,
      })),
    [certs.items]
  );
  const { exams, vouchers } = plans;
  const rows = useMemo(
    () => dateRows({ certs: known, exams, vouchers, today }),
    [known, exams, vouchers, today]
  );
  useLinkedPlan(rows, setPicked);

  if (!certs.loaded) return <CertListNotice certs={certs} />;
  const canPlan = owner && plans.loaded && !plans.missing;
  const row = rows.find(({ key }) => key === picked) || rows[0];
  const openPlan = (type, record, about) =>
    setOpen({
      type,
      record,
      start: record
        ? undefined
        : {
            certificationId: about?.cert?.id || '',
            ...(type === 'exams' && about ? { name: about.name } : {}),
            ...(type === 'exams' && about?.voucher ? { voucherId: about.voucher.id } : {}),
          },
    });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <TabIntro title="Dates">
          What runs out, which exams are booked and what will pay for them, soonest first.
        </TabIntro>
        {canPlan && (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => openPlan('exams', null)}>Add an exam date</Button>
            <Button variant="outline" onClick={() => openPlan('vouchers', null)}>
              Add a voucher
            </Button>
          </div>
        )}
      </div>
      <PlanNotice plans={plans} canPlan={owner} />
      {rows.length === 0 ? (
        <EmptyState
          title="Nothing has a date yet"
          description="A certification with a last day, an exam or a voucher shows here."
        />
      ) : (
        <>
          <YearSheet rows={rows} today={today} picked={row.key} onPick={setPicked} />
          <TrackKey />
          <div aria-live="polite" className="space-y-4">
            <h2 className="type-section-title m-0 break-words">{row.name}</h2>
            <div className="grid gap-4 md:grid-cols-3 md:gap-6">
              {canPlan && (
                <>
                  <ExamCard row={row} vouchers={vouchers} canPlan={canPlan} onOpen={openPlan} />
                  <VoucherCard row={row} canPlan={canPlan} onOpen={openPlan} />
                </>
              )}
              <CertCard row={row} today={today} onEdit={actions.onEdit} />
            </div>
          </div>
        </>
      )}
      {/* Stays on the page: the timer changes certs and publishes the
          snapshot without the owner pressing anything (#1951). */}
      <p className="m-0 text-sm text-muted-foreground" data-testid="reverify-line">
        Every Sunday at 00:00 UTC a check marks a certification as inactive when it has expired or
        when Credly no longer confirms it. It brings back any you have renewed, and updates the
        public page.
      </p>
      {open && (
        <PlanDialog
          {...open}
          certs={known}
          vouchers={vouchers}
          onClose={() => setOpen(null)}
          onSaved={() => {
            setOpen(null);
            plans.refresh();
          }}
        />
      )}
    </div>
  );
}
