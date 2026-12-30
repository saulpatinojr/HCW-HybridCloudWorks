/**
 * Your writing guidelines: voice.md, tone.md and content-guidelines.md. See
 * which version is in use, download, edit or upload each one by itself, go
 * back to an earlier version, and see which writing tools read them. The text
 * is the owner's own and is kept on the server; the public code holds none.
 */
import React, { useRef, useState } from 'react';
import { Download, FileText, Pencil, Upload } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import CardHeading from '@/components/admin/shared/CardHeading';
import { useWritingGuidelines } from '@/hooks/useWritingGuidelines';
import { downloadText } from '@/lib/downloadText';

const Note = ({ children }) => <p className="mb-0 text-sm text-muted-foreground">{children}</p>;

const day = (iso) => new Date(iso).toLocaleDateString();
/** "Version 3, saved 12/30/2026" with the file's own version when it has one. */
const versionLine = ({ version, label, savedAt }) =>
  `Version ${version}${label ? ` (${label} in the file)` : ''}, saved ${day(savedAt)}`;

function UploadButton({ name, busy, onFile }) {
  const input = useRef(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".md,.markdown,.txt,text/markdown,text/plain"
        className="hidden"
        aria-label={`New ${name}`}
        onChange={(event) => {
          const [file] = event.target.files;
          event.target.value = '';
          if (file) onFile(file);
        }}
      />
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="gap-1"
        disabled={busy}
        onClick={() => input.current.click()}
        aria-label={`Upload ${name}`}
      >
        <Upload className="h-4 w-4" aria-hidden="true" /> Upload
      </Button>
    </>
  );
}

/** The kept versions. Another is used only after Use is pressed. */
function VersionPicker({ file, busy, onUse, onDownload }) {
  const [picked, setPicked] = useState(file.active || file.versions[0].version);
  // A version that is no longer kept cannot stay picked.
  const known = file.versions.some(({ version }) => version === picked)
    ? picked
    : file.versions[0].version;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        aria-label={`Version of ${file.name}`}
        value={known}
        onChange={(event) => setPicked(Number(event.target.value))}
        className="site-field"
      >
        {file.versions.map((one) => (
          <option key={one.version} value={one.version}>
            {versionLine(one)}
            {one.version === file.active ? ' (in use)' : ''}
          </option>
        ))}
      </select>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="gap-1"
        onClick={() => onDownload(known)}
        aria-label={`Download ${file.name} version ${known}`}
      >
        <Download className="h-4 w-4" aria-hidden="true" /> Download
      </Button>
      {known !== file.active && (
        <Button type="button" size="sm" disabled={busy} onClick={() => onUse(known)}>
          Use version {known}
        </Button>
      )}
    </div>
  );
}

/**
 * The file's text in a box. Saving keeps a new version and uses it at once. It
 * saves over the version it was opened on, so a change made elsewhere since
 * then is refused by the server and the words here stay.
 */
function Editor({ file: current, busy, onSave, onClose }) {
  const [file] = useState(current);
  const [text, setText] = useState(file.text);
  return (
    <div className="space-y-2">
      <Textarea
        aria-label={`Text of ${file.name}`}
        value={text}
        onChange={(event) => setText(event.target.value)}
        rows={20}
        className="font-mono text-sm"
      />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          disabled={busy || !text.trim() || text === file.text}
          onClick={async () => (await onSave(file, text)) && onClose()}
        >
          {busy ? 'Saving…' : 'Save as a new version'}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  );
}

function GuidelineRow({ file, tools }) {
  const [editing, setEditing] = useState(false);
  // An open editor holds unsaved words, so nothing else changes the file under it.
  const busy = tools.busy || editing;
  const download = async (version) => {
    const text = await tools.textOf(file, version);
    if (text !== null) downloadText(text, file.name, 'text/markdown');
  };
  return (
    <li className="space-y-3 rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="type-card-title mb-0">{file.name}</h3>
        <Badge variant={file.active ? 'default' : 'secondary'}>
          {file.active ? `Version ${file.active} in use` : 'Not in use'}
        </Badge>
      </div>
      <Note>{file.purpose}</Note>
      {file.versions.length > 0 && (
        <VersionPicker
          key={file.active}
          file={file}
          busy={busy}
          onUse={(version) => tools.use(file, version)}
          onDownload={download}
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="gap-1"
          disabled={busy}
          onClick={() => setEditing(true)}
          aria-label={`${file.active ? 'Read or edit' : 'Write'} ${file.name}`}
        >
          <Pencil className="h-4 w-4" aria-hidden="true" />
          {file.active ? 'Read or edit' : 'Write it here'}
        </Button>
        <UploadButton
          name={file.name}
          busy={busy}
          onFile={(picked) => tools.upload(file, picked)}
        />
        {file.active > 0 && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => tools.stop(file)}
            aria-label={`Stop using ${file.name}`}
          >
            Stop using
          </Button>
        )}
      </div>
      {editing && (
        <Editor
          file={file}
          busy={tools.busy}
          onSave={tools.save}
          onClose={() => setEditing(false)}
        />
      )}
    </li>
  );
}

function ReaderList({ title, readers }) {
  return (
    <div className="space-y-1">
      <h4 className="mb-0 text-sm font-medium">{title}</h4>
      <ul className="list-disc space-y-1 pl-4 text-sm text-muted-foreground">
        {readers.map(({ id, label, why }) => (
          <li key={id}>
            {label}
            {why ? `. ${why}` : ''}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Body({ tools }) {
  const { files, readers, needsDeploy, error } = tools;
  if (needsDeploy) return <Note>This works after the next server deploy.</Note>;
  return (
    <>
      {error && (
        <p role="alert" className="mb-0 text-sm text-destructive">
          {error}
        </p>
      )}
      {!files.length && !error && <Note>Reading your guidelines…</Note>}
      {files.length > 0 && (
        <>
          <ul className="grid list-none grid-cols-1 gap-4 p-0">
            {files.map((file) => (
              <GuidelineRow key={file.id} file={file} tools={tools} />
            ))}
          </ul>
          <details className="rounded-lg border border-border p-4">
            <summary className="cursor-pointer text-sm font-medium">
              Which writing tools read them
            </summary>
            <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-2">
              <ReaderList title="Read them" readers={readers.filter(({ reads }) => reads)} />
              <ReaderList title="Do not, and why" readers={readers.filter(({ reads }) => !reads)} />
            </div>
          </details>
        </>
      )}
    </>
  );
}

export default function WritingGuidelinesCard() {
  const tools = useWritingGuidelines();
  return (
    <Card>
      <CardHeading icon={FileText} title="Your writing guidelines">
        Three files that say how everything you publish should sound. A file you save or upload is
        used within a minute, and earlier versions stay so you can go back. Only people signed in to
        this admin, and the AI tools listed below, can read them.
      </CardHeading>
      <CardContent className="space-y-4">
        <Body tools={tools} />
      </CardContent>
    </Card>
  );
}
