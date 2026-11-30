/**
 * handlers.js — the one route every admin Page uses to list another Page's
 * records (#1951): `GET cms/records/{source}?q=&technology=&limit=`.
 *
 * `{source}` is an id from the list of record sources (sources.js). The
 * answer is `{ success, rows, total, technologies }`, each row
 * `{ id, title, date, url, technology }` (list.js says what each means).
 *
 * WHO MAY CALL IT, checked in this order:
 *
 *   1. The role. Each source names the lowest role that may list it
 *      (`minRole`), the same role its own Page asks for. A source that is
 *      not on the list is still held to a role before the 404, so the route
 *      answers nobody who is not signed in.
 *   2. An agent key (an API key an outside agent uses, not a person). The
 *      role guard already lets a key through only for the sources its
 *      switches open: agent-content/admin-access.js lists this route once,
 *      with one switch per source, read from this same list. The handler
 *      checks the key's switch again from the key's own record
 *      (agent-access.js), on the source name the handler itself read. So
 *      neither a later mistake in that table, nor the guard and the host
 *      reading the address differently, can show a key a Page it may not
 *      read. A refusal here leaves the same denial row the table's does.
 *
 * A failure answers a fixed sentence, never the error's own text, and the
 * log line carries the error's code only.
 */
import { minimumRole } from '../auth/roles.js';
import { json } from '../http/admin-handler.js';
import { errorFacts } from '../http/error-response.js';
import { SOURCE_REFUSED, agentKeyIsRefused } from './agent-access.js';
import { INVALID_INPUT, UNKNOWN_SOURCE, listRecords } from './list.js';
import { RECORD_SOURCES, recordSourceById } from './sources.js';

/** The role asked of a request that names no known source: the lowest any source asks for. */
const LOWEST_ROLE = minimumRole(RECORD_SOURCES.map((source) => source.minRole));

const unknownSource = () =>
  json(404, { success: false, code: 'UNKNOWN_SOURCE', error: 'No record source has that name.' });

/** The route as the key guard's table spells it, for a denial row. */
const ROUTE = Object.freeze({ method: 'GET', route: 'cms/records/{source}' });

/**
 * @param {object} deps
 * @param {{ requireRole: Function }} deps.guard
 * @param {{ queryDocs: Function, readDoc: Function }} deps.store
 * @param {((entry: object) => unknown)|null} [deps.auditDenial] where a refused agent key is written down
 * @param {{ error?: Function }} [deps.log]
 */
export function createRecordSourceHandlers({ guard, store, auditDenial = null, log = console }) {
  return {
    /** GET cms/records/{source}?q=&technology=&limit= */
    async listRecords(request, context) {
      const param = request.params?.source;
      const source = recordSourceById(typeof param === 'string' ? param.trim() : '');
      const auth = await guard.requireRole(request, source ? source.minRole : LOWEST_ROLE);
      if (auth.error) return auth.error;
      if (!source) return unknownSource();
      try {
        if (await agentKeyIsRefused({ store, auditDenial }, auth.user, source.id, ROUTE)) {
          return json(403, { success: false, error: SOURCE_REFUSED });
        }
        const result = await listRecords(store, source.id, {
          q: request.query?.get?.('q') ?? undefined,
          technology: request.query?.get?.('technology') ?? undefined,
          limit: request.query?.get?.('limit') ?? undefined,
        });
        if (result.reason === UNKNOWN_SOURCE) return unknownSource();
        if (result.reason === INVALID_INPUT) {
          return json(400, { success: false, code: 'INVALID', error: result.error });
        }
        return json(200, {
          success: true,
          rows: result.rows,
          total: result.total,
          technologies: result.technologies,
        });
      } catch (error) {
        // The log method is called ON its object, never taken off it first.
        // The host's invocation context keeps private state, and its
        // `error` throws when called apart from the context; that throw
        // would replace the answer below.
        const logger = typeof context?.error === 'function' ? context : log;
        logger?.error?.('list records failed:', errorFacts(error));
        return json(500, { success: false, error: 'Failed to list records' });
      }
    },
  };
}
