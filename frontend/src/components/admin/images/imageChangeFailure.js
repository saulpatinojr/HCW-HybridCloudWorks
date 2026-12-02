/**
 * The sentence shown when "Edit / Crop" or "Replace file" on a stored image
 * fails.
 *
 * The website is deployed by a merge and the server by a separate run, so for
 * a while the website can be newer than the server. A server that does not
 * have the edit and replace routes yet answers 404 with no sentence of its
 * own, and the API client then builds a generic "failed with HTTP 404" line.
 * That case gets a sentence that says what is going on. A 404 the server
 * explained (the image or its file is gone) keeps the server's sentence.
 */
export const NOT_ON_THE_SERVER_YET =
  'Editing and replacing a stored image needs a server update that is not live yet. Nothing was changed. Try again after the next server deploy.';

export function imageChangeFailure(err, fallback) {
  const message = typeof err?.message === 'string' ? err.message : '';
  if (err?.status === 404 && /failed with HTTP 404/.test(message)) return NOT_ON_THE_SERVER_YET;
  return message || fallback;
}
