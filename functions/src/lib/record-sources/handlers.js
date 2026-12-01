/**
 * handlers.js — the one route every admin Page uses to list another Page's
 * records (#1951): `GET cms/records/{source}?q=&technology=&limit=&fields=`.
 *
 * `{source}` is an id from the list of record sources (sources.js). The
 * answer is `{ success, rows, total, technologies }`, each row
 * `{ id, title, date, url, technology }` (list.js says what each means). A
 * talk's row also carries `technologies`, every technology the talk names,
 * because a talk may name several (readers.js).
 *
 * `fields` names extra fields a form needs on each row (#1984), with commas
 * between them: `fields=summary` for a live piece,
 * `fields=examCode,studyGuideUrl` for a certification (sources.js lists
 * them). Each row then carries the field after its own, as text. Without
 * `fields` the answer is what it always was. An extra field is part of the
 * same record, so the two checks below cover it and nothing more is opened
 * by asking for one.
 *
 * The `recordings` source lists the stored recordings that have a
 * transcript, by title and day. It never answers a transcript: a form reads
 * the one recording picked from `GET cms/recordings/{id}`
 * (admin-integrations/recordings.js).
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
 *      A source that names no switch (`recordings`) is refused to every
 *      key, by the table and here.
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

/** The source the address names, or null when it names none on the list. */
const sourceNamed = (request) => {
  const param = request.params?.source;
  return recordSourceById(typeof param === 'string' ? param.trim() : '');
};

/** The four options as the address carries them; one that is absent is left undefined. */
const optionsOf = (request) => ({
  q: request.query?.get?.('q') ?? undefined,
  technology: request.query?.get?.('technology') ?? undefined,
  limit: request.query?.get?.('limit') ?? undefined,
  fields: request.query?.get?.('fields') ?? undefined,
});

/** The answer for what the search (list.js) said. */
function answerOf(result) {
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
}

/**
 * @param {object} deps
 * @param {{ requireRole: Function }} deps.guard
 * @param {{ queryDocs: Function, readDoc: Function }} deps.store
 * @param {((entry: object) => unknown)|null} [deps.auditDenial] where a refused agent key is written down
 * @param {{ error?: Function }} [deps.log]
 */
export function createRecordSourceHandlers({ guard, store, auditDenial = null, log = console }) {
  /** The second check on an agent key, then the search: the answer for a caller the role guard let through. */
  const searchFor = async (user, source, request) => {
    if (await agentKeyIsRefused({ store, auditDenial }, user, source.id, ROUTE)) {
      return json(403, { success: false, error: SOURCE_REFUSED });
    }
    return answerOf(await listRecords(store, source.id, optionsOf(request)));
  };

  return {
    /** GET cms/records/{source}?q=&technology=&limit=&fields= */
    async listRecords(request, context) {
      const source = sourceNamed(request);
      const auth = await guard.requireRole(request, source ? source.minRole : LOWEST_ROLE);
      if (auth.error) return auth.error;
      if (!source) return unknownSource();
      try {
        return await searchFor(auth.user, source, request);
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
