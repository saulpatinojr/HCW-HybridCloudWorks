/**
 * Import evidence from Speaking, Certifications or Published content
 * (ADR 0033 §5: Speaking + Certifications → Ambassador evidence). The picker
 * lists what the source holds and marks what is already imported, so the same
 * talk is never two evidence rows; the API is idempotent on
 * (sourceModule, sourceId) besides. Chosen programs are stamped on every
 * imported row; none means "counts for every program".
 *
 * The list itself is the shared record picker
 * (components/admin/shared/RecordPicker.jsx), which searches titles and
 * filters by technology on the server. `importedIds` are the source ids of
 * the evidence the page already holds for this source (evidenceView.js
 * importedSourceIds): the picker shows those rows as already imported. The
 * page has the evidence list open behind this dialog, so no second request
 * is made to ask the server the same thing.
 *
 * Two things keep the count on the button honest:
 *
 *   - One import takes IMPORT_IDS_MAX records at most. The picker stops
 *     choosing at that number and says so, so the API is never sent a list
 *     it would refuse.
 *   - An id that was chosen and has since become "already imported" (the
 *     evidence list behind the dialog was read again) is neither counted nor
 *     sent.
 *
 * After an import the page says how many were recorded and how many were
 * skipped because they were already recorded (EvidenceTab.jsx runImport).
 *
 * The ticks, the list and the two buttons are RecordChoice.jsx, which the
 * application's "Attach from Pages" uses too; both rules above live there.
 */
import React, { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { sourceLabel } from './ambassadorModel';
import { ProgramsFieldset } from './Parts';
import { RecordChoiceActions, RecordChoiceList, useRecordChoice } from './RecordChoice';

const NO_IDS = Object.freeze([]);

export default function ImportDialog({
  sourceModule,
  programs,
  importedIds = NO_IDS,
  onClose,
  onImport,
  importing,
}) {
  // What is counted and sent: the chosen ids that are not already imported.
  const choice = useRecordChoice(importedIds);
  const [programIds, setProgramIds] = useState([]);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !importing) onClose();
      }}
    >
      <DialogContent className="w-[calc(100%-2rem)] min-w-0 [&>*]:min-w-0 max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import from {sourceLabel(sourceModule)}</DialogTitle>
          <DialogDescription>
            Each item you choose becomes one piece of evidence, with a copy of what the source says
            today. Items already imported are marked and cannot be imported twice.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <RecordChoiceList
            source={sourceModule}
            choice={choice}
            takenIds={importedIds}
            takenReason="already imported"
          />
          <ProgramsFieldset programs={programs} value={programIds} onChange={setProgramIds} />
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <RecordChoiceActions
            verb="Import"
            count={choice.pending.length}
            busy={Boolean(importing)}
            onCancel={onClose}
            onConfirm={async () => {
              if (await onImport(choice.pending, programIds)) onClose();
            }}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
