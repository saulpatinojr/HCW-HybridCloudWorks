import React, { useId, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import { brainApi } from '@/lib/brainApi';
import ErrorNote from './ErrorNote';

function AskContext({ context, unsaved }) {
  return (
    <>
      {context && (
        <p className="mt-2 break-words text-sm font-medium">Starting with: {context.title}</p>
      )}
      {!context && (
        <p className="mt-2 text-sm font-medium">
          Searching across your workspace. Open an idea in Library first to develop that specific
          idea.
        </p>
      )}
      {unsaved && (
        <p role="status" className="mt-2 text-sm">
          Save this note before using it as the assistant&apos;s starting point.
        </p>
      )}
    </>
  );
}
export default function AskPanel({ enabled, onSaveNote, context }) {
  const [question, setQuestion] = useState('');
  const [mode, setMode] = useState('question');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState(null);
  const [error, setError] = useState('');
  // The question box names the line that says where its text goes.
  const whereHintId = `${useId()}-hint`;
  const unsavedContext = context?.version === 0;
  async function ask(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setAnswer(null);
    try {
      setAnswer(await brainApi.ask(question, mode, context?.id));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  const snapshot = () => ({
    title: question.slice(0, 300),
    body: [
      '## Source-backed answer',
      ...answer.claims.map((c) => `${c.text} (${c.sourceIds.join(', ')})`),
      '## Suggestions',
      ...answer.suggestions.map((c) => c.text),
      '## Sources',
      ...answer.sources.map(
        (s) =>
          `- [${s.citation}: ${s.title.replace(/[\[\]]/g, '')}](/admin/second-brain?item=${encodeURIComponent(s.id)})`
      ),
    ].join('\n\n'),
    links: answer.sources.map((s) => s.id),
  });
  return (
    <div className="space-y-4">
      <div>
        <SectionHeading as="h2" title="Ask my brain" className="text-xl">
          Develop ideas using your own notes and creator content.
        </SectionHeading>
        <AskContext context={context} unsaved={unsavedContext} />
        {/* Where your text goes stays in view (#1951). */}
        <p id={whereHintId} className="mb-0 mt-2 text-sm text-muted-foreground">
          Relevant excerpts go to your configured Foundry model only when you ask.
        </p>
      </div>
      {!enabled && (
        <p role="status" className="rounded-xl border p-4 text-sm">
          AI is not enabled for this workspace. Notes, search, and your map remain available.
        </p>
      )}
      <form onSubmit={ask} className="space-y-3">
        <label className="block text-sm">
          Action
          <select
            className="ml-3 rounded-md border border-input bg-background p-2"
            value={mode}
            onChange={(e) => setMode(e.target.value)}
          >
            {[
              ['question', 'Answer a question'],
              ['summary', 'Summarize'],
              ['outline', 'Develop an outline'],
              ['connections', 'Find connections'],
              ['repurpose', 'Plan a new format'],
              ['gaps', 'Find gaps in my content'],
            ].map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          Your question
          <textarea
            className="mt-1 min-h-28 w-full rounded-lg border border-input bg-background p-3"
            maxLength={2000}
            aria-describedby={whereHintId}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Using my existing material, outline the next article in this series and show what research is missing."
          />
        </label>
        <Button disabled={!enabled || busy || !question.trim() || unsavedContext} type="submit">
          {busy ? 'Reading your sources…' : 'Ask my brain'}
        </Button>
      </form>
      {error && <ErrorNote>{error}</ErrorNote>}
      {answer && (
        <div aria-live="polite" className="space-y-4 rounded-xl border p-4">
          {answer.insufficientEvidence && (
            <p>
              {answer.needsContext
                ? 'Choose an idea from Library, or name the subject in your question. A generic request does not identify which material to use.'
                : 'I could not find enough evidence in the retrieved material. Try a topic name, narrower question, or index your latest content.'}
            </p>
          )}
          {answer.partialRetrieval && (
            <p className="text-sm text-muted-foreground">
              This answer uses a bounded set of matching material, rather than an exhaustive review.
            </p>
          )}
          {answer.indexing?.status !== 'complete' && (
            <p className="text-sm text-muted-foreground">
              Indexing is incomplete. Some content may be missing.
            </p>
          )}
          {Boolean(answer.claims.length) && (
            <div>
              <h3 className="font-semibold">From your sources</h3>
              {answer.claims.map((claim, i) => (
                <p key={i} className="mt-3 whitespace-pre-wrap text-sm">
                  {claim.text}{' '}
                  <span className="text-muted-foreground">[{claim.sourceIds.join(', ')}]</span>
                </p>
              ))}
            </div>
          )}
          {Boolean(answer.suggestions.length) && (
            <div>
              <h3 className="font-semibold">Suggestions to explore</h3>
              {answer.suggestions.map((s, i) => (
                <p key={i} className="mt-3 whitespace-pre-wrap text-sm">
                  {s.text}
                </p>
              ))}
            </div>
          )}
          <div>
            <h3 className="font-semibold">Sources</h3>
            <ul className="mt-2 space-y-2">
              {answer.sources.map((source) => (
                <li className="text-sm" key={source.citation}>
                  <Link className="underline" to={source.href}>
                    {source.citation}: {source.title}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          {Boolean(answer.usage.length) && (
            <p className="text-xs text-muted-foreground">
              Usage:{' '}
              {answer.usage
                .map(
                  (u) =>
                    `${u.model || u.provider}: ${u.promptTokens || 0} input / ${u.completionTokens || 0} output tokens${typeof u.costUsd === 'number' ? ` · $${u.costUsd}` : ''}`
                )
                .join('; ')}
              . Provider billing remains authoritative.
            </p>
          )}
          {(answer.claims.length > 0 || answer.suggestions.length > 0) && (
            <Button variant="outline" onClick={() => onSaveNote(snapshot())}>
              Review as a new note
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
