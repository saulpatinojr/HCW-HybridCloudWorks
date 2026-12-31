/**
 * Renewals: every certification that runs out, on one line of twelve months,
 * soonest first. Exams and vouchers are on the Cert tracker (#2436); this was
 * the Dates tab while they were kept here, and what is left of them shows
 * below for the owner, read only (OldPlans.jsx).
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
import { LINK_PARAMS } from '@/lib/itemLinks';
import { cn } from '@/lib/utils';
import { todayIso } from '@/lib/certStatus';
import OldPlans from './OldPlans';
import { CertListNotice, TabIntro } from './shared';
import { toIso } from './certView';
import { endWords, longDay, renewalRows, trackAt, trackMonths } from './renewalsModel';

const MONTH = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });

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
      {rows.map(({ id, name, endsOn }) => {
        const { words, warn } = endWords(endsOn, today);
        return (
          <button
            key={id}
            type="button"
            className="cal-year-row"
            aria-pressed={id === picked}
            onClick={() => onPick(id)}
          >
            <span className="min-w-0">
              <b className="type-card-title block break-words">{name}</b>
              <span
                className={cn(
                  'text-sm',
                  warn ? 'font-semibold text-warn' : 'text-muted-foreground'
                )}
              >
                {words}
              </span>
            </span>
            {/* The words say the same, so a screen reader is not read a drawing. */}
            <span className="cal-year-track" aria-hidden="true">
              <i className="cal-year-valid" style={{ width: `${trackAt(endsOn, today)}%` }} />
            </span>
          </button>
        );
      })}
    </div>
  );
}

function CertCard({ cert, today, onEdit }) {
  const { doc, endsOn } = cert;
  const facts = [
    ['Renew by', longDay(toIso(doc.renewalDate))],
    ['How to renew', doc.renewalRequirements],
    ['On your site', doc.display === true ? 'Shown' : 'Hidden'],
    ['Marked inactive', doc.certState === false ? 'By the Sunday check, or by you' : ''],
  ].filter(([, value]) => value);
  return (
    <section aria-label="Certification" className="flex flex-col rounded-xl border bg-card p-6">
      <p className="m-0 text-2xl font-semibold">{endWords(endsOn, today).words}</p>
      <dl className="m-0 mt-4 space-y-3">
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt className="text-sm text-muted-foreground">{name}</dt>
            <dd className="m-0 break-words font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-6 flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => onEdit(doc)}>
          Change
        </Button>
      </div>
    </section>
  );
}

/** The certification a Calendar link names (`?certification=<id>`), opened once when the list has landed. */
function useLinkedCert(rows, onPick) {
  const [params] = useSearchParams();
  const linked = params.get(LINK_PARAMS.certification);
  const done = useRef(null);
  useEffect(() => {
    if (!linked || done.current === linked || !rows.some(({ id }) => id === linked)) return;
    done.current = linked;
    onPick(linked);
  }, [linked, rows, onPick]);
}

export default function RenewalsTab({ certs, nowMs, actions }) {
  const [picked, setPicked] = useState(null);
  const today = todayIso(new Date(nowMs));
  const rows = useMemo(
    () =>
      renewalRows(
        certs.items.map((doc) => ({
          id: doc._docId,
          name: doc.name,
          endsOn: toIso(doc.expDate),
          doc,
        }))
      ),
    [certs.items]
  );
  useLinkedCert(rows, setPicked);

  if (!certs.loaded) return <CertListNotice certs={certs} />;
  const cert = rows.find(({ id }) => id === picked) || rows[0];

  return (
    <div className="space-y-6">
      <TabIntro title="Renewals">Which certifications run out, and when, soonest first.</TabIntro>
      <OldPlans />
      {rows.length === 0 ? (
        <EmptyState
          title="No certification runs out"
          description="One with a last day shows here."
        />
      ) : (
        <>
          <YearSheet rows={rows} today={today} picked={cert.id} onPick={setPicked} />
          <div aria-live="polite" className="space-y-4">
            <h2 className="type-section-title m-0 break-words">{cert.name}</h2>
            <CertCard cert={cert} today={today} onEdit={actions.onEdit} />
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
    </div>
  );
}
