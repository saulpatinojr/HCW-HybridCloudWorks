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
  readVaultFile,
  refKey,
  refOf,
} from '@/components/admin/shared/vault-files/vaultFiles';
import { attachmentFileName, saveBlob } from '@/pages/admin/docVault/saveBlob';
import { kindFromName } from '@/pages/admin/docVault/attachmentsModel';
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
  const key = refKey(entry.vault);
  return !library.files.some((file) => refKey(refOf(file)) === key);
}

/**
 * @param {object} options
 * @param {object[]} options.files the entries the record holds now
 * @param {string[]} [options.tags] tags a new vault file is given, so it can be found by them
 * @param {(entries: object[]) => Promise<boolean>|boolean} options.onAdd keep these entries;
 *   resolves to false when they were not kept
 * @param {(file: File) => Promise<object>} [options.storeOtherwise]
 */
export default function useFileShelf({ files, tags = [], onAdd, storeOtherwise = null }) {
  const { toast } = useToast();
  const [wanted, setWanted] = useState(false);
  const [uploading, setUploading] = useState(false);
  // Stored, but not on the record: the save was refused, or there was no room.
  // They wait here so the owner can add them without uploading again.
  const [waiting, setWaiting] = useState([]);
  // An upload takes a while; it adds to the list held when it ends.
  const held = useRef(files);
  useEffect(() => {
    held.current = files;
  });
  const library = useVaultFiles({ enabled: wanted || files.some((file) => file.vault) });

  /** Add the entries the record lacks, and say what happened. All of them, or none. */
  const keep = async (entries) => {
    const now = held.current;
    const fresh = withFiles(now, entries).slice(now.length);
    if (fresh.length === 0) {
      setWaiting([]);
      toast({ title: 'Already here', description: 'There was nothing new to add.' });
      return;
    }
    if (now.length + fresh.length > FILES_MAX) {
      setWaiting(fresh);
      toast({
        title: 'Too many files',
        description: `One record can keep ${FILES_MAX} files. Remove some first.`,
        variant: 'destructive',
      });
      return;
    }
    const kept = (await onAdd(fresh)) !== false;
    setWaiting(kept ? [] : fresh);
    if (kept) toast({ title: fresh.length === 1 ? 'File added' : `${fresh.length} files added` });
  };

  const storeOne = async (file, documentType) => {
    const useOther = storeOtherwise && ['unavailable', 'denied'].includes(library.status);
    if (!useOther) {
      try {
        const answer = await library.store(file, {
          category: categoryOfType(documentType),
          tags,
        });
        return entryFor(answer.file, { documentType });
      } catch (error) {
        if (!storeOtherwise || !vaultCannot(error)) throw error;
      }
    }
    return { ...(await storeOtherwise(file)), documentType };
  };

  /** Store the chosen files one at a time, then keep them all in one save. */
  const upload = async (chosen) => {
    if (uploading || chosen.length === 0) return;
    setUploading(true);
    const entries = [];
    const failed = [];
    try {
      for (const file of chosen) {
        try {
          entries.push(await storeOne(file, guessType(file.name)));
        } catch (error) {
          failed.push(`${file.name}: ${error?.message || 'not stored'}`);
        }
      }
      if (entries.length > 0) await keep([...waiting, ...entries]);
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

  /** Keep references to files ticked in the picker. */
  const pick = (chosen) =>
    keep([
      ...waiting,
      ...chosen.map((file) => entryFor(file, { documentType: typeOfVaultFile(file) })),
    ]);

  const save = async (name, kind, read) => {
    try {
      saveBlob(await read(), kind ? attachmentFileName({ name, kind }) : name || 'file');
    } catch (error) {
      toast({ title: 'Download failed', description: error?.message, variant: 'destructive' });
    }
  };

  return {
    library,
    openLibrary: () => setWanted(true),
    uploading,
    waiting,
    addWaiting: () => keep(waiting),
    upload,
    pick,
    download: (entry) => save(entry.name, kindFromName(entry.name), () => readEntry(entry)),
    downloadListed: (file) => save(file.name, file.kind, () => readVaultFile(refOf(file))),
  };
}
