/**
 * Import one program's points from the spreadsheet it gives its members. An
 * .xlsx file is turned into text in the browser (spreadsheet.js) and shown
 * before anything is sent; a .csv file or pasted text works too. The API
 * (functions/src/lib/ambassador/points-reader.js) adds each activity once, so
 * the same sheet can be imported again whenever the program updates it: a row
 * whose points changed takes the new number.
 */
import React, { useRef, useState } from 'react';
import { Loader2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { CSV_IMPORT_MAX_CHARS } from './ambassadorModel';
import { SelectField, TextAreaField } from './Parts';
import { WORKBOOK_MAX_BYTES, WorkbookError, readWorkbook } from './spreadsheet';

const count = (list) => (Array.isArray(list) ? list.length : 0);

/** What an import did, for the message after it. */
export function pointsSummary(result) {
  const parts = [`${count(result.created)} added`, `${count(result.updated)} with new points`];
  const deleted = result.leftDeleted || 0;
  const same = count(result.existing) - count(result.updated) - deleted;
  if (same > 0) parts.push(`${same} already in`);
  if (deleted) parts.push(`${deleted} you deleted, left out`);
  if (result.busy) parts.push(`${result.busy} being changed elsewhere: import again`);
  if (result.skipped) parts.push(`${result.skipped} skipped (no date, activity or points)`);
  if (result.notInFile) {
    parts.push(
      `${result.notInFile} from an earlier sheet not in this one: check them on the Evidence tab`
    );
  }
  if (result.byHand) {
    parts.push(
      `${result.byHand} typed by hand with other wording: delete any that repeats a row of the sheet`
    );
  }
  return parts.join(' · ');
}

/** The sheets of a chosen file: a workbook's own, or the one a text file is. */
async function sheetsOf(file) {
  if (file.size > WORKBOOK_MAX_BYTES) throw new WorkbookError('The file is over 10 MB.');
  if (/\.(csv|txt)$/i.test(file.name)) return [{ name: file.name, csv: await file.text() }];
  const sheets = await readWorkbook(new Uint8Array(await file.arrayBuffer()));
  if (sheets.length === 0) throw new WorkbookError('Every sheet in that file is empty.');
  return sheets;
}

export default function PointsImportDialog({ program, onClose, onImport, importing }) {
  const fileRef = useRef(null);
  const [fileName, setFileName] = useState('');
  const [sheets, setSheets] = useState([]);
  const [chosen, setChosen] = useState('0');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const over = text.length > CSV_IMPORT_MAX_CHARS;

  const choose = async (file) => {
    if (!file) return;
    setError('');
    try {
      const read = await sheetsOf(file);
      setSheets(read);
      setChosen('0');
      setText(read[0].csv);
      setFileName(file.name);
    } catch (failure) {
      setError(
        failure instanceof WorkbookError
          ? failure.message
          : 'The file could not be read. Try again.'
      );
    }
  };

  const pickSheet = (index) => {
    setChosen(index);
    setText(sheets[Number(index)].csv);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !importing) onClose();
      }}
    >
      <DialogContent className="w-[calc(100%-2rem)] min-w-0 [&>*]:min-w-0 max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import points for {program.name}</DialogTitle>
          <DialogDescription>
            Choose the spreadsheet the program gives you. It needs a column for the date, the
            activity and the points. Import it again whenever it is updated: nothing is added twice,
            and changed points are brought up to date.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls,.csv,text/csv"
              className="hidden"
              aria-label="Choose the points spreadsheet"
              onChange={(event) => {
                choose(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => fileRef.current?.click()}
              disabled={importing}
            >
              <Upload className="mr-1 h-3.5 w-3.5" /> Choose file
            </Button>
            {fileName && <span className="text-xs text-muted-foreground">{fileName}</span>}
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {sheets.length > 1 && (
            <SelectField
              id="points-sheet"
              label="Sheet"
              value={chosen}
              onChange={pickSheet}
              options={sheets.map((sheet, index) => ({ value: String(index), label: sheet.name }))}
            />
          )}
          <TextAreaField
            id="points-text"
            label="What will be imported"
            rows={8}
            value={text}
            onChange={setText}
            placeholder="Date,Activity,Points"
            hint="Check it, or paste the rows here instead."
            error={over ? 'That is too much text for one import. Split it into parts.' : undefined}
          />
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" onClick={onClose} disabled={importing}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!text.trim() || over || importing}
            onClick={async () => {
              if (await onImport(text)) onClose();
            }}
          >
            {importing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Import points
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
