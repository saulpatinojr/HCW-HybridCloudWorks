/**
 * doc-vault-http.js — the Doc Vault, /admin/doc-vault (owner request
 * 2026-10-26). Registration only; semantics in lib/doc-vault/handlers.js.
 *
 * Fourteen templates, so fourteen registrations, each through httpRouteByMethod so a
 * later verb on any of them is a new key in `handlers`, never a second
 * function on the same template (T-510, route-inventory property 4).
 * `cms/doc-vault/upload`, `cms/doc-vault/files` and `cms/doc-vault/folders` are literal segments beside the
 * `cms/doc-vault/{id}` template, the arrangement `cms/drafts/from-markdown` already uses.
 *
 * Every route needs the publisher role (lib/doc-vault/model.js says why), and
 * none is public: the vault holds private letters, applications and notes.
 */
import { httpRouteByMethod } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import {
  createDoc,
  deleteDoc,
  deleteDocIfMatch,
  incrementIf,
  patchDoc,
  queryDocs,
  readDoc,
  replaceDocIfMatch,
  upsertDoc,
} from '../lib/cosmos-client.js';
import * as ai from '../lib/ai/router.js';
import { createDocVaultHandlers } from '../lib/doc-vault/handlers.js';
import { deleteBlob, headBlobForDelivery, readBlobForDelivery, uploadBlob } from '../lib/blob-storage.js';

const handlers = () =>
  createDocVaultHandlers({
    guard: getDefaultGuard(),
    store: {
      queryDocs,
      readDoc,
      createDoc,
      upsertDoc,
      replaceDocIfMatch,
      patchDoc,
      deleteDoc,
      deleteDocIfMatch,
      // The daily counters of the scan and the notes routes (lib/daily-cap.js).
      incrementIf,
    },
    blobs: { uploadBlob, readBlobForDelivery, headBlobForDelivery, deleteBlob },
    // The model router, used by the scan and the notes routes alone.
    ai,
  });

httpRouteByMethod('cmsDocVault', {
  authLevel: 'anonymous',
  route: 'cms/doc-vault',
  handlers: {
    GET: (request, context) => handlers().list(request, context),
    POST: (request, context) => handlers().create(request, context),
  },
});

httpRouteByMethod('cmsDocVaultUpload', {
  authLevel: 'anonymous',
  route: 'cms/doc-vault/upload',
  handlers: {
    POST: (request, context) => handlers().upload(request, context),
  },
});

// Files kept as documents of their own, and the list other Pages pick from (lib/doc-vault/files.js).
httpRouteByMethod('cmsDocVaultFiles', {
  authLevel: 'anonymous',
  route: 'cms/doc-vault/files',
  handlers: {
    GET: (request, context) => handlers().listFiles(request, context),
    POST: (request, context) => handlers().createFile(request, context),
  },
});

httpRouteByMethod('cmsDocVaultItem', {
  authLevel: 'anonymous',
  route: 'cms/doc-vault/{id}',
  handlers: {
    GET: (request, context) => handlers().get(request, context),
    PUT: (request, context) => handlers().update(request, context),
    DELETE: (request, context) => handlers().remove(request, context),
  },
});

httpRouteByMethod('cmsDocVaultUntrash', {
  authLevel: 'anonymous',
  route: 'cms/doc-vault/{id}/untrash',
  handlers: {
    POST: (request, context) => handlers().untrash(request, context),
  },
});

httpRouteByMethod('cmsDocVaultVersion', {
  authLevel: 'anonymous',
  route: 'cms/doc-vault/{id}/versions/{version}',
  handlers: {
    GET: (request, context) => handlers().getVersion(request, context),
  },
});

httpRouteByMethod('cmsDocVaultRestoreVersion', {
  authLevel: 'anonymous',
  route: 'cms/doc-vault/{id}/restore-version',
  handlers: {
    POST: (request, context) => handlers().restoreVersion(request, context),
  },
});

// The files kept with a document (lib/doc-vault/attachments.js).
httpRouteByMethod('cmsDocVaultAttachments', {
  authLevel: 'anonymous',
  route: 'cms/doc-vault/{id}/attachments',
  handlers: {
    GET: (request, context) => handlers().listAttachments(request, context),
    POST: (request, context) => handlers().uploadAttachment(request, context),
  },
});

httpRouteByMethod('cmsDocVaultAttachment', {
  authLevel: 'anonymous',
  route: 'cms/doc-vault/{id}/attachments/{attachmentId}',
  handlers: {
    GET: (request, context) => handlers().downloadAttachment(request, context),
    DELETE: (request, context) => handlers().deleteAttachment(request, context),
  },
});

// Read one document for a form (lib/doc-vault/scan.js): Microsoft Foundry only, and nothing is saved.
httpRouteByMethod('cmsDocVaultScan', {
  authLevel: 'anonymous',
  route: 'cms/doc-vault/{id}/scan',
  handlers: {
    POST: (request, context) => handlers().scan(request, context),
  },
});

// Short notes about one stored file (lib/doc-vault/notes.js): the Claude API first, Microsoft Foundry
// second, no other provider, and nothing is saved.
httpRouteByMethod('cmsDocVaultNotes', {
  authLevel: 'anonymous',
  route: 'cms/doc-vault/{id}/notes',
  handlers: {
    POST: (request, context) => handlers().notes(request, context),
  },
});

// The folders the owner adds (lib/doc-vault/folder-routes.js). The name travels in the body, never in
// the address, so removing one is a POST to its own literal route and not a DELETE with a name in it.
httpRouteByMethod('cmsDocVaultFolders', {
  authLevel: 'anonymous',
  route: 'cms/doc-vault/folders',
  handlers: {
    POST: (request, context) => handlers().addFolder(request, context),
  },
});

httpRouteByMethod('cmsDocVaultFoldersRemove', {
  authLevel: 'anonymous',
  route: 'cms/doc-vault/folders/remove',
  handlers: {
    POST: (request, context) => handlers().removeFolder(request, context),
  },
});

// Rename a folder of the owner's own (lib/doc-vault/folder-rename.js): both names in the body.
httpRouteByMethod('cmsDocVaultFoldersRename', {
  authLevel: 'anonymous',
  route: 'cms/doc-vault/folders/rename',
  handlers: {
    POST: (request, context) => handlers().renameFolder(request, context),
  },
});
