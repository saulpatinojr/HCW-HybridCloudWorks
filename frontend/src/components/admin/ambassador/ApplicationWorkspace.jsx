/**
 * The application window (ADR 0033 §4): the one application a program has,
 * with everything it needs in five sections, one on screen at a time:
 *
 *   Evidence         the requirement checklist and what is attached to each
 *   Documents        agreements, certificates, invoices and pictures, kept in
 *                    the Doc Vault and pointed at from here; links; the badge
 *   Responses        the written answers, with character counts
 *   Dates and notes  the title, every dated field, notes and feedback
 *   History          every status move
 *
 * The status, the print-friendly packet and the JSON export are above them.
 *
 * Attaching evidence, adding a file and changing the status save at once.
 * What is typed (answers, links, dates, notes) is one form across the
 * sections: moving between them keeps it, the Save row stays in view, and
 * leaving for another tab of the page keeps it too (useUnsavedApplications.js).
 * A status change is checked against the API's transition table and appended
 * to `history[]`. The record is private and is never published anywhere.
 *
 * The panels are WorkspaceSections.jsx; the papers are useApplicationUpload.js
 * and FileShelf.jsx.
 *
 * Two places offer what other Pages already hold instead of having it
 * retyped (#1951). "Attach from Pages" on the checklist attaches talks,
 * certifications and published pieces as evidence (AttachRecordsButton.jsx:
 * a reference is kept, never a copy). The Links list has a Pick button that
 * fills a link row from the same three Pages (linkRows.js: the address, and
 * the title as its label). Both start their technology filter on the first
 * of the program's technologies that the chosen source names
 * (programTechnology.js), and on "All technologies" when it names none.
 *
 * The attach itself is useAttachRecords.js. An attached row that no
 * requirement lists is shown under the checklist as "Also attached"
 * (AlsoAttached.jsx), with a tick, so it can always be seen and detached.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/use-toast';
import { Printer } from 'lucide-react';
import ConfirmModal from '@/components/admin/ConfirmModal';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { TabLoading } from '@/components/admin/integrations/TabNotice';
import {
  ambassadorStatusInfo,
  applicationExport,
  downloadJson,
  evidenceCountsToward,
  readinessUnit,
  evidenceForApplication,
  evidenceRelevant,
  isFrozen,
  isProfile,
  sourceLabel,
  readinessPeriodFor,
  todayIso,
} from './ambassadorModel';
import { answerText, questionSections, responsesMap } from './applicationQuestions';
import AlsoAttached from './AlsoAttached';
import AttachRecordsButton from './AttachRecordsButton';
import {
  afterSave,
  conflicts,
  fieldLabel,
  followStored,
  freshDraft,
  settle,
  touched,
  workspacePayload,
} from './applicationForm';
import { groupByType, fileKey } from './applicationFiles';
import { ATTACH_WORDS, notOnChecklist, withToggled } from './attachRecords';
import { ReadinessPanel } from './Parts';
import useReadiness from './useReadiness';
import useApplicationUpload from './useApplicationUpload';
import useAttachRecords from './useAttachRecords';
import StateControls, { PastCycles } from './StateControls';
import {
  DatesSection,
  FilesSection,
  HistorySection,
  NotesSection,
  ResponsesSection,
  SaveRow,
  WorkspaceHeader,
} from './WorkspaceSections';

function RequirementChecklist({ program, application, evidence, readiness, onToggle, busy }) {
  const attached = new Set(application.evidenceIds || []);
  const relevant = evidence.filter((e) => evidenceRelevant(e, program.id, program.parentProgramId));
  // A hand-entered row not filed under a requirement is listed under none, as readiness counts it.
  const unit = readinessUnit(program);
  return (
    <div className="space-y-4">
      {(program.requirements || []).map((req) => {
        const row = readiness?.requirements?.find((r) => r.id === req.id);
        const candidates = relevant.filter((e) => evidenceCountsToward(e, req, unit));
        return (
          <div key={req.id} className="rounded-md border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">
                {req.label}{' '}
                <span className="text-xs text-muted-foreground">
                  · from {req.evidenceTypes.map(sourceLabel).join(', ') || 'any source'}, at least{' '}
                  {req.minCount}
                </span>
              </p>
              {row && (
                <StatusBadge
                  size="xs"
                  status={{
                    id: row.met ? 'met' : 'open',
                    label: row.met
                      ? `Met · evidence ${row.count} of ${row.minCount}`
                      : `Open · evidence ${row.count} of ${row.minCount}`,
                    tone: row.met ? 'ok' : 'warn',
                    help: req.description,
                  }}
                />
              )}
            </div>
            {req.description && (
              <p className="mt-1 text-xs text-muted-foreground">{req.description}</p>
            )}
            {candidates.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">
                No evidence of these types yet. Import or add some on the Evidence tab.
              </p>
            ) : (
              <ul className="mt-2 space-y-1">
                {candidates.map((item) => (
                  <li key={item.id} className="flex items-center gap-2 text-sm">
                    <input
                      id={`attach-${req.id}-${item.id}`}
                      type="checkbox"
                      checked={attached.has(item.id)}
                      disabled={busy}
                      onChange={() => onToggle(item.id)}
                    />
                    <label htmlFor={`attach-${req.id}-${item.id}`}>
                      {item.title}{' '}
                      <span className="text-xs text-muted-foreground">
                        · {item.date || 'undated'} · {sourceLabel(item.sourceModule)}
                        {item.verificationStatus === 'verified' ? ' · verified' : ''}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
      {(program.requirements || []).length === 0 && (
        <p className="text-sm text-muted-foreground">
          This program has no requirements yet; add them on Settings to get a checklist.
        </p>
      )}
      <AlsoAttached
        rows={notOnChecklist(application, program, evidence)}
        onToggle={onToggle}
        busy={busy}
      />
    </div>
  );
}

/**
 * The readiness summary and the requirement checklist, or the note that the
 * program is gone. `attach` is what "Attach from Pages" needs: whether an
 * attach is under way, the technologies its filter may start on, and the
 * function that attaches the records chosen.
 */
