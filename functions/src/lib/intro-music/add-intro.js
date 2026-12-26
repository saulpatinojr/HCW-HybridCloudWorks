/**
 * add-intro.js — the saved intro put in front of a new episode, when its
 * switch is on (ADR 0056). Called by both renderers after the voices are made
 * and before the file is stored.
 *
 * Never throws. The voices are already paid for by then, so an intro that
 * cannot be read gives the episode without it, and `introMusic: 'failed'` on
 * the record says so.
 *
 * Only an MP3 in the format every episode has (speech/elevenlabs.js) gets one:
 * the two are joined as they are.
 */
import { errorCode } from '../http/error-response.js';
import { INTRO_MUSIC_CONTAINER, INTRO_USES, introRecord, readIntroDoc, trackFile } from './model.js';

/**
 * @param {'podcast'|'listenAndLearn'} product
 * @param {{ audio: Buffer, contentType: string, provider?: string, estimatedSeconds?: number }} rendered
 * @param {{ store: object, storage: object, log?: object }} deps
 * @returns {Promise<object>} `rendered`, with the intro and `introMusic: 'added'` when there is one
 */
export async function addIntroMusic(product, rendered, { store, storage, log = console }) {
  if (rendered?.provider !== 'elevenlabs') return rendered;
  try {
    const { saved, useFor } = introRecord(await readIntroDoc(store));
    if (!saved || !useFor[INTRO_USES[product]]) return rendered;
    const file = await storage.readBlobForDelivery(INTRO_MUSIC_CONTAINER, trackFile(saved.id));
    if (!file) return { ...rendered, introMusic: 'failed' };
    const seconds = rendered.estimatedSeconds;
    return {
      ...rendered,
      audio: Buffer.concat([file.body, rendered.audio]),
      estimatedSeconds: Number.isFinite(seconds) ? seconds + (saved.durationSeconds ?? 0) : seconds,
      introMusic: 'added',
    };
  } catch (error) {
    log?.warn?.(`intro-music: not added (${errorCode(error)})`);
    return { ...rendered, introMusic: 'failed' };
  }
}
