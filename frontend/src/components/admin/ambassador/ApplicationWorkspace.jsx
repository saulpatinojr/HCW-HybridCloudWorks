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
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { useToast } from '@/components/ui/use-toast';
import ConfirmModal from '@/components/admin/ConfirmModal';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { TabLoading } from '@/components/admin/integrations/TabNotice';
import {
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
import { ATTACH_WORDS, notOnChecklist, withToggled } from './attachRecords';
import { ReadinessPanel } from './Parts';
import useReadiness from './useReadiness';
import useApplicationUpload from './useApplicationUpload';
import useDocumentScan from '@/components/admin/shared/vault-files/useDocumentScan';
import { refKey } from '@/components/admin/shared/vault-files/vaultFiles';
import { fillResponses, questionsToAsk } from './applicationScan';
import useAttachRecords from './useAttachRecords';
import StateControls from './StateControls';
import Packet, { PacketResponses } from './Packet';
import WorkspaceBody from './WorkspaceBody';

// Kept importable from here, where it was before the packet had a file of its own.
export { PacketResponses };
import { SaveRow, WorkspaceHeader } from './WorkspaceSections';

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
        // Each requirement is a named group of tick boxes, described by the
        // line that says what the requirement asks for, so a screen reader
        // says which requirement a tick box belongs to and what it means.
        const labelId = `requirement-${req.id}-label`;
        const hintId = `requirement-${req.id}-hint`;
        return (
          <div
            key={req.id}
            className="rounded-md border border-border p-3"
            role="group"
            aria-labelledby={labelId}
            aria-describedby={req.description ? hintId : undefined}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p id={labelId} className="text-sm font-medium">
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
              <p id={hintId} className="mt-1 text-xs text-muted-foreground">
                {req.description}
              </p>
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

/** The export's file name: the program, kebab-cased, and the application id. */
const exportName = (program, application) =>
  `${(program?.name || 'application').replace(/\s+/g, '-').toLowerCase()}-${application.id}.json`;

/** Why a save of the typed fields was refused, and what to do. */
const CHANGED_WORDS =
  'This application was changed in another tab or on another device, so nothing was saved. What you typed is still here: press Save details again.';

export default function ApplicationWorkspace({
  application,
  program,
  evidence,
  hub,
  onClose,
  onOpenProgram,
}) {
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
  const busy = hub.busyIds.has(application.id);
  const today = todayIso();
  const profile = isProfile(application);
  // A Submitted application is frozen: its boxes and ticks are switched off, and the API refuses a save.
  const frozen = isFrozen(application);
  // A document added under Documents is read for the written answers
  // (applicationScan.js). What it fills is typed-in text like any other:
  // unsaved until Save details is pressed.
  // What readings wrote, kept apart for each application this window has shown.
  const wroteBy = useRef({});
  const scan = useDocumentScan({
    target: 'application',
    scope: application.id,
    questions: useMemo(() => questionsToAsk(program, form.responses), [program, form.responses]),
    enabled: !frozen && !profile,
    onAnswer: (answer, entry, asked) => {
      const before = wroteBy.current[application.id] ?? {};
      const fill = (responses) =>
        fillResponses(program, responses, before, {
          answers: answer?.answers,
          from: refKey(entry.vault),
          asked,
        });
      const filled = fill(form.responses);
      wroteBy.current[application.id] = filled.wrote;
      // Written into the answers as they stand when React applies it, not as this render saw them.
      setDraft((d) => ({ ...d, form: { ...d.form, responses: fill(d.form.responses).responses } }));
      return filled.words;
    },
  });
  const files = useApplicationUpload(application, hub, { program, onAdded: scan.run });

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
    onOpenProgram,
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
        <WorkspaceBody
          application={application}
          program={program}
          profile={profile}
          frozen={frozen}
          busy={busy}
          attached={attached}
          form={form}
          set={set}
          setForm={setForm}
          files={files}
          scan={scan}
          technology={attach.technology}
          onSave={save}
          checklist={
            <ChecklistSection
              program={program}
              application={application}
              evidence={evidence}
              readiness={readiness}
              onToggle={toggleEvidence}
              busy={busy || frozen}
              attach={attach}
            />
          }
          saveRow={
            <SaveRow
              busy={busy}
              dirty={dirty}
              clashing={clashing.map(fieldLabel)}
              onSettle={(keepMine) =>
                setDraft((d) => settle(d, application, clashing, { keepMine }))
              }
              onDiscard={() => setDraft(freshDraft(application))}
            />
          }
        />
      </CardContent>

      {packet && (
        <Packet
          application={application}
          program={program}
          evidence={evidence}
          library={files.library}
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
