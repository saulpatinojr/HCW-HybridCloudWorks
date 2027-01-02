/**
 * Old article store: is anything in it worth keeping? (ADR 0064, step 3.)
 *
 * The site's articles live in one store, `content`. An older store, `blogs`,
 * still holds records nobody reads any more. This card has the server read
 * each one and say which group it is in: a copy, a note, text that is only
 * there, or empty. The check only reads. After it, the owner can select
 * records, one by one or a group at a time, and delete them
 * (OldArticlesDelete.jsx).
 *
 * Nothing is read until the button is pressed. A check that is not complete
 * says so first, never shows a record as safe to delete, and offers no
 * delete.
 *
 * The route is super_admin, so below that role the card is not drawn.
 */
import React, { useCallback, useId, useState } from 'react';
import { Copy, FileSearch, Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import CardHeading from '@/components/admin/shared/CardHeading';
import { useAuthReady } from '@/hooks/useAuthReady';
import { useAdminRole } from '@/hooks/useAdminRole';
import { satisfiesRole } from '@/config/adminNav';
import { getJSON } from '@/lib/api';
import { refusalSentence } from './SentAlertsCard';
import { DeleteBar, TickGroup, TickRecord } from './OldArticlesDelete';
import { canTick, useOldArticlesDelete } from './useOldArticlesDelete';
import {
  factLines,
  groupWords,
  outcomeSentence,
  recordFacts,
  recordTitle,
  summaryText,
} from './oldArticlesWords';

export const OLD_ARTICLES_ROUTE = 'cms/old-articles/check';
/** The role the route needs; below it the card is not drawn. */
export const OLD_ARTICLES_ROLE = 'super_admin';
export const NO_DELETE_YET =
  'Deleting needs the next server deploy; the website is already up to date.';
export const NOT_AVAILABLE_YET =
  'Not available yet. This check needs the next server deploy; the website is already up to date.';

/** The live server does not have the route: the host's own 404 or 405, which carries no code of ours. */
const isMissingRoute = (error) => (error?.status === 404 || error?.status === 405) && !error?.code;

/** An answer the card can show: it has the groups and says whether it is complete. */
const isUsable = (answer) => Array.isArray(answer?.groups) && typeof answer.complete === 'boolean';

function RecordRow({ record, ...ticks }) {
  const facts = useId();
  return (
    <li
      className="flex gap-3 border-b border-border/60 py-2 last:border-0"
      data-testid="old-article"
    >
      <TickRecord record={record} describedBy={facts} {...ticks} />
      <div className="min-w-0 self-center" id={facts}>
        <p className="text-sm font-medium [overflow-wrap:anywhere]">{recordTitle(record)}</p>
        <p className="text-sm text-muted-foreground">{recordFacts(record)}</p>
        <p className="text-sm [overflow-wrap:anywhere]">{record.reason}</p>
      </div>
    </li>
  );
}

function Group({ group, ...ticks }) {
  const { label, meaning } = groupWords(group.id);
  const picked = (group.records || []).filter((record) =>
    ticks.removal.ticked.has(record.id)
  ).length;
  return (
    <details className="rounded-md border border-border px-3" data-testid={`old-group-${group.id}`}>
      <summary className="flex min-h-[var(--touch)] cursor-pointer items-center justify-between gap-3 py-2 text-sm font-medium">
        <span>{label}</span>
        <span className="flex items-center gap-2">
          {picked ? <span className="text-muted-foreground">{picked} selected</span> : null}
          <Badge variant="outline">{group.count}</Badge>
        </span>
      </summary>
      <p className="pb-2 text-sm text-muted-foreground">{meaning}</p>
      <TickGroup group={group} {...ticks} />
      {group.count ? (
        <ul>
          {(group.records || []).map((record, at) => (
            // An older server sends no id, and two records may share a title.
            <RecordRow key={record.id || `${at}-${record.title}`} record={record} {...ticks} />
          ))}
        </ul>
      ) : null}
    </details>
  );
}

/** Copies the summary. Where the browser refuses, it says so: the same text can be selected below. */
function CopySummary({ text }) {
  const [said, setSaid] = useState('');
  const copy = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('No clipboard');
      await navigator.clipboard.writeText(text);
      setSaid('Copied.');
    } catch {
      setSaid('This browser did not allow the copy. Open the summary below and copy it by hand.');
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" size="sm" variant="outline" onClick={copy}>
        <Copy className="mr-1 h-4 w-4" aria-hidden="true" />
        Copy the summary
      </Button>
      <span role="status" className="text-sm text-muted-foreground">
        {said}
      </span>
    </div>
  );
}

