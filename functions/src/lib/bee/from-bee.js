/** bee/from-bee.js — how the Bee view's actions ask Bee for something (ADR 0058). */
import { authoredMessage } from '../http/error-response.js';
import { fail } from '../brain/model.js';
import { BEE_ID, BeeError } from './client.js';

/** Run something against Bee; a refusal becomes the answer, in this site's own sentence. */
export async function fromBee({ client }, work) {
  if (!client) fail(409, 'BEE_NO_TOKEN', 'Bee is not connected yet. Paste its token on Integrations → Keys.');
  try {
    return await work(client);
  } catch (error) {
    if (error instanceof BeeError) fail(error.code === 'BEE_HTTP_404' ? 404 : 409, error.code, authoredMessage(error, 'Bee could not be read.'));
    throw error;
  }
}

export const idOf = (request) => {
  const id = String(request.params.id ?? '');
  if (!BEE_ID.test(id)) fail(400, 'INVALID', 'Invalid Bee item id.');
  return id;
};
