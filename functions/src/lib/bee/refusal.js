/**
 * bee/refusal.js — says once, on Telegram, that Bee stopped accepting the
 * token (ADR 0058).
 */
export const KEYS_PAGE = 'https://hybridcloudworks.com/admin/integrations?tab=keys';
const REFUSED = ['BEE_HTTP_401', 'BEE_HTTP_403'];

/**
 * Tell the owner once, on Telegram, that Bee stopped accepting the token:
 * nothing else would show it until the Bee view is opened. Answers whether
 * the owner has been told of a refusal that still stands.
 */
export async function tellOfRefusal(notify, state, failure) {
  if (!REFUSED.includes(failure?.code)) return failure ? state.refusalTold === true : false;
  if (state.refusalTold || !notify) return state.refusalTold === true;
  try {
    const result = await notify({
      title: 'Bee stopped accepting the site’s token',
      severity: 'warning',
      source: 'bee-token',
      message: `New voice notes are not coming in. Make a new token with Bee’s own tool and paste it on Integrations → Keys: ${KEYS_PAGE}. Nothing more is said until Bee answers again.`,
    });
    return result?.sent === true;
  } catch {
    return false; // The next run tries again.
  }
}
