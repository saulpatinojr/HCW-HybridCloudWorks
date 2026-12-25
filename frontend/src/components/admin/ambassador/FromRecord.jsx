/**
 * What a linked evidence row shows of its record (linkedRecord.js): a line
 * when the record has changed since the row was filed, or is gone; and the
 * record's own evidence, its links and its documents in the Doc Vault.
 * These are read from the record each time and are never copied to the row,
 * so they are changed on the record's Page, not here.
 */
import React from 'react';
import { ExternalLink, FolderOpen } from 'lucide-react';
import AdminLink from '@/components/admin/shared/AdminLink';
import { vaultDocumentHref } from '@/components/admin/shared/vault-files/vaultFiles';
import { safeUrl } from '@/lib/safeUrl';
import { filedWords } from './linkedRecord';

/** The record's Page as a link when the record can be opened, else its name. */
function PageLink({ record, children }) {
  if (!record.href) return children;
  return (
    <AdminLink to={record.href} title="Open the record this was filed from">
      {children}
    </AdminLink>
  );
}

/** One line: the record has changed since filing, or it is no longer there. Nothing when neither. */
export function RecordNotice({ record }) {
  if (!record) return null;
  if (!record.found) {
    return (
      <p className="mb-0 text-xs text-warn" role="note" data-testid="record-gone">
        The record on {record.page} is no longer there. This row shows what it held when it was
        filed.
      </p>
    );
  }
  if (!record.changed) return null;
  const filed = filedWords(record.filed);
  return (
    <p className="mb-0 text-xs text-muted-foreground" role="note" data-testid="record-changed">
      Changed on <PageLink record={record}>{record.page}</PageLink> since it was filed
      {filed ? `: it was ${filed}` : ''}.
    </p>
  );
}

/** The record's own links and Doc Vault documents, read-only. Nothing when it has none. */
export function RecordEvidence({ record }) {
  if (!record?.found || record.links.length + record.files.length === 0) return null;
  return (
    <div className="space-y-1" data-testid="record-evidence">
      <p className="mb-0 text-xs font-medium text-muted-foreground">
        From the record on <PageLink record={record}>{record.page}</PageLink>
      </p>
      <ul className="m-0 flex list-none flex-wrap gap-x-3 gap-y-1 p-0 text-xs">
        {record.links.map((link, index) => {
          const url = safeUrl(link.url);
          if (!url) return null;
          return (
            <li key={`link:${index}`}>
              <a href={url} target="_blank" rel="noopener noreferrer" className="underline">
                <ExternalLink className="mr-1 inline h-3 w-3" aria-hidden="true" />
                {link.label || link.url}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </li>
          );
        })}
        {record.files.map((file) => (
          <li key={`file:${file.vault.documentId}:${file.vault.attachmentId || ''}`}>
            <AdminLink
              to={vaultDocumentHref(file.vault.documentId)}
              target="_blank"
              rel="noreferrer"
              title="Open this document in the Doc Vault (new tab)"
            >
              <FolderOpen className="mr-1 inline h-3 w-3" aria-hidden="true" />
              {file.name || 'Document'}
              <span className="sr-only"> (opens in the Doc Vault, in a new tab)</span>
            </AdminLink>
          </li>
        ))}
      </ul>
    </div>
  );
}
