/**
 * GET /api/public/cert-retirements?platform= : the certifications one
 * provider has announced it is retiring, soonest first, for its Learn page.
 *
 * Everything here is the provider's own public statement: the name, the exam
 * code, the last day, another day the same page gives, and the page itself. `checkedOn` is the last day
 * every page was read, and `unread` how many could not be read last time, so
 * the page can say how far to trust an empty list.
 */
import { errorFacts } from '../http/error-response.js';
import { json } from '../public-read-rules.js';
import { CERT_PAGES } from './pages.js';
import { comingFor, readRetirements } from './record.js';

const CACHE_SECONDS = 3600;

const publicItem = ({ code, name, retiresOn, inEnglish, otherDay, url }) => ({ code, name, retiresOn, inEnglish, otherDay, url });

export async function listCertRetirements(store, request, context, now = () => new Date()) {
  const platform = String(request.query.get('platform') || '')
    .trim()
    .toLowerCase();
  if (!Object.hasOwn(CERT_PAGES, platform)) return json(400, { error: 'platform is not a known provider' });
  try {
    const record = await readRetirements(store);
    const state = record?.providers?.[platform];
    const items = comingFor(record, platform, now().toISOString().slice(0, 10)).map(publicItem);
    return json(
      200,
      { success: true, items, checkedOn: state?.readAt?.slice(0, 10) ?? null, unread: state?.unread?.length ?? 0 },
      CACHE_SECONDS
    );
  } catch (error) {
    context.error('publicListCertRetirements failed:', errorFacts(error));
    return json(500, { error: 'Failed to list retiring certifications' });
  }
}
