/**
 * interview-audio.js — registration of the signed link Plaud fetches an
 * interview's recording from (ADR 0055). Registration only: the signature,
 * the check against the running job and the single 404 for every refusal are
 * in lib/interviews/audio-link.js and lib/interviews/audio-delivery.js.
 */
import { httpRoute } from '../lib/auth/http-route.js';
import { readDoc } from '../lib/cosmos-client.js';
import { headBlobForDelivery, readBlobRangeForDelivery } from '../lib/blob-storage.js';
import { createInterviewAudioHandlers, createMemoryBudget } from '../lib/interviews/audio-delivery.js';
import { AUDIO_LINK_ROUTE } from '../lib/interviews/audio-link.js';

// Made once, when the app starts, and never per request: the budget is what
// this instance holds in memory across all of its requests.
const { getInterviewAudio } = createInterviewAudioHandlers({
  store: { readDoc },
  storage: { headBlobForDelivery, readBlobRangeForDelivery },
  budget: createMemoryBudget(),
});

httpRoute('publicGetInterviewAudio', {
  methods: ['GET', 'HEAD'],
  authLevel: 'anonymous',
  route: AUDIO_LINK_ROUTE,
  handler: getInterviewAudio,
});