/** Whether the answer has a record that can be deleted, and when not, why. */
function DeletePart({ answer, removal }) {
  const records = answer.groups.flatMap((group) => group.records || []);
  if (answer.complete !== true) return null;
  if (!records.length && !answer.trimmed) return null;
  if (!answer.trimmed && !records.some((record) => canTick(answer, record)))
    return <p className="text-sm text-muted-foreground">{NO_DELETE_YET}</p>;
  return <DeleteBar removal={removal} />;
}

function Result({ removal }) {
  const { answer } = removal;
  const summary = summaryText(answer);
  return (
    <div className="space-y-3" data-testid="old-articles-result">
      <p
        className={`text-sm font-medium ${answer.complete ? '' : 'text-bad'}`}
        data-testid="old-articles-outcome"
      >
        {outcomeSentence(answer)}
      </p>
      <ul className="space-y-1 text-sm text-muted-foreground">
        {factLines(answer).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <div className="space-y-2">
        {answer.groups.map((group) => (
          <Group key={group.id} group={group} answer={answer} removal={removal} />
        ))}
      </div>
      <DeletePart answer={answer} removal={removal} />
      <CopySummary text={summary} />
      <details>
        <summary className="flex min-h-[var(--touch)] cursor-pointer items-center text-sm font-medium">
          Show the summary as text
        </summary>
        <Textarea
          readOnly
          rows={12}
          value={summary}
          aria-label="The summary as text"
          onFocus={(event) => event.target.select()}
        />
      </details>
    </div>
  );
}

/** Reads once for each press, and forgets the last result while it does. */
function useOldArticlesCheck() {
  const [state, setState] = useState({ busy: false, answer: null, message: '' });
  const run = useCallback(async () => {
    setState({ busy: true, answer: null, message: '' });
    try {
      const answer = await getJSON(OLD_ARTICLES_ROUTE);
      if (isUsable(answer)) setState({ busy: false, answer, message: '' });
      else
        setState({
          busy: false,
          answer: null,
          message: 'The check failed: the answer was incomplete.',
        });
    } catch (error) {
      const message = isMissingRoute(error)
        ? NOT_AVAILABLE_YET
        : `The check failed: ${refusalSentence(error)} Nothing was changed.`;
      setState({ busy: false, answer: null, message });
    }
  }, []);
  return { ...state, run };
}

function OldArticlesCardBody() {
  const { authReady } = useAuthReady();
  const { busy, answer, message, run } = useOldArticlesCheck();
  // Here and not in the result, so a check cannot start while records are being deleted.
  const removal = useOldArticlesDelete(answer);
  return (
    <Card data-testid="old-articles-card">
      <CardHeading
        icon={FileSearch}
        iconClassName="h-4 w-4 text-primary"
        title="Old article store"
        titleClassName="text-base"
        className="pb-3"
      >
        Reads the records left in the older article store and says which are copies and which are
        only there. You can then delete the ones you select.
      </CardHeading>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          The check reads each old record and looks for the same text elsewhere. It takes up to a
          minute and changes nothing. Nothing is deleted until you select records and confirm.
        </p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={run}
          disabled={busy || removal.busy || !authReady}
        >
          {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          {busy ? 'Checking' : 'Check the old store'}
        </Button>
        <div role="status" className="text-sm">
          {busy ? 'Reading the old records. This can take a minute.' : message}
          {answer ? <span className="sr-only">The check has finished.</span> : null}
        </div>
        {answer ? <Result removal={removal} /> : null}
      </CardContent>
    </Card>
  );
}

export default function OldArticlesCard() {
  const role = useAdminRole();
  // The server checks the role. An unknown role draws nothing, like the Archive card.
  if (!satisfiesRole(role, OLD_ARTICLES_ROLE)) return null;
  return <OldArticlesCardBody />;
}
