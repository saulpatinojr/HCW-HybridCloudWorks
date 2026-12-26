/**
 * A certification's prerequisites: the other certifications that come before
 * it. The form keeps their ids only; each row shows what that certification's
 * own record says today, so nothing is copied and nothing can drift
 * (.claude/CLAUDE.md, "A record is kept once"). The link goes one way: adding
 * B here changes nothing on B.
 *
 * The search runs over the certifications the page already holds, so it
 * needs no request. The certification being edited and the ones already
 * listed are not offered. The server's rule is
 * functions/src/lib/admin-crud/cert-prerequisites.js.
 */
import React, { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import AdminLink from '@/components/admin/shared/AdminLink';
import { certificationHref } from '@/lib/itemLinks';
import { issuerOf } from './certView';

/** How many prerequisites one certification keeps: the server's PREREQUISITES_MAX. */
export const PREREQUISITES_MAX = 20;
/** How many matches the search lists at once. */
const SHOWN = 8;

/** The stored list as the form holds it: text ids, each once. */
export const prerequisiteIds = (value) =>
  Array.isArray(value)
    ? [...new Set(value.filter((id) => typeof id === 'string' && id.trim()))]
    : [];

const words = (cert) => `${cert.name || ''} ${cert.code || ''} ${issuerOf(cert)}`.toLowerCase();

/** The certifications that may still be added: not this one, not one already listed, matching the search. */
export function prerequisiteChoices(allCerts, { ownId, held, search }) {
  const q = search.trim().toLowerCase();
  return (allCerts || [])
    .filter((cert) => cert._docId && cert._docId !== ownId && !held.includes(cert._docId))
    .filter((cert) => !q || words(cert).includes(q))
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
}

function Row({ id, cert, onRemove }) {
  const name = cert?.name || 'A certification that is no longer here';
  return (
    <li className="flex items-center justify-between gap-2 rounded-md border border-border p-2 text-sm">
      <span className="min-w-0 flex-1">
        {cert ? (
          <AdminLink
            to={certificationHref(id)}
            target="_blank"
            rel="noreferrer"
            className="break-words font-medium underline decoration-dotted underline-offset-4"
            title="Open this certification (new tab)"
          >
            {name}
            <span className="sr-only"> (opens in a new tab)</span>
          </AdminLink>
        ) : (
          <span className="break-words font-medium">{name}</span>
        )}
        {cert ? (
          <span className="ml-2 text-xs text-muted-foreground">
            {[issuerOf(cert), cert.code].filter(Boolean).join(' · ')}
            {cert.display === false && ' · hidden from the public page, so visitors do not see it'}
          </span>
        ) : (
          <span className="ml-2 text-xs text-warn">It was deleted. Remove this row.</span>
        )}
      </span>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-8 px-2 text-bad"
        aria-label={`Remove prerequisite ${name}`}
        onClick={onRemove}
      >
        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
      </Button>
    </li>
  );
}

/**
 * @param {object} props
 * @param {string[]} props.ids the form's `prerequisites`
 * @param {(ids: string[]) => void} props.onChange
 * @param {object[]} props.allCerts every certification the page holds
 * @param {string} [props.ownId] the id of the certification being edited; none for a new one
 */
export default function Prerequisites({ ids, onChange, allCerts, ownId }) {
  const [search, setSearch] = useState('');
  const byId = useMemo(
    () => new Map((allCerts || []).map((cert) => [cert._docId, cert])),
    [allCerts]
  );
  const choices = prerequisiteChoices(allCerts, { ownId, held: ids, search });
  const full = ids.length >= PREREQUISITES_MAX;
  const searching = search.trim().length > 0;
  return (
    <fieldset className="col-span-2 space-y-2 rounded-md border border-border p-3">
      <legend className="px-1 text-xs font-medium">Prerequisites</legend>
      <p className="text-xs text-muted-foreground">
        Certifications that come before this one. Each is a link to that certification, kept once;
        adding one here changes nothing on it. Visitors see the ones that are shown on the About
        page.
      </p>
      {ids.length === 0 && <p className="text-xs text-muted-foreground">None yet.</p>}
      {ids.length > 0 && (
        <ul aria-label="Prerequisites" className="space-y-2">
          {ids.map((id) => (
            <Row
              key={id}
              id={id}
              cert={byId.get(id)}
              onRemove={() => onChange(ids.filter((held) => held !== id))}
            />
          ))}
        </ul>
      )}
      <div>
        <Label className="text-xs" htmlFor="cert-prerequisite-search">
          Add a prerequisite
        </Label>
        <Input
          id="cert-prerequisite-search"
          type="search"
          placeholder="Search certifications by name, code or issuer"
          value={search}
          disabled={full}
          onChange={(event) => setSearch(event.target.value)}
          aria-describedby="cert-prerequisite-help"
        />
        <p id="cert-prerequisite-help" className="mt-1 text-xs text-muted-foreground">
          {full
            ? `A certification keeps at most ${PREREQUISITES_MAX} prerequisites. Remove one to add another.`
            : 'Type to search, then press a certification to add it.'}
        </p>
      </div>
      {searching && !full && (
        <ul aria-label="Certifications that match" className="space-y-1">
          {choices.slice(0, SHOWN).map((cert) => (
            <li key={cert._docId}>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-auto w-full justify-start whitespace-normal py-1.5 text-left"
                onClick={() => {
                  onChange([...ids, cert._docId]);
                  setSearch('');
                }}
              >
                <Plus className="mr-1 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="sr-only">Add prerequisite: </span>
                {cert.name}
                <span className="ml-2 text-xs text-muted-foreground">
                  {[issuerOf(cert), cert.code].filter(Boolean).join(' · ')}
                </span>
              </Button>
            </li>
          ))}
          {choices.length === 0 && (
            <li className="text-xs text-muted-foreground">No other certification matches.</li>
          )}
          {choices.length > SHOWN && (
            <li className="text-xs text-muted-foreground">
              {choices.length - SHOWN} more match. Type more to narrow the list.
            </li>
          )}
        </ul>
      )}
    </fieldset>
  );
}
