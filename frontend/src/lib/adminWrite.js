/**
 * One admin write, the same way on every page that saves through the API
 * with a version stamp (the Session Catalog, Events). Shared so the pages
 * cannot drift apart.
 *
 * The website goes live when it merges and the server only when the owner
 * runs its deploy, so a page can meet a server that does not have its routes
 * yet. That server answers a plain 404 with no code of the API's own (the
 * API's own 404 always carries NOT_FOUND): `routeMissing` spots it, and the
 * page says the server has not been updated yet instead of showing an error.
 */

/** A 404 from a server that has no such route yet: no refusal code of the API's own. */
export const routeMissing = (error) => error?.status === 404 && !error?.code;

/** The API's own sentence, or the page's when there is none. */
export const sentence = (error, fallback) => error?.message || fallback;

/**
 * Run one write: busy meanwhile, old messages cleared. Answers the API's
 * answer, or null when it was refused. A refusal becomes exactly one of:
 * `serverMissing`, `conflict` (the status the page's API uses for "someone
 * else saved first", or code CONFLICT), or `error`.
 */
export async function runWrite(call, options, setters) {
  const { fallback, conflictStatus, conflictMessage } = options;
  const { setBusy, setError, setConflict, setServerMissing } = setters;
  setBusy(true);
  setError(null);
  setConflict(null);
  try {
    return await call();
  } catch (e) {
    if (routeMissing(e)) setServerMissing(true);
    else if (e?.status === conflictStatus || e?.code === 'CONFLICT') {
      setConflict(sentence(e, conflictMessage));
    } else setError(sentence(e, fallback));
    return null;
  } finally {
    setBusy(false);
  }
}
