/**
 * What a list of papers can do, for the application window and the evidence
 * editor: pick files from the Doc Vault, upload new ones into it, look at one
 * and download one. The record keeps references; the files live in the vault.
 *
 * WHEN THE VAULT CANNOT TAKE THE FILE. Two cases: the live server is older
 * than the vault's file routes, or this admin may edit but not open the vault
 * (it needs the publisher role). `storeOtherwise` then stores it the way
 * uploads were stored before, when the record has such a way.
 *
 * The vault's list is read only once it is wanted: when the picker is opened,
 * or when the record points at a vault file and the row must say whether that
 * file is still there.
 */
import { useEffect, useRef, useState } from 'react';
import { authedFetch } from '@/lib/api';
import { useToast } from '@/components/ui/use-toast';
import useVaultFiles from '@/components/admin/shared/vault-files/useVaultFiles';
import {
  entryFor,
  filesRouteMissing,
  isTextRef,
  kindOf,
  readVaultFile,
  refKey,
  refOf,
} from '@/components/admin/shared/vault-files/vaultFiles';
import { attachmentFileName, saveBlob } from '@/pages/admin/docVault/saveBlob';
import {
  FILES_MAX,
  categoryOfType,
  guessType,
  typeOfVaultFile,
  withFiles,
} from './applicationFiles';

const PRIVATE_CONTAINER = 'speakerevents';

/** The download route for a private reference, path encoded segment by segment. */
export function downloadPath(file) {
  const encoded = String(file.path)
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `cms/ambassador/files/${encodeURIComponent(file.container || PRIVATE_CONTAINER)}/${encoded}`;
}

/** An entry's bytes, from the vault or from where uploads went before it. */
export async function readEntry(entry) {
  if (entry.vault) return readVaultFile(entry.vault);
  const response = await authedFetch(downloadPath(entry), { method: 'GET' });
  return response.blob();
}

const vaultCannot = (error) => filesRouteMissing(error) || error?.status === 403;

/** Is the file an entry points at known to be gone? Said only from a whole list that has landed. */
export function isGone(entry, library) {
  if (!entry.vault || library.status !== 'ready' || library.truncated) return false;
  // A server that does not list text documents cannot say one is gone.
  if (isTextRef(entry.vault) && library.documents === null) return false;
  const key = refKey(entry.vault);
  return !library.rows.some((file) => refKey(refOf(file)) === key);
}

/**
 * Adding entries to the record, and the ones that wait: stored, but not on the
 * record, because the save was refused or there was no room. They stay here so
 * the owner can add them without uploading again.
 */
function useKeeping({ files, onAdd, onAdded, toast }) {
  const [waiting, setWaiting] = useState([]);
  // An upload takes a while; it adds to the list held when it ends.
  const held = useRef(files);
  useEffect(() => {
    held.current = files;
  });

  /** Why these cannot be added, as a toast, or null. */
  const refusal = (fresh) => {
    if (fresh.length === 0) {
      return { title: 'Already here', description: 'There was nothing new to add.' };
    }
    if (held.current.length + fresh.length <= FILES_MAX) return null;
    return {
      title: 'Too many files',
      description: `One record can keep ${FILES_MAX} files. Remove some first.`,
      variant: 'destructive',
    };
  };

  /** Add the entries the record lacks, with any that wait, and say what happened. All, or none. */
  const keep = async (entries) => {
    const now = held.current;
    const fresh = withFiles(now, [...waiting, ...entries]).slice(now.length);
    const refused = refusal(fresh);
    const kept = !refused && (await onAdd(fresh)) !== false;
    setWaiting(kept ? [] : fresh);
    if (refused) toast(refused);
    if (kept) toast({ title: fresh.length === 1 ? 'File added' : `${fresh.length} files added` });
    if (kept) onAdded?.(fresh);
  };

  return { waiting, keep };
}

/** Store one file: in the vault, or the record's older way when the vault cannot take it. */
async function storeOne(file, { library, tags, storeOtherwise }) {
  const documentType = guessType(file.name);
  const otherwise = async () => ({ ...(await storeOtherwise(file)), documentType });
  if (storeOtherwise && ['unavailable', 'denied'].includes(library.status)) return otherwise();
  try {
    const answer = await library.store(file, { category: categoryOfType(documentType), tags });
    return entryFor(answer.file, { documentType });
  } catch (error) {
    if (!storeOtherwise || !vaultCannot(error)) throw error;
    return otherwise();
  }
}

/** Store files one at a time: the entries stored, and a line for each that was not. */
async function storeAll(chosen, options) {
  const entries = [];
  const failed = [];
  for (const file of chosen) {
    try {
      entries.push(await storeOne(file, options));
    } catch (error) {
      failed.push(`${file.name}: ${error?.message || 'not stored'}`);
    }
  }
  return { entries, failed };
}

/** Download one file under its name; a failure is said, not thrown. */
async function saveFile({ name, kind, read, toast }) {
  try {
    saveBlob(await read(), kind ? attachmentFileName({ name, kind }) : name || 'file');
  } catch (error) {
    toast({ title: 'Download failed', description: error?.message, variant: 'destructive' });
  }
}

/**
 * @param {object} options
 * @param {object[]} options.files the entries the record holds now
 * @param {string[]} [options.tags] tags a new vault file is given, so it can be found by them
 * @param {(entries: object[]) => Promise<boolean>|boolean} options.onAdd keep these entries;
 *   resolves to false when they were not kept
 * @param {(entries: object[]) => void} [options.onAdded] told what was just kept (a form reads
 *   the new documents to fill itself, useDocumentScan.js)
 * @param {(file: File) => Promise<object>} [options.storeOtherwise]
 */
export default function useFileShelf({
  files,
  tags = [],
  onAdd,
  onAdded = null,
  storeOtherwise = null,
}) {
  const { toast } = useToast();
  const [wanted, setWanted] = useState(false);
  const [uploading, setUploading] = useState(false);
  const library = useVaultFiles({ enabled: wanted || files.some((file) => file.vault) });
  const { waiting, keep } = useKeeping({ files, onAdd, onAdded, toast });

  /** Store the chosen files, then add them all in one save. */
  const upload = async (chosen) => {
    if (uploading || chosen.length === 0) return;
    setUploading(true);
    try {
      const { entries, failed } = await storeAll(chosen, { library, tags, storeOtherwise });
      if (entries.length > 0) await keep(entries);
      if (failed.length > 0) {
        toast({
          title: failed.length === 1 ? 'A file was not stored' : 'Some files were not stored',
          description: failed.join(' '),
          variant: 'destructive',
        });
      }
    } finally {
      setUploading(false);
    }
  };

  return {
    library,
    openLibrary: () => setWanted(true),
    uploading,
    waiting,
    addWaiting: () => keep([]),
    upload,
    /** Keep references to files ticked in the picker. */
    pick: (chosen) =>
      keep(chosen.map((file) => entryFor(file, { documentType: typeOfVaultFile(file) }))),
    // `kindOf` takes the kind a shown entry carries (shownEntry), so the name read
    // from the vault names the download and never changes its extension.
    download: (entry) =>
      saveFile({
        name: entry.name,
        kind: kindOf(entry),
        read: () => readEntry(entry),
        toast,
      }),
    downloadListed: (file) =>
      saveFile({
        name: file.name,
        kind: file.kind,
        read: () => readVaultFile(refOf(file)),
        toast,
      }),
  };
}
