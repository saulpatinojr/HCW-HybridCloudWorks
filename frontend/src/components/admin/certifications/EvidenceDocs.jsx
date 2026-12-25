/**
 * Evidence "From Docs": the documents and files in the Doc Vault that a
 * certification points at, and the button that adds more. The certification
 * keeps a reference to each (evidenceDocs.js); nothing is copied, and Remove
 * takes the document off this certification only.
 *
 * `useEvidenceDocs` holds what the two parts share. `EvidenceDocRows` is the
 * list, drawn with the link rows, each under the name the vault gives the
 * document today (`liveName`), or the name kept when the list cannot say; `EvidenceDocsButton` sits beside "From
 * URL". The picker's dialog holds no <form>, so it may open inside the
 * editor's form without sending it.
 *
 * The vault's list is read only once it is wanted: when the picker is opened,
 * or when the certification already points at something in it, so a row can
 * say that its document is no longer there.
 */
import React, { useState } from 'react';
import { FolderOpen, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import AdminLink from '@/components/admin/shared/AdminLink';
import VaultFilePicker from '@/components/admin/shared/vault-files/VaultFilePicker';
import useVaultFiles from '@/components/admin/shared/vault-files/useVaultFiles';
import {
  isTextRef,
  liveName,
  readVaultFile,
  refKey,
  refOf,
  vaultDocumentHref,
} from '@/components/admin/shared/vault-files/vaultFiles';
import { attachmentFileName, saveBlob } from '@/pages/admin/docVault/saveBlob';
import { EVIDENCE_DOCS_MAX, withDocs } from './evidenceDocs';

/** The certification editor has no Upload files button, so the picker's two sentences that name one are replaced. */
const PICKER_WORDS = Object.freeze({
  denied:
    'Opening the Doc Vault needs the publisher role. A link can still be added with From URL.',
  empty: 'The vault holds nothing to choose yet. Add a file on the Doc Vault page first.',
});

/** Is the document a row points at known to be gone? Said only from a whole list that has landed. */
function isGone(row, library) {
  if (library.status !== 'ready' || library.truncated) return false;
  // A server that does not list text documents cannot say one is gone.
  if (isTextRef(row.vault) && library.documents === null) return false;
  const key = refKey(row.vault);
  return !library.rows.some((file) => refKey(refOf(file)) === key);
}

/**
 * @param {object[]} rows the form's `evidenceFiles`
 * @param {(rows: object[]) => void} onChange
 */
export function useEvidenceDocs(rows, onChange) {
  const { toast } = useToast();
  const [choosing, setChoosing] = useState(false);
  const library = useVaultFiles({ enabled: choosing || rows.length > 0 });
  return {
    rows,
    library,
    choosing,
    full: rows.length >= EVIDENCE_DOCS_MAX,
    open: () => setChoosing(true),
    close: () => setChoosing(false),
    add: (picked) => {
      const next = withDocs(rows, picked);
      const asked = withDocs(rows, picked, Infinity).length;
      onChange(next);
      setChoosing(false);
      // Past the limit the rest is left out, and that is said, never silent.
      if (asked > next.length) {
        toast({
          title: `Only ${EVIDENCE_DOCS_MAX} documents fit`,
          description: `${asked - next.length} of the ones you ticked were not added.`,
        });
      }
    },
    remove: (key) => onChange(rows.filter((row) => refKey(row.vault) !== key)),
    /** Download a row of the picker under its name; a failure is said, not thrown. */
    download: async (file) => {
      try {
        saveBlob(await readVaultFile(refOf(file)), attachmentFileName(file));
      } catch (error) {
        toast({ title: 'Download failed', description: error?.message, variant: 'destructive' });
      }
    },
  };
}

/** The documents this certification points at, each a link to its place in the Doc Vault. */
export function EvidenceDocRows({ docs }) {
  if (docs.rows.length === 0) return null;
  return (
    <ul aria-label="Evidence from the Doc Vault" className="space-y-2">
      {docs.rows.map((row) => {
        const key = refKey(row.vault);
        const gone = isGone(row, docs.library);
        const name = liveName(row, docs.library);
        return (
          <li
            key={key}
            className="flex items-center justify-between gap-2 rounded-md border border-border p-2 text-sm"
          >
            <span className="min-w-0 flex-1">
              <span className="mr-2 text-xs text-muted-foreground">Doc Vault</span>
              {gone ? (
                <span className="break-words font-medium">{name}</span>
              ) : (
                <AdminLink
                  to={vaultDocumentHref(row.vault.documentId)}
                  target="_blank"
                  rel="noreferrer"
                  className="break-words font-medium underline decoration-dotted underline-offset-4"
                  title="Open this document in the Doc Vault (new tab)"
                >
                  {name}
                  <span className="sr-only"> (opens in the Doc Vault, in a new tab)</span>
                </AdminLink>
              )}
              {gone && (
                <span className="ml-2 text-xs text-warn">
                  Not in the vault: it was moved to Trash or deleted there.
                </span>
              )}
            </span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-8 px-2 text-bad"
              aria-label={`Remove document ${name}`}
              onClick={() => docs.remove(key)}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

/** "From Docs": opens the vault's list, and adds what is ticked there. */
export function EvidenceDocsButton({ docs }) {
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={docs.full}
        title="Add evidence kept in the Doc Vault"
        aria-describedby={docs.full ? 'cert-evidence-docs-full' : undefined}
        onClick={docs.open}
      >
        <FolderOpen className="h-3.5 w-3.5 mr-1" aria-hidden="true" /> From Docs
        <span className="sr-only">: add evidence from the Doc Vault</span>
      </Button>
      {docs.full && (
        <span id="cert-evidence-docs-full" className="text-xs text-muted-foreground">
          A certification keeps at most {EVIDENCE_DOCS_MAX} documents. Remove one to add another.
        </span>
      )}
      {docs.choosing && (
        <VaultFilePicker
          library={docs.library}
          heldKeys={new Set(docs.rows.map((row) => refKey(row.vault)))}
          onPick={docs.add}
          onDownload={docs.download}
          onClose={docs.close}
          words={PICKER_WORDS}
        />
      )}
    </>
  );
}