function ChecklistSection({ program, application, evidence, readiness, onToggle, busy, attach }) {
  return (
    <section aria-labelledby="workspace-checklist">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 id="workspace-checklist" className="text-sm font-semibold">
          Requirement checklist
        </h3>
        {program && (
          <AttachRecordsButton
            application={application}
            evidence={evidence}
            programName={program.name}
            technology={attach.technology}
            busy={attach.busy}
            onAttach={attach.onAttach}
          />
        )}
      </div>
      {readiness.loading && <TabLoading>Computing readiness…</TabLoading>}
      {readiness.loaded && <ReadinessPanel readiness={readiness.data} compact />}
      <div className="mt-3">
        {program ? (
          <RequirementChecklist
            program={program}
            application={application}
            evidence={evidence}
            readiness={readiness.data}
            onToggle={onToggle}
            busy={busy}
          />
        ) : (
          <p className="text-sm text-destructive">
            This application names a program that no longer exists.
          </p>
        )}
      </div>
    </section>
  );
}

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
            <h3 className="font-semibold">{section}</h3>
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
            <h3 className="font-semibold">Other responses</h3>
            <FreeResponseList responses={leftovers} />
          </section>
        )}
      </>
    );
  }
  return (
    <section>
      <h3 className="font-semibold">Responses</h3>
      {responses.length === 0 && <p className="text-muted-foreground">None written yet.</p>}
      <FreeResponseList responses={responses} />
    </section>
  );
}

