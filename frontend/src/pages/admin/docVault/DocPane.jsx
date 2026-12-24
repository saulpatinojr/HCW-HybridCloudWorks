/**
 * What /admin/doc-vault shows in place of its list: whichever one thing the
 * owner is doing. The form wins over everything (typed text is never hidden
 * behind another panel), then the upload panel, then the open document. With
 * none of them, the kind is 'empty' and the page shows the list.
 */
import React from 'react';
import { Loader2 } from 'lucide-react';
import DocForm from './DocForm';
import DocViewer from './DocViewer';
import UploadPanel from './UploadPanel';
import { useFileNotes } from './useFileNotes';

/** Which of the five things the column shows. */
export function paneKind({ formMode, pane, opening, hasDocument }) {
  if (formMode) return 'form';
  if (pane === 'upload') return 'upload';
  if (opening) return 'opening';
  return hasDocument ? 'document' : 'empty';
}

/**
 * The form with "Write notes with AI" joined to it. The button is offered
 * only while editing a document that is a stored file: that is the form
 * whose text box is the file's Notes, and such a document always has a file
 * to read.
 */
function FormWithNotes({ editor, documentId, ...rest }) {
  const readable = editor.mode === 'edit' && editor.form.fileRecord ? documentId : null;
  const { change } = editor;
  const notes = useFileNotes({
    documentId: readable ?? null,
    body: editor.form.body,
    onBody: (text) => change('body', text),
  });
  return (
    <DocForm
      mode={editor.mode}
      form={editor.form}
      onChange={editor.change}
      onCancel={editor.cancel}
      dirty={editor.dirty}
      problem={editor.problem}
      notes={notes}
      {...rest}
    />
  );
}

/**
 * @param {{
 *   kind: ReturnType<typeof paneKind>,
 *   editor: ReturnType<typeof import('./useDocForm').useDocForm>,
 *   vault: ReturnType<typeof import('./useDocVault').useDocVault>,
 *   uploads: ReturnType<typeof import('./useDocUploads').useDocUploads>,
 *   categories: readonly string[],
 *   startCategory?: string,
 *   onSubmit: () => void,
 *   onCloseUpload: () => void,
 *   onAsk: (question: { name: string, version?: number }) => void,
 *   toast?: (message: object) => void,
 * }} props
 */
export default function DocPane({
  kind,
  editor,
  vault,
  uploads,
  categories,
  startCategory,
  onSubmit,
  onCloseUpload,
  onAsk,
  toast,
}) {
  const { current } = vault;
  if (kind === 'form') {
    return (
      <FormWithNotes
        // A form for another document starts with nothing suggested.
        key={`${editor.mode}:${current?.document?.id ?? ''}`}
        editor={editor}
        documentId={current?.document?.id ?? null}
        onSubmit={onSubmit}
        busy={vault.busy === 'save'}
        categories={editor.categories}
      />
    );
  }
  if (kind === 'upload') {
    return (
      <UploadPanel
        uploads={uploads}
        categories={categories}
        startCategory={startCategory}
        onClose={onCloseUpload}
      />
    );
  }
  if (kind === 'opening') {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Opening…
      </p>
    );
  }
  if (kind === 'document') {
    return (
      <DocViewer
        doc={current.document}
        versions={current.versions}
        preview={vault.preview}
        busy={vault.busy}
        onEdit={() => editor.startEdit(current.document)}
        onTrash={() => onAsk({ name: 'trash' })}
        onPutBack={() => vault.putBack()}
        onDeleteForever={() => onAsk({ name: 'forever' })}
        onViewVersion={(version) =>
          version === null ? vault.closePreview() : vault.viewVersion(version)
        }
        onRestoreVersion={(version) => onAsk({ name: 'restore', version })}
        toast={toast}
      />
    );
  }
  // 'empty': nothing is open, and the page shows the list in this place.
  return null;
}
