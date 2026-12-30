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
 * THE PIECES THAT NAME A RECORD. `GET cms/records/content` also takes
 * `?relatedSource=&relatedId=`: the live pieces whose `relations` name that
 * record (cms/relations-backlinks.js). The answer is the same shape, with
 * `relatedTo: { source, id }` saying which record it was asked about. A
 * server from before this ignores the two parameters and answers every live
 * piece, so a page reads the rows only when the answer carries `relatedTo`.
 * The record named is on another Page, so an agent key is asked for that
 * source's switch as well as the one for `content`.
 *
 * A failure answers a fixed sentence, never the error's own text, and the
 * log line carries the error's code only.
 */
import { minimumRole } from '../auth/roles.js';
import { json } from '../http/admin-handler.js';
import { errorFacts } from '../http/error-response.js';
import { cleanRelationRef } from '../cms/relation-rules.js';
import { piecesRelatedTo } from '../cms/relations-backlinks.js';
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

/** The text of one address parameter, or '' when it is absent. */
const paramText = (request, name) => String(request.query?.get?.(name) ?? '').trim();

/**
 * The record a `content` request asks "which pieces name this?" about:
 * `{ asked: false }` when it asks no such thing, otherwise `{ asked: true,
 * ref }` with the reference, or null when the two parameters name no record.
 */
function relatedRecordOf(source, request) {
  const named = { source: paramText(request, 'relatedSource'), id: paramText(request, 'relatedId') };
  if (source.id !== 'content' || (!named.source && !named.id)) return { asked: false };
  return { asked: true, ref: cleanRelationRef(named) };
}

const invalid = (error) => json(400, { success: false, code: 'INVALID', error });

const refused = () => json(403, { success: false, error: SOURCE_REFUSED });

/** The live pieces that name one record, for a caller already let through to `content`. */
async function relatedAnswer(deps, user, ref) {
  if (!ref) return invalid('relatedSource and relatedId must name a record');
  if (await agentKeyIsRefused(deps, user, ref.source, ROUTE)) return refused();
  const rows = await piecesRelatedTo(deps.store, ref);
  return json(200, { success: true, rows, total: rows.length, technologies: [], relatedTo: ref });
}

/** What a caller the checks let through is answered: the pieces that name a record when it asked that, otherwise the search. */
async function answerFor(deps, user, source, request) {
  const related = relatedRecordOf(source, request);
  if (related.asked) return relatedAnswer(deps, user, related.ref);
  return answerOf(await listRecords(deps.store, source.id, optionsOf(request)));
}

/** The answer for what the search (list.js) said. */
function answerOf(result) {
  if (result.reason === UNKNOWN_SOURCE) return unknownSource();
  if (result.reason === INVALID_INPUT) return invalid(result.error);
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
    if (await agentKeyIsRefused({ store, auditDenial }, user, source.id, ROUTE)) return refused();
    return answerFor({ store, auditDenial }, user, source, request);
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
