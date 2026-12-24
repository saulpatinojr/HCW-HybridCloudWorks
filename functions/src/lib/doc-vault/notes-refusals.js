/**
 * doc-vault/notes-refusals.js — the answers the notes route (notes.js) gives
 * when it cannot suggest notes. Each names what happened and what to do, and
 * none repeats anything from the file. A file that cannot be read answers
 * the scan's own UNREADABLE refusals (refusals.js), because the same reader
 * reads it.
 */

const BY_HAND = 'Nothing was written; the notes stay to be typed by hand.';

/** A document that holds no stored file: there is nothing to read. */
export const NOTES_NO_FILE = {
  status: 422,
  code: 'NO_FILE',
  error: `This document holds no stored file to read. ${BY_HAND}`,
};
export const NOTES_SWITCHED_OFF = {
  status: 409,
  code: 'NOTES_SWITCHED_OFF',
  error:
    'Writing notes with AI is switched off. To use it, switch on “Document notes” on the AI Engine page (the AI Services tab), then try again. Nothing was sent to a model.',
};
export const NOTES_NOT_CONFIGURED = {
  status: 503,
  code: 'AI_NOT_CONFIGURED',
  error:
    'No model is available to write the notes: this feature uses the Claude API first and Microsoft Foundry second, and neither is set up and switched on. Check the Anthropic and Microsoft Foundry cards on the Integrations page and the AI Engine page. Nothing was sent to a model.',
};
export const NOTES_DAILY_CAP = {
  status: 429,
  code: 'DAILY_CAP',
  error:
    'The limit on notes written with AI in one day has been reached. It starts again at midnight UTC. Type the notes by hand until then.',
};
export const NOTES_TIMED_OUT = {
  status: 504,
  code: 'TIMEOUT',
  error: `The model took too long to read the file. ${BY_HAND} You can try again.`,
};
export const NOTES_MODEL_FAILED = {
  status: 502,
  code: 'AI_FAILED',
  error: `The model could not be reached or did not answer. ${BY_HAND} You can try again.`,
};
export const NOTES_BAD_ANSWER = {
  status: 502,
  code: 'INVALID_ANSWER',
  error: `The model did not give notes that could be used. ${BY_HAND} You can try again.`,
};
