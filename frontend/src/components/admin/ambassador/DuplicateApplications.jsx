/**
 * "This program has two applications": shown above the list for each program
 * that has more than one, from before a program could have only one (owner
 * instruction 2026-12-23). The owner chooses which to keep; everything in the
 * others is copied into it (mergeApplications.js), and only when that has
 * been saved are the others deleted.
 *
 * Two things stop a merge, because either would lose something: text typed in
 * one of them and not saved, and one that was changed elsewhere since this
 * page read it.
 */
import React, { useState } from 'react';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';
import ConfirmModal from '@/components/admin/ConfirmModal';
import { ambassadorStatusInfo } from './ambassadorModel';
import { mergeApplications } from './mergeApplications';

const facts = (a) =>
  [
    ambassadorStatusInfo(a.status).label,
    `${(a.evidenceIds || []).length} evidence`,
    `${(a.files || []).length} files`,
    a.updatedAt ? `updated ${a.updatedAt.slice(0, 10)}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

/** Which one to keep, and what merging does, in the confirm dialog. */
function KeepChoice({ applications, keepId, onKeep, problem }) {
  return (
    <fieldset className="space-y-2 text-sm">
      <legend className="mb-1 font-medium">Keep this one</legend>
      {applications.map((a) => (
        <div key={a.id} className="flex items-start gap-2 rounded-md border border-border p-2">
          <input
            id={`keep-${a.id}`}
            type="radio"
            name="keep-application"
            className="mt-1"
            checked={a.id === keepId}
            onChange={() => onKeep(a.id)}
          />
          <label htmlFor={`keep-${a.id}`} className="min-w-0">
            <span className="block break-words font-medium">{a.title || 'Untitled'}</span>
            <span className="block text-xs text-muted-foreground">{facts(a)}</span>
          </label>
        </div>
      ))}
      {problem && (
        <p role="alert" className="mb-0 text-destructive">
          {problem}
        </p>
      )}
    </fieldset>
  );
}

function DuplicateNotice({ group, hub, onMerged }) {
  const { program, applications } = group;
  const { toast } = useToast();
  const [asking, setAsking] = useState(false);
  const [working, setWorking] = useState(false);
  const [keepId, setKeepId] = useState(applications[0].id);
  const keep = applications.find((a) => a.id === keepId) ?? applications[0];
  const others = applications.filter((a) => a.id !== keep.id);
  const { body, problem: tooMuch } = mergeApplications(keep, others);
  const unsaved = applications.filter((a) => hub.drafts?.read(a.id));
  const problem =
    unsaved.length > 0
      ? `Open ${unsaved.map((a) => `"${a.title || 'Untitled'}"`).join(' and ')} and save or discard the unsaved changes first.`
      : tooMuch;

  const merge = async () => {
    setWorking(true);
    if (!(await hub.writes.applicationsUnchanged(applications))) {
      setWorking(false);
      toast({
        title: 'Nothing was merged',
        description:
          'One of these applications was changed somewhere else, or could not be read again. The list is up to date now; look at them and try again.',
        variant: 'destructive',
      });
      return;
    }
    // Saved first, against the copy on screen; nothing is deleted unless it landed.
    const saved = await hub.writes.patchApplication(keep.id, body, {
      quiet: true,
      etag: keep._etag || null,
    });
    if (saved) for (const other of others) await hub.writes.deleteApplication(other.id);
    setWorking(false);
    setAsking(false);
    if (saved) onMerged(keep.id);
  };

  return (
    <div
      role="note"
      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warn-border bg-warn-soft px-3 py-2 text-sm text-warn"
    >
      <span className="min-w-0 break-words">
        <strong>{program.name}</strong> has {applications.length} applications. A program now has
        one.
      </span>
      <Button type="button" size="sm" variant="outline" onClick={() => setAsking(true)}>
        Merge into one
      </Button>
      <ConfirmModal
        open={asking}
        title={`Merge the ${program.name} applications?`}
        description="The evidence, files, links and answers of the others are added to the one you keep, and their notes, dates and history are written into its notes. The others are then deleted, which needs the publisher role."
        preview={
          <KeepChoice
            applications={applications}
            keepId={keep.id}
            onKeep={setKeepId}
            problem={problem}
          />
        }
        confirmLabel="Merge and delete the others"
        confirmDisabled={Boolean(problem)}
        busy={working}
        busyLabel="Merging…"
        onConfirm={merge}
        onCancel={() => setAsking(false)}
      />
    </div>
  );
}

/**
 * @param {object} props
 * @param {ReturnType<typeof import('./mergeApplications').duplicatePrograms>} props.groups
 * @param {object} props.hub
 * @param {(applicationId: string) => void} props.onMerged
 */
export default function DuplicateApplications({ groups, hub, onMerged }) {
  if (groups.length === 0) return null;
  return (
    <div className="space-y-2">
      {groups.map((group) => (
        <DuplicateNotice key={group.program.id} group={group} hub={hub} onMerged={onMerged} />
      ))}
    </div>
  );
}