function Packet({ application, program, evidence, onClose }) {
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
            <h3 className="font-semibold">Evidence ({attached.length})</h3>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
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
              <h3 className="font-semibold">Documents ({application.files.length})</h3>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {groupByType(application.files).flatMap(({ type, files }) =>
                  files.map((file) => (
                    <li key={fileKey(file)}>
                      {type.label}: {file.name}
                    </li>
                  ))
                )}
              </ul>
            </section>
          )}
          {(application.links || []).length > 0 && (
            <section>
              <h3 className="font-semibold">Links</h3>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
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
              <h3 className="font-semibold">Notes</h3>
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

/** The export's file name: the program, kebab-cased, and the application id. */
const exportName = (program, application) =>
  `${(program?.name || 'application').replace(/\s+/g, '-').toLowerCase()}-${application.id}.json`;

/** Why a save of the typed fields was refused, and what to do. */
const CHANGED_WORDS =
  'This application was changed in another tab or on another device, so nothing was saved. What you typed is still here: press Save details again.';

/** A section: always there, so nothing typed or opened in it is lost, and hidden unless chosen. */
function Section({ id, children }) {
  return (
    <TabsContent value={id} forceMount className="mt-4 data-[state=inactive]:hidden">
      {children}
    </TabsContent>
  );
}

const withCount = (label, count) => (count ? `${label} (${count})` : label);

/**
 * The sections, each with what it holds counted beside its name. A profile
 * repository has no evidence checklist and no responses: it is not an
 * application to submit, only the program's dates, documents and history.
 */
function sectionList({ application, attached, form, program, profile }) {
  const answered = form.responses.filter((r) => r.questionId.trim() && r.text.trim()).length;
  const asked = program?.applicationQuestions?.length || 0;
  const past = (application.pastCycles || []).length;
  return [
    ...(profile ? [] : [['evidence', withCount('Evidence', attached.length)]]),
    ['documents', withCount('Documents', (application.files || []).length)],
    ...(profile
      ? []
      : [['responses', withCount('Responses', asked ? `${answered} of ${asked}` : answered)]]),
    ['dates', 'Dates and notes'],
    ['history', 'History'],
    ...(profile || past ? [['past', withCount('Past applications', past)]] : []),
  ];
}

export default function ApplicationWorkspace({ application, program, evidence, hub, onClose }) {
  const { toast } = useToast();
  const startingDraft = () =>
    followStored(hub.drafts?.read(application.id) ?? freshDraft(application), application);
  const [draft, setDraft] = useState(startingDraft);
  const { form } = draft;
  const [formFor, setFormFor] = useState(application.id);
  const [packet, setPacket] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Read again whenever the evidence list has been: "Attach from Pages" can
  // record a new row, and the summary above the checklist must not be from before it.
  const readiness = useReadiness(program?.id, readinessPeriodFor(program, application), {
    enabled: Boolean(program),
    refreshKey: hub.evidence?.loadedAt,
  });
  const files = useApplicationUpload(application, hub, { program });
  const busy = hub.busyIds.has(application.id);
  const today = todayIso();
  const profile = isProfile(application);
  // A Submitted application is frozen: its boxes and ticks are switched off, and the API refuses a save.
  const frozen = isFrozen(application);

  // A different application selected: the form follows it (adjusted during render, React's rule for prop-driven state).
  if (formFor !== application.id) {
    setFormFor(application.id);
    setDraft(startingDraft());
  } else {
    // The stored copy changed: boxes nobody touched here follow it.
    const followed = followStored(draft, application);
    if (followed !== draft) setDraft(followed);
  }

  const setForm = (change) => setDraft((d) => ({ ...d, form: change(d.form) }));
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const attached = useMemo(
    () => evidenceForApplication(application, evidence),
    [application, evidence]
  );
  const dirty = useMemo(() => touched(draft).length > 0, [draft]);
  const clashing = useMemo(() => conflicts(draft, application), [draft, application]);

  // Kept by the page while it differs from what is stored, dropped once saved.
  const keepDraft = hub.drafts?.keep;
  useEffect(() => {
    keepDraft?.(application.id, dirty ? draft : null);
  }, [keepDraft, application.id, dirty, draft]);

  const patch = (body, options) => hub.writes.patchApplication(application.id, body, options);

  const save = async (event) => {
    event?.preventDefault?.();
    const keys = touched(draft);
    if (keys.length === 0 || clashing.length > 0) return false;
    // Only what was touched is sent, and the save names the copy on screen: one
    // stored since is refused, read again, and shown as a conflict if it is one.
    const payload = workspacePayload(form);
    const body = Object.fromEntries(keys.map((key) => [key, payload[key]]));
    const saved = Boolean(
      await patch(body, { etag: application._etag || null, changedWords: CHANGED_WORDS })
    );
    if (saved) setDraft((d) => afterSave(d, form, keys));
    return saved;
  };

  // A move, or a new application in this record. The form then follows what is stored:
  // a new application clears the boxes, so nothing typed before is kept over it.
  const changeStatus = async (body) => {
    const saved = await patch(body);
    if (saved && body.newCycle) setDraft(freshDraft(saved));
    return Boolean(saved);
  };

  // A tick attaches a row and an untick detaches it. A tick that would pass
  // the most an application keeps attached is refused here, with the reason.
  // The save names the version of the application it was made from, so a
  // tick in a tab holding an older copy cannot drop what another tab
  // attached since (#1983).
  const toggleEvidence = async (evidenceId) => {
    const next = withToggled(application, evidenceId);
    const etag = application._etag || null;
    if (next) await patch({ evidenceIds: next }, { quiet: true, etag });
    else {
      toast({
        title: ATTACH_WORDS.notRecorded,
        description: ATTACH_WORDS.full,
        variant: 'destructive',
      });
    }
  };

  const attach = useAttachRecords({ application, program, hub, toast });

  const exportJson = () => {
    const ok = downloadJson(
      exportName(program, application),
      applicationExport(application, program, evidence)
    );
    toast(
      ok
        ? { title: 'Export downloaded' }
        : { title: 'Export is not available in this browser', variant: 'destructive' }
    );
  };

  const headerActions = {
    onPacket: () => setPacket(true),
    onExport: exportJson,
    onDelete: () => setConfirmDelete(true),
    onClose,
  };

  return (
    <Card className="border-2 border-primary/30" data-testid="application-workspace">
      <WorkspaceHeader
        application={application}
        program={program}
        today={today}
        busy={busy}
        actions={headerActions}
      >
        <StateControls
          application={application}
          program={program}
          busy={busy}
          dirty={dirty}
          onSave={changeStatus}
        />
      </WorkspaceHeader>
      <CardContent>
        {/* Keyed by mode: when the record becomes a profile repository (or an
            application again) the sections change, and the first one opens. */}
        <Tabs
          key={profile ? 'profile' : 'application'}
          defaultValue={profile ? 'documents' : 'evidence'}
        >
          <TabsList
            aria-label="Application sections"
            className="flex h-auto w-full flex-wrap justify-start"
          >
            {sectionList({ application, attached, form, program, profile }).map(([id, label]) => (
              <TabsTrigger key={id} value={id}>
                {label}
              </TabsTrigger>
            ))}
          </TabsList>

          {!profile && (
            <Section id="evidence">
              <fieldset disabled={frozen} className="m-0 min-w-0 border-0 p-0">
                <ChecklistSection
                  program={program}
                  application={application}
                  evidence={evidence}
                  readiness={readiness}
                  onToggle={toggleEvidence}
                  busy={busy || frozen}
                  attach={attach}
                />
              </fieldset>
            </Section>
          )}

          <form onSubmit={save} aria-label={profile ? 'Profile details' : 'Application details'}>
            {/* Frozen: the boxes are switched off section by section, so a
                stored document can still be viewed and downloaded, and a
                kept draft can still be discarded. */}
            <>
              <Section id="documents">
                <FilesSection
                  application={application}
                  files={files}
                  form={form}
                  set={set}
                  busy={busy || frozen}
                  technology={attach.technology}
                />
              </Section>
              {!profile && (
                <Section id="responses">
                  <fieldset disabled={frozen} className="m-0 min-w-0 border-0 p-0">
                    <ResponsesSection
                      responses={form.responses}
                      onChange={set('responses')}
                      program={program}
                      evidence={attached}
                      title={
                        program
                          ? `${program.name} — ${form.title || application.title}`
                          : form.title
                      }
                    />
                  </fieldset>
                </Section>
              )}
              <Section id="dates">
                <fieldset disabled={frozen} className="m-0 min-w-0 border-0 p-0">
                  <div className="space-y-6">
                    <DatesSection form={form} set={set} setForm={setForm} />
                    <NotesSection form={form} set={set} />
                  </div>
                </fieldset>
              </Section>
              <Section id="history">
                <HistorySection history={application.history} />
              </Section>
              <Section id="past">
                <PastCycles cycles={application.pastCycles} />
              </Section>
              <SaveRow
                busy={busy}
                dirty={dirty}
                clashing={clashing.map(fieldLabel)}
                onSettle={(keepMine) =>
                  setDraft((d) => settle(d, application, clashing, { keepMine }))
                }
                onDiscard={() => setDraft(freshDraft(application))}
              />
            </>
          </form>
        </Tabs>
      </CardContent>

      {packet && (
        <Packet
          application={application}
          program={program}
          evidence={evidence}
          onClose={() => setPacket(false)}
        />
      )}
      <ConfirmModal
        open={confirmDelete}
        title="Delete this application?"
        description="It is kept in the store with a deletion stamp and disappears from every list. Its documents stay in the Doc Vault. Deleting needs the publisher role."
        confirmLabel="Delete"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          setConfirmDelete(false);
          if (await hub.writes.deleteApplication(application.id)) {
            hub.drafts?.keep(application.id, null);
            onClose();
          }
        }}
      />
    </Card>
  );
}
