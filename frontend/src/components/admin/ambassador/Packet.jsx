/**
 * The application packet: the responses, the attached evidence, the
 * documents, links and notes of one application, laid out to read or print.
 * Private, like the application itself.
 */
import React from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Printer } from 'lucide-react';
import { ambassadorStatusInfo, evidenceForApplication, sourceLabel } from './ambassadorModel';
import { answerText, questionSections, responsesMap } from './applicationQuestions';
import { liveName } from '@/components/admin/shared/vault-files/vaultFiles';
import { groupByType, fileKey } from './applicationFiles';

/** Free-list responses as the packet prints them: the question id, then the answer. */
function FreeResponseList({ responses }) {
  return responses.map((r) => (
    <div key={r.questionId} className="mt-2">
      <p className="font-medium">{r.questionId}</p>
      <p className="whitespace-pre-wrap">{r.text}</p>
    </div>
  ));
}

/**
 * The packet's responses: the program's sections and questions when it has
 * them, with any answer written before the program had its question list
 * kept after them under "Other responses"; the free list otherwise.
 */
export function PacketResponses({ application, program, attached }) {
  const responses = application.responses || [];
  const questions = program?.applicationQuestions;
  if (Array.isArray(questions) && questions.length > 0) {
    const by = responsesMap(responses);
    const known = new Set(questions.map((q) => q.id));
    const leftovers = responses.filter((r) => !known.has(r.questionId));
    const evidenceById = new Map(attached.map((e) => [e.id, e]));
    return (
      <>
        {questionSections(questions).map(({ section, questions: list }) => (
          <section key={section}>
            <h3 className="type-card-title">{section}</h3>
            {list.map((question) => {
              const answer = answerText(question, by.get(question.id) || '', { evidenceById });
              return (
                <div key={question.id} className="mt-2">
                  <p className="font-medium">{question.prompt}</p>
                  <p className={`whitespace-pre-wrap${answer ? '' : ' text-muted-foreground'}`}>
                    {answer || '(not answered)'}
                  </p>
                </div>
              );
            })}
          </section>
        ))}
        {leftovers.length > 0 && (
          <section>
            <h3 className="type-card-title">Other responses</h3>
            <FreeResponseList responses={leftovers} />
          </section>
        )}
      </>
    );
  }
  return (
    <section>
      <h3 className="type-card-title">Responses</h3>
      {responses.length === 0 && <p className="text-muted-foreground">None written yet.</p>}
      <FreeResponseList responses={responses} />
    </section>
  );
}

export default function Packet({ application, program, evidence, library = null, onClose }) {
  const attached = evidenceForApplication(application, evidence);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="w-[calc(100%-2rem)] min-w-0 [&>*]:min-w-0 max-h-[90vh] overflow-y-auto sm:max-w-3xl print:max-h-none print:shadow-none">
        <DialogHeader>
          <DialogTitle>{program?.name || 'Application'} — application packet</DialogTitle>
        </DialogHeader>
        <article className="space-y-4 text-sm" aria-label="Application packet">
          <p className="text-muted-foreground">
            Status {ambassadorStatusInfo(application.status).label}
            {application.qualificationPeriod?.start || application.qualificationPeriod?.end
              ? ` · qualification period ${application.qualificationPeriod.start || '…'} to ${application.qualificationPeriod.end || '…'}`
              : ''}
          </p>
          <PacketResponses application={application} program={program} attached={attached} />
          <section>
            <h3 className="type-card-title">Evidence ({attached.length})</h3>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {attached.map((e) => (
                <li key={e.id}>
                  {e.title} — {e.date || 'undated'} · {sourceLabel(e.sourceModule)}
                  {e.url ? ` · ${e.url}` : ''}
                </li>
              ))}
            </ul>
          </section>
          {(application.files || []).length > 0 && (
            <section>
              <h3 className="type-card-title">Documents ({application.files.length})</h3>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {groupByType(application.files).flatMap(({ type, files }) =>
                  files.map((file) => (
                    <li key={fileKey(file)}>
                      {type.label}: {liveName(file, library)}
                    </li>
                  ))
                )}
              </ul>
            </section>
          )}
          {(application.links || []).length > 0 && (
            <section>
              <h3 className="type-card-title">Links</h3>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {application.links.map((l) => (
                  <li key={l.url}>
                    {l.label} — {l.url}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {application.notes && (
            <section>
              <h3 className="type-card-title">Notes</h3>
              <p className="whitespace-pre-wrap">{application.notes}</p>
            </section>
          )}
        </article>
        <div className="flex justify-end gap-2 print:hidden">
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button onClick={() => window.print()}>
            <Printer className="mr-1 h-4 w-4" /> Print
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
