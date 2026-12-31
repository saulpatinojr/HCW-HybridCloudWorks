/**
 * Old article store: is anything in it worth keeping? (ADR 0064, step 3.)
 *
 * The site's articles live in one store, `content`. An older store, `blogs`,
 * still holds records nobody reads any more. Before the owner decides to
 * delete them, this card has the server read each one and say which group it
 * is in: a copy, a note, text that is only there, or empty. Reading is all it
 * does. There is no delete button here, and the server route cannot write.
 *
 * Nothing is read until the button is pressed. A check that is not complete
 * says so first and never shows a record as safe to delete.
 *
 * The route is super_admin, so below that role the card is not drawn.
 */
import React, { useCallback, useState } from 'react';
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
export const NOT_AVAILABLE_YET =
  'Not available yet. This check needs the next server deploy; the website is already up to date.';

/** The live server does not have the route: the host's own 404 or 405, which carries no code of ours. */
const isMissingRoute = (error) => (error?.status === 404 || error?.status === 405) && !error?.code;

/** An answer the card can show: it has the groups and says whether it is complete. */
const isUsable = (answer) => Array.isArray(answer?.groups) && typeof answer.complete === 'boolean';

function RecordRow({ record }) {
  return (
    <li className="border-b border-border/60 py-2 last:border-0" data-testid="old-article">
      <p className="text-sm font-medium [overflow-wrap:anywhere]">{recordTitle(record)}</p>
      <p className="text-sm text-muted-foreground">{recordFacts(record)}</p>
      <p className="text-sm [overflow-wrap:anywhere]">{record.reason}</p>
    </li>
  );
}

function Group({ group }) {
  const { label, meaning } = groupWords(group.id);
  return (
    <details className="rounded-md border border-border px-3" data-testid={`old-group-${group.id}`}>
      <summary className="flex min-h-[var(--touch)] cursor-pointer items-center justify-between gap-3 py-2 text-sm font-medium">
        <span>{label}</span>
        <Badge variant="outline">{group.count}</Badge>
      </summary>
      <p className="pb-2 text-sm text-muted-foreground">{meaning}</p>
      {group.count ? (
        <ul>
          {(group.records || []).map((record, at) => (
            // The answer carries no id, and two records may share a title.
            <RecordRow key={`${at}-${record.title}`} record={record} />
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

function Result({ answer }) {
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
          <Group key={group.id} group={group} />
        ))}
      </div>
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
        only there. It changes and deletes nothing.
      </CardHeading>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Reads each old record and looks for the same text elsewhere. It only reads: nothing is
          changed or deleted. It takes up to a minute.
        </p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={run}
          disabled={busy || !authReady}
        >
          {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          {busy ? 'Checking' : 'Check the old store'}
        </Button>
        <div role="status" className="text-sm">
          {busy ? 'Reading the old records. This can take a minute.' : message}
          {answer ? <span className="sr-only">The check has finished.</span> : null}
        </div>
        {answer ? <Result answer={answer} /> : null}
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
