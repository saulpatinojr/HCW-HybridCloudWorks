/**
 * Whether a call failed because the server does not have the route yet: the
 * website goes live on merge, the server only on its own deploy. A 404 with
 * a sentence of the server's own ("That article was not found.") is a real
 * answer, so only the client's general sentence for a bare 404 counts
 * (`callError` in lib/api.js).
 */
export const isMissingRoute = (error) =>
  error?.status === 404 && / failed with HTTP 404\./.test(error?.message ?? '');
