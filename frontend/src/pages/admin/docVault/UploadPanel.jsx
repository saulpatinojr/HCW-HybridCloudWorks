/**
 * "Upload files": choose one or more files of any kind the vault keeps. A PDF,
 * a picture or an Office file is stored exactly as it is; a text or markdown
 * file becomes a document whose text can be read and copied. They are sent one
 * at a time, each answer appears in the list as it arrives, and a file that
 * fails does not stop the rest. A text file may open with a front-matter block (title, category, tags, link), as an
 * Obsidian note does; without one the title is its first heading or its file
 * name, and the category is the one chosen here.
 *
 * A file stored here can be picked from an Ambassador application or an
 * evidence item (shared/vault-files/VaultFilePicker.jsx).
 */
import React, { useId, useState } from 'react';
import { FileUp, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { CATEGORIES, DEFAULT_CATEGORY, MAX_BODY_BYTES, MAX_FILE_BYTES } from './docVaultModel';
import { ATTACHMENT_ACCEPT, MAX_ATTACHMENT_BYTES, formatFileSize } from './attachmentsModel';

const SELECT_CLASS =
  'h-10 w-full rounded-md border border-input bg-background px-3 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';

const TONE_CLASS = {
  ok: 'text-ok',
  skip: 'text-muted-foreground',
  bad: 'text-destructive',
};

function ResultList({ lines, summary, onDismiss }) {
  if (!lines) return null;
  return (
    <div className="space-y-2">
      <ul aria-label="Upload results" className="space-y-1 text-sm">
        {lines.map((line, index) => (
          <li key={`${index}-${line.name}`}>
            <span className="font-medium">{line.name}</span>{' '}
            <span className={TONE_CLASS[line.tone]}>{line.text}</span>
            {line.warnings.map((warning) => (
              <span key={warning} className="block text-sm text-muted-foreground">
                {warning}
              </span>
            ))}
          </li>
        ))}
      </ul>
      {summary && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium">{summary}</p>
          <Button type="button" variant="ghost" size="sm" onClick={onDismiss}>
            Dismiss
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * @param {{
 *   uploads: ReturnType<typeof import('./useDocUploads').useDocUploads>,
 *   categories?: readonly string[],
 *   startCategory?: string,
 *   onClose: () => void,
 * }} props `startCategory` is the folder the list was showing when Upload
 *   files was pressed; the pull-down starts on it, as the paste form does.
 *   Left out, or not a folder there is, it starts on "Other".
 */
export default function UploadPanel({
  uploads,
  categories = CATEGORIES,
  startCategory = '',
  onClose,
}) {
  const ids = useId();
  const fileId = `${ids}-files`;
  const categoryId = `${ids}-category`;
  const [files, setFiles] = useState([]);
  const startOn = categories.includes(startCategory) ? startCategory : DEFAULT_CATEGORY;
  const [picked, setCategory] = useState(startOn);
  // A folder can be renamed while this panel is open; the name picked is then
  // gone from the list, and the pull-down goes back to where it would start.
  const category = categories.includes(picked) ? picked : startOn;
  // A file input cannot be emptied from React except by replacing it.
  const [pickerKey, setPickerKey] = useState(0);
  const { running, progress } = uploads;

  const send = async () => {
    await uploads.uploadFiles(files, category);
    // The results list names every file, so a failed one is chosen again from there.
    setFiles([]);
    setPickerKey((key) => key + 1);
  };

  return (
    <Card aria-labelledby={`${ids}-heading`} role="region">
      <CardHeader className="pb-3">
        <CardTitle id={`${ids}-heading`} className="type-card-title flex items-center gap-2">
          <FileUp className="h-4 w-4" aria-hidden="true" /> Upload files
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          PDF, Word, Excel, PowerPoint, pictures and CSV files are stored exactly as they are. The
          same file twice is kept once.
        </p>
        <p className="text-sm text-muted-foreground">
          Text and markdown files (.md, .markdown, .txt) become documents you can read, search and
          copy from. One may open with a block between two <code>---</code> lines giving a title,
          category, tags and link; the other lines in it are not kept, and the result below says
          which. One with the same title and category as a document already here becomes its newest
          version.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1">
          <Label htmlFor={fileId}>Files (one or many)</Label>
          <input
            aria-describedby={`${fileId}-hint`}
            key={pickerKey}
            id={fileId}
            type="file"
            accept={`${ATTACHMENT_ACCEPT},.text`}
            multiple
            disabled={running}
            onChange={(event) => setFiles(Array.from(event.target.files || []))}
            className="block w-full text-sm file:mr-3 file:rounded-md file:border file:bg-background file:px-3 file:py-2 file:text-sm"
          />
          <p id={`${fileId}-hint`} className="text-sm text-muted-foreground">
            Files go in one at a time, each at most {formatFileSize(MAX_ATTACHMENT_BYTES)}; a text
            or markdown file at most {MAX_FILE_BYTES / 1024} KB (its text can be{' '}
            {MAX_BODY_BYTES / 1024} KB). A file with a problem does not stop the others.
          </p>
        </div>
        <div className="max-w-xs space-y-1">
          <Label htmlFor={categoryId}>Category for files that do not name one</Label>
          <select
            id={categoryId}
            className={SELECT_CLASS}
            value={category}
            disabled={running}
            onChange={(event) => setCategory(event.target.value)}
          >
            {categories.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            onClick={send}
            disabled={running || files.length === 0}
            className="gap-1"
          >
            <FileUp className="h-4 w-4" aria-hidden="true" />
            {files.length === 0
              ? 'Upload files'
              : `Upload ${files.length} ${files.length === 1 ? 'file' : 'files'}`}
          </Button>
          <Button type="button" variant="outline" onClick={onClose} disabled={running}>
            Close
          </Button>
        </div>

        <div aria-live="polite" className="space-y-2">
          {progress && (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Sending {progress.index} of {progress.total}: {progress.name}
            </p>
          )}
          <ResultList lines={uploads.lines} summary={uploads.summary} onDismiss={uploads.dismiss} />
        </div>
      </CardContent>
    </Card>
  );
}
