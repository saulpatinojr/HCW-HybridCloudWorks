/**
 * What an opened row on the Keys tab says about a key: every fact the site
 * knows, and, for a key kept elsewhere, the line that replaces it. Never the
 * value itself; SecretRow.jsx says why.
 */
import React, { useState } from 'react';
import { Link } from 'react-router';
import { Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { relativeTime } from './StateDot';
import { tabHref } from './tabs';

/** Where a key kept elsewhere is replaced: the one line, ready to copy. */
export function ReplaceElsewhere({ item }) {
  const [copied, setCopied] = useState('');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(item.replaceLine);
      setCopied('Copied.');
    } catch {
      setCopied('The clipboard is not available here. Select the line and copy it.');
    }
  };
  return (
    <div className="space-y-2">
      <p className="mb-0">
        To replace it, copy the new value, then run this in PowerShell on your computer:
      </p>
      <p className="mb-0 break-all rounded-md border bg-muted/40 p-3 font-mono text-xs select-all">
        {item.replaceLine}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" size="sm" onClick={copy}>
          <Copy className="mr-2 h-4 w-4" /> Copy the line
        </Button>
        <span role="status">{copied}</span>
      </div>
      <p className="mb-0">
        {item.afterReplacing} Then record the date on the{' '}
        <Link to={tabHref('credentials')} className="underline underline-offset-2">
          Credentials tab
        </Link>
        .
      </p>
    </div>
  );
}

/** What says whether this key works, in words, for a key with no timer watching it. */
function watchedBy(item) {
  if (item.isOptional) {
    return 'The lab host’s setup run, which counts Gemini’s sign-ins near its end. The Agent Vault test does not look at this key, because the vault also runs without it.';
  }
  if (item.reference) {
    return 'The Agent Vault test. The lab host will not start the vault unless this key is set, so a pass shows it is there, not that the agent has the matching value.';
  }
  if (item.hasLivenessCheck) return 'The site, each time it uses the key.';
  if (item.testedBy?.length) {
    return `The ${item.testedBy.join(' and ')} test on the Services tab, not a timer.`;
  }
  return 'Nothing: no liveness check for this one.';
}

const when = (iso, by) => (iso ? `${relativeTime(iso)}${by ? ` by ${by}` : ''}` : null);

/** The facts, as label and value. A fact the site does not know is left out. */
function detailsOf(item, usedBy) {
  const last = item.activation?.last;
  return [
    ['Value', item.reference ? '•••••••••••• (never shown, and not held by this site)' : null],
    ['Stored in', item.reference ? item.storedIn : 'Azure Key Vault'],
    [item.reference ? 'Name there' : 'Key Vault name', <code key="name">{item.secret}</code>],
    ['Server setting', item.setting ? <code key="setting">{item.setting}</code> : null],
    ['Used by', usedBy.length ? usedBy.join(', ') : null],
    ['Endpoint', item.endpoint],
    ['Signs in with', item.authentication],
    ['Checked by', watchedBy(item)],
    [
      'Goes together with',
      item.activation?.checkedWith?.length ? item.activation.checkedWith.join(', ') : null,
    ],
    ['Last saved', when(item.lastWriteAt, item.lastWriteBy)],
    ['Last accepted', when(item.lastOkAt)],
    ['Last refused', when(item.lastFailAt)],
    ['Last activation', last ? `${relativeTime(last.at)}: ${last.sentence}` : null],
    [
      'Activate now',
      item.activation?.available === false ? item.activation.unavailableReason : null,
    ],
    ['What it can reach', item.reference ? null : item.reach],
    [
      'Provider page',
      item.providerUrl ? (
        <a
          key="provider"
          href={item.providerUrl}
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-2"
        >
          {item.service}
        </a>
      ) : null,
    ],
  ].filter(([, value]) => value);
}

export function SecretDetails({ item }) {
  // "Used by Google Gemini" under the Google Gemini row says nothing: only the
  // OTHER services a key serves are worth a line.
  const usedBy = (item.usedBy ?? []).filter((name) => name !== item.label);
  return (
    <dl className="space-y-1">
      {detailsOf(item, usedBy).map(([label, value]) => (
        <div key={label} className="grid gap-x-3 sm:grid-cols-[9rem_1fr]">
          <dt className="font-medium text-foreground">{label}</dt>
          <dd className="mb-0 min-w-0 break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
