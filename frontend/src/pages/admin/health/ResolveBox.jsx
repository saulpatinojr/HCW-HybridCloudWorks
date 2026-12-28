/**
 * "How to resolve", at the bottom of each Health card (owner request 2026-12-23). What needs
 * fixing now is open, with its links. Everything else is folded away, so a healthy card still
 * says what to do if it changes without filling the page with text.
 */
import React from 'react';
import { Link } from 'react-router';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { getAlertName } from './signalParts';
import { alertGuide, checkHref, splitGuides } from './resolveGuides';

const LINK_CLASS = 'font-medium text-primary underline underline-offset-2 hover:no-underline';

/** A page of the admin in this tab; anything else in a new one. */
function GuideLink({ link }) {
  if (link.to) {
    return (
      <Link to={link.to} className={LINK_CLASS}>
        {link.label}
      </Link>
    );
  }
  return (
    <a href={link.href} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
      {link.label}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

function GuideLinks({ links }) {
  if (!links.length) return null;
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1">
      {links.map((link) => (
        <GuideLink key={link.to ?? link.href} link={link} />
      ))}
    </div>
  );
}

function GuideRow({ row, showStatus = false }) {
  const check = row.checkId ? [{ to: checkHref(row.checkId), label: 'See its check' }] : [];
  return (
    <li className="space-y-1" data-guide={row.id}>
      <p className="flex flex-wrap items-center gap-2 font-medium">
        {row.label}
        {showStatus ? <StatusBadge system={row.status} size="xs" /> : null}
      </p>
      <p className="text-muted-foreground">{row.fix}</p>
      <GuideLinks links={[...row.links, ...check]} />
    </li>
  );
}

function GuideList({ rows }) {
  return (
    <ul className="space-y-3">
      {rows.map((row) => (
        <GuideRow key={row.id} row={row} showStatus />
      ))}
    </ul>
  );
}

function Folded({ summary, rows }) {
  if (!rows.length) return null;
  return (
    <details>
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
        {summary}
      </summary>
      <ul className="mt-2 space-y-3">
        {rows.map((row) => (
          <GuideRow key={row.id} row={row} />
        ))}
      </ul>
    </details>
  );
}

export default function ResolveBox({ about, guides }) {
  const { problems, unchecked, fine } = splitGuides(guides);
  return (
    <div
      role="group"
      aria-label={`How to resolve: ${about}`}
      className="mt-2 space-y-2 rounded-xl border border-border/60 bg-muted/30 p-4 md:p-6 text-sm"
    >
      <p className="font-semibold">How to resolve</p>
      {problems.length ? <GuideList rows={problems} /> : null}
      {!problems.length && !unchecked.length ? (
        <p className="text-muted-foreground">Nothing needs fixing here now.</p>
      ) : null}
      {unchecked.length ? (
        <>
          <p className="text-muted-foreground">Not checked yet, so not known to be wrong:</p>
          <GuideList rows={unchecked} />
        </>
      ) : null}
      <Folded summary="What to do if this changes" rows={fine} />
    </div>
  );
}

/** The same box for one workflow alert, naming the pieces or links it is about. */
export function AlertResolve({ alert }) {
  const { fix, links, items, more } = alertGuide(alert);
  return (
    <div
      role="group"
      aria-label={`How to resolve: ${getAlertName(alert)}`}
      className="mt-3 space-y-2 rounded-xl border border-border/60 bg-muted/30 p-4 md:p-6 text-sm"
    >
      <p className="font-semibold">How to resolve</p>
      <p className="text-muted-foreground">{fix}</p>
      {items.length ? (
        <ul className="space-y-1">
          {items.map((item) => (
            <li key={item.key} className="[overflow-wrap:anywhere]">
              {item.to || item.href ? <GuideLink link={item} /> : item.label}
              {item.note ? <span className="text-muted-foreground"> ({item.note})</span> : null}
              {item.piece ? (
                <>
                  {' '}
                  <GuideLink link={{ to: item.piece, label: 'Open the piece' }} />
                </>
              ) : null}
            </li>
          ))}
          {more > 0 ? <li className="text-muted-foreground">and {more} more</li> : null}
        </ul>
      ) : null}
      <GuideLinks links={links} />
    </div>
  );
}
