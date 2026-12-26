/**
 * certifications-public-http.js — the one anonymous route that shows a
 * visitor a certification's evidence file. Registration only; every rule is
 * in lib/certifications/public-evidence.js.
 *
 * No guard, by design: it serves only a file the owner ticked for the public
 * site, on a certification that is displayed, and answers the same 404 for
 * everything else.
 */
import { httpRoute } from '../lib/auth/http-route.js';
import { readBlobForDelivery } from '../lib/blob-storage.js';
import { readDoc } from '../lib/cosmos-client.js';
import { createPublicEvidenceHandlers } from '../lib/certifications/public-evidence.js';

const handlers = () =>
  createPublicEvidenceHandlers({ store: { readDoc }, blobs: { readBlobForDelivery } });

httpRoute('publicGetCertificationEvidence', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'public/certifications/{certId}/evidence/{documentId}/{attachmentId}',
  handler: (request, context) => handlers().getEvidenceFile(request, context),
});
