/**
 * One event on the Events page (#2228): where and when, its key dates, what
 * it costs (estimate beside actual, line by line, with who pays each), the
 * approval, and the trip underneath. The website and registration links are
 * the event's own data, opened in a new tab; the page never registers,
 * books or pays for anything.
 */
import React from 'react';
import { ExternalLink, Pencil, Trash2 } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import TripItems from './TripItems';
import {
  APPROVAL_LABELS,
  COST_LINES,
  COST_LINE_LABELS,
  PAYER_LABELS,
  STATUS_LABELS,
  costTotals,
  formatDays,
  formatMoney,
  overlapping,
  payerOfLine,
} from './eventsModel';

function Detail({ label, children }) {
  if (!children) return null;
  return (
    <div className="text-sm">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="text-foreground">{children}</dd>
    </div>
  );
}

function OutsideLink({ href, children }) {
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 underline"
    >
      {children} (new tab) <ExternalLink className="h-3 w-3" aria-hidden="true" />
    </a>
  );
}

function CostTable({ event }) {
  const money = (amount) => formatMoney(amount, event.currency) || '—';
  const totals = costTotals(event);
  return (
    <table className="w-full text-sm">
      <caption className="mb-2 text-left text-base font-semibold">Costs</caption>
      <thead>
        <tr className="text-left text-xs text-muted-foreground">
          <th scope="col" className="py-1 pr-2 font-medium">
            Cost
          </th>
          <th scope="col" className="py-1 pr-2 font-medium">
            Estimate
          </th>
          <th scope="col" className="py-1 pr-2 font-medium">
            Actual
          </th>
          <th scope="col" className="py-1 font-medium">
            Who pays
          </th>
        </tr>
      </thead>
      <tbody>
        {COST_LINES.map((line) => (
          <tr key={line} className="border-t border-border">
            <th scope="row" className="py-1 pr-2 text-left font-medium">
              {COST_LINE_LABELS[line]}
            </th>
            <td className="py-1 pr-2">{money(event.costs[line].estimate)}</td>
            <td className="py-1 pr-2">{money(event.costs[line].actual)}</td>
            <td className="py-1">{PAYER_LABELS[payerOfLine(event, line)]}</td>
          </tr>
        ))}
        <tr className="border-t border-border font-semibold">
          <th scope="row" className="py-1 pr-2 text-left">
            Total
          </th>
          <td className="py-1 pr-2">{money(totals.estimate)}</td>
          <td className="py-1 pr-2">{money(totals.actual)}</td>
          <td />
        </tr>
      </tbody>
    </table>
  );
}

function PriceWindows({ event }) {
  if (event.priceWindows.length === 0) return null;
  return (
    <div className="space-y-1">
      <h3 className="text-sm font-semibold">Registration prices</h3>
      <ul className="space-y-0.5 text-sm">
        {event.priceWindows.map((entry, index) => (
          // Price windows have no id of their own; their order is the event's.

          <li key={index}>
            {entry.label}: {formatMoney(entry.amount, event.currency) || 'price not set'}
            {entry.endsOn ? `, until ${formatDays(entry.endsOn)}` : ''}
          </li>
        ))}
      </ul>
    </div>
  );
}

function KeyDates({ event }) {
  if (event.keyDates.length === 0) return null;
  return (
    <div className="space-y-1">
      <h3 className="text-sm font-semibold">Key dates</h3>
      <ul className="space-y-0.5 text-sm">
        {event.keyDates.map((entry, index) => (
          <li key={index}>
            {formatDays(entry.date)}: {entry.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Clashes({ event, events }) {
  const others = overlapping(event, events);
  if (others.length === 0) return null;
  return (
    <p
      role="note"
      className="rounded-lg border border-warn-border bg-warn-soft px-3 py-2 text-sm text-warn"
    >
      Overlaps with {others.map((other) => other.name).join(', ')}. See both, and any talks, on the{' '}
      <Link to="/admin/calendar" className="underline">
        Calendar
      </Link>
      .
    </p>
  );
}

export default function EventView({ event, events, data, onEdit, onDelete }) {
  return (
    <article className="space-y-5" aria-label={event.name}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">{event.name}</h2>
          <p className="text-sm text-muted-foreground">
            {[formatDays(event.startDate, event.endDate), event.city, STATUS_LABELS[event.status]]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            className="gap-1"
            onClick={onEdit}
            disabled={data.busy}
          >
            <Pencil className="h-4 w-4" aria-hidden="true" /> Edit event
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="gap-1"
            onClick={onDelete}
            disabled={data.busy}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete event
          </Button>
        </div>
      </header>
      <Clashes event={event} events={events} />
      <dl className="grid gap-3 sm:grid-cols-2">
        <Detail label="Venue">{event.venue}</Detail>
        <Detail label="Venue address">{event.venueAddress}</Detail>
        <Detail label="Event website">
          <OutsideLink href={event.websiteUrl}>Event website</OutsideLink>
        </Detail>
        <Detail label="Registration page">
          <OutsideLink href={event.registrationUrl}>Registration page</OutsideLink>
        </Detail>
        <Detail label="Who pays for this event">{PAYER_LABELS[event.payer]}</Detail>
        <Detail label="Approval to have it paid">{APPROVAL_LABELS[event.approval]}</Detail>
      </dl>
      {event.notes && <p className="whitespace-pre-wrap text-sm">{event.notes}</p>}
      <KeyDates event={event} />
      <CostTable event={event} />
      <PriceWindows event={event} />
      {event.reimbursementNotes && (
        <div className="space-y-1">
          <h3 className="text-sm font-semibold">Reimbursement notes</h3>
          <p className="whitespace-pre-wrap text-sm">{event.reimbursementNotes}</p>
        </div>
      )}
      <TripItems key={event.id} event={event} data={data} />
    </article>
  );
}
