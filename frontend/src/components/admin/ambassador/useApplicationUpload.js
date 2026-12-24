/**
 * The papers of an application (ADR 0033 §4; the Doc Vault since 2026-12-23).
 * A new file goes into the vault, tagged with the program's name, and the
 * application keeps a reference to it with what it is (agreement, certificate
 * and so on). useFileShelf.js does the picking, uploading and reading; this
 * file saves the result on the application.
 *
 * THE WAY BEFORE THE VAULT is still here, for a live server without the
 * vault's file routes and for an admin whose role may not open the vault: the
 * file is stored in the private `speakerevents` container under
 * `ambassador/{id}/`, and the entry holds `{ container, path }`. Entries
 * stored that way stay where they are and keep working.
 */
import { useEffect, useRef } from 'react';
import { postJSON } from '@/lib/api';
import { useToast } from '@/components/ui/use-toast';
import { fileToBase64 } from '@/pages/admin/docVault/attachmentsModel';
import { fileKey, withFiles } from './applicationFiles';
import useFileShelf from './useFileShelf';

const PRIVATE_CONTAINER = 'speakerevents';

/** The types the older route takes into a private container (admin-uploads.js). */
const PRIVATE_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/csv',
  'text/plain',
  'text/markdown',
];
const isUploadable = (file) =>
  Boolean(file?.type) && (file.type.startsWith('image/') || PRIVATE_TYPES.includes(file.type));

/** The blob path for an upload: under the application, stamped, with a safe name. */
function uploadPath(applicationId, file) {
  const ext = (file.name.split('.').pop() || 'png').toLowerCase();
  const safeName = file.name.replace(/[^A-Za-z0-9._-]+/g, '-');
  return `ambassador/${applicationId}/${Date.now()}-${safeName.replace(/\.[^.]+$/, '')}.${ext}`;
}

/** Store one file the way before the vault; resolves to the entry to keep. */
async function storePrivately(applicationId, file) {
  if (!isUploadable(file)) {
    throw new Error('Images, PDF, Word, Excel, PowerPoint, CSV and text files only.');
  }
  const result = await postJSON(`cms/uploads/${PRIVATE_CONTAINER}`, {
    path: uploadPath(applicationId, file),
    contentType: file.type,
    dataBase64: await fileToBase64(file),
  });
  // A private container answers no URL; the reference is what is kept,
  // and the editor-guarded download route serves it (review on #873).
  return {
    name: file.name,
    url: result.url || null,
    container: result.container || PRIVATE_CONTAINER,
    path: result.path,
    bytes: file.size,
    uploadedAt: new Date().toISOString(),
  };
}

export default function useApplicationUpload(
  application,
  hub,
  { program = null, onAdded = null } = {}
) {
  const { toast } = useToast();
  // The newest stored copy: an upload takes a while, and the list it adds to
  // must be the one held when it ends, not when it began.
  const latest = useRef(application);
  useEffect(() => {
    latest.current = application;
  });

  /**
   * Save a change to the files. It names the copy it was made from, so a
   * change from a tab holding an older one is refused, not lost.
   */
  const save = async (change) => {
    const { id, files = [], _etag: etag = null } = latest.current;
    return hub.writes.patchApplication(id, change(files), { quiet: true, etag });
  };

  const shelf = useFileShelf({
    files: application.files || [],
    tags: program ? [program.name] : [],
    onAdd: async (entries) =>
      Boolean(await save((files) => ({ files: withFiles(files, entries) }))),
    onAdded,
    storeOtherwise: (file) => storePrivately(application.id, file),
  });

  const removeFile = (key) =>
    save((files) => {
      const { images = [] } = latest.current;
      return {
        files: files.filter((file) => fileKey(file) !== key),
        // Uploads before 2026-12-23 kept a picture in this second list too.
        ...(images.length > 0 ? { images: images.filter((file) => fileKey(file) !== key) } : {}),
      };
    });

  const setType = async (key, documentType) => {
    const saved = await save((files) => ({
      files: files.map((file) => (fileKey(file) === key ? { ...file, documentType } : file)),
    }));
    // A live server older than the types saves the file and drops its type.
    const row = saved?.files?.find((file) => fileKey(file) === key);
    if (row && row.documentType !== documentType) {
      toast({
        title: 'The type was not kept',
        description: 'The server has not been updated yet. It keeps types after its next deploy.',
        variant: 'destructive',
      });
    }
  };

  return { ...shelf, removeFile, setType };
}
