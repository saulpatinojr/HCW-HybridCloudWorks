/**
 * An open entry's session profile, read-only (#2451; design:
 * docs/architecture/session-profiles.md): the year box, the sheet's version,
 * the earlier session it is based on, the checklist, where the talk was
 * submitted, and the sheet PDF. The talk's own text is on the entry above and
 * is never repeated here. An entry with no profile shows one button.
 */
import React from 'react';
import { CheckSquare, Pencil, Plus, Square } from 'lucide-react';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { Button } from '@/components/ui/button';
import { formatDays } from '@/pages/admin/events/eventsModel';
import CopyField from './CopyField';
import { SheetLine } from './SheetBox';
import YearBox from './YearBox';
import { TRACKER_LABELS } from './catalogModel';
import {
  PROFILES_NOT_AVAILABLE,
  TRACKER_TONES,
  readBasedOn,
  sheetChecks,
  trackerLine,
} from './profileModel';

export const NO_PROFILE =
  'No session profile yet. A profile keeps the year the talk was created, its version, a checklist, where you submitted it, and the PDF of its sheet.';

function BasedOn({ basedOn, items, busy, onOpen }) {
  const link = readBasedOn(basedOn, items);
  if (!link) return null;
  return (
    <CopyField label="Based on" text={link.title}>
      <p className="break-words text-sm text-muted-foreground">
        {link.row ? (
          <button
            type="button"
            className="text-left text-foreground underline"
            disabled={busy}
            onClick={() => onOpen(link.catalogId)}
          >
            {link.title}
          </button>
        ) : (
          link.title
        )}
        {link.retired && ' (retired)'}
        {link.gone && ' (no longer in the catalog)'}
      </p>
    </CopyField>
  );
}

function ChecklistItem({ entry, check }) {
  const Icon = entry.done ? CheckSquare : Square;
  return (
    <li className="flex items-start gap-2">
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">
        <span className="sr-only">{entry.done ? 'Done: ' : 'Not done: '}</span>
        {entry.label}
        {check && (
          <span className={`block ${check.ok ? 'text-muted-foreground' : 'text-warn'}`}>
            Checked by the page: {check.ok ? `fits (${check.says})` : check.says}
          </span>
        )}
      </span>
    </li>
  );
}

function Checklist({ item }) {
  const { checklist } = item.profile;
  if (checklist.length === 0) return null;
  const checks = sheetChecks(item);
  const done = checklist.filter((entry) => entry.done).length;
  return (
    <section aria-label="Pre-submission checklist" className="space-y-1 text-sm">
      <h3 className="type-card-title text-foreground">
        Pre-submission checklist
        <span className="ml-2 text-sm font-normal text-muted-foreground">
          {done} of {checklist.length} done
        </span>
      </h3>
      <ul className="space-y-1">
        {checklist.map((entry) => (
          <ChecklistItem key={entry.key} entry={entry} check={checks[entry.key]} />
        ))}
      </ul>
    </section>
  );
}

function Tracker({ rows }) {
  return (
    <section aria-label="Submission tracker" className="space-y-2 text-sm">
      <h3 className="type-card-title text-foreground">Submission tracker</h3>
      {rows.length === 0 && <p className="text-muted-foreground">Not submitted anywhere yet.</p>}
      {rows.length > 0 && (
        <>
          <p className="text-muted-foreground">{trackerLine(rows)}</p>
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-border">
                <th scope="col" className="py-1 pr-2 font-medium">
                  Vendor or event
                </th>
                <th scope="col" className="py-1 pr-2 font-medium">
                  Date submitted
                </th>
                <th scope="col" className="py-1 font-medium">
                  Approved?
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                // The rows have no ids of their own; their place is their identity here.
                <tr key={`${index}-${row.venue}`} className="border-b border-border">
                  <td className="break-words py-1 pr-2">{row.venue}</td>
                  <td className="py-1 pr-2">{formatDays(row.submittedOn) || 'No date yet'}</td>
                  <td className="py-1">
                    <StatusBadge
                      status={{
                        id: row.status,
                        label: TRACKER_LABELS[row.status] ?? row.status,
                        tone: TRACKER_TONES[row.status],
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

function ProfileBody({ item, items, busy, onOpen, onDownload }) {
  const { profile } = item;
  return (
    <>
      <CopyField label="Year created" text={profile.yearCreated ? String(profile.yearCreated) : ''}>
        <p>
          <YearBox year={profile.yearCreated} />
        </p>
      </CopyField>
      <CopyField label="Sheet version" text={profile.sheetVersion} />
      <BasedOn basedOn={profile.basedOn} items={items} busy={busy} onOpen={onOpen} />
      <Checklist item={item} />
      <Tracker rows={profile.tracker} />
      <section aria-label="Sheet PDF" className="space-y-2">
        <h3 className="type-card-title text-foreground">Sheet PDF</h3>
        <SheetLine sheet={profile.sheet} busy={busy} onDownload={onDownload} />
      </section>
    </>
  );
}

/**
 * @param {object} props
 * @param {object} props.item the open entry
 * @param {object[]} props.items the catalog's list, which Based on reads the earlier title from
 * @param {boolean} props.busy
 * @param {boolean} props.missing the server has no profile routes yet
 * @param {() => void} props.onEdit
 * @param {(catalogId: string) => void} props.onOpen opens another entry
 * @param {() => void} props.onDownload
 */
export default function ProfileView({ item, items, busy, missing, onEdit, onOpen, onDownload }) {
  const has = Boolean(item.profile);
  const Icon = has ? Pencil : Plus;
  return (
    <section
      aria-label="Session profile"
      className="space-y-4 rounded-xl border border-border bg-card p-4 md:p-6"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="type-section-title text-foreground">Session profile</h2>
        {!missing && (
          <Button size="sm" variant="outline" onClick={onEdit} disabled={busy} className="gap-1">
            <Icon className="h-4 w-4" aria-hidden="true" /> {has ? 'Edit profile' : 'Add a profile'}
          </Button>
        )}
      </header>
      {missing && (
        <p role="note" className="text-sm text-muted-foreground">
          {PROFILES_NOT_AVAILABLE}
        </p>
      )}
      {!has && !missing && <p className="text-sm text-muted-foreground">{NO_PROFILE}</p>}
      {has && (
        <ProfileBody
          item={item}
          items={items}
          busy={busy}
          onOpen={onOpen}
          onDownload={onDownload}
        />
      )}
    </section>
  );
}
