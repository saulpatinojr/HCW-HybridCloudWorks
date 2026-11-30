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
 */
import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Loader2 } from 'lucide-react';
import RecordPicker from '@/components/admin/shared/RecordPicker';
import { RECORD_LIMIT_MAX } from '@/lib/recordSources';
import { sourceLabel } from './ambassadorModel';
import { ProgramsFieldset } from './Parts';

const NO_IDS = Object.freeze([]);

export default function ImportDialog({
  sourceModule,
  programs,
  importedIds = NO_IDS,
  onClose,
  onImport,
  importing,
}) {
  const [chosen, setChosen] = useState(NO_IDS);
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
            Each chosen item becomes one evidence row with a snapshot of what the source says today.
            Items already imported are marked and cannot be imported twice.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <RecordPicker
            source={sourceModule}
            multiple
            selected={chosen}
            onChange={setChosen}
            disabledIds={importedIds}
            disabledReason="already imported"
            limit={RECORD_LIMIT_MAX}
          />
          <ProgramsFieldset programs={programs} value={programIds} onChange={setProgramIds} />
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" onClick={onClose} disabled={importing}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={chosen.length === 0 || importing}
            onClick={async () => {
              if (await onImport(chosen, programIds)) onClose();
            }}
          >
            {importing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Import {chosen.length || ''} {chosen.length === 1 ? 'item' : 'items'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
