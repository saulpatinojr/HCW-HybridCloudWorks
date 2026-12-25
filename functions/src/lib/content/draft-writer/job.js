/**
 * job.js — the `write-draft` job's work, with its dependencies passed in.
 *
 *   write       read the web page, write an article from it. An empty draft
 *               gets it directly; a draft with text gets a suggestion.
 *   improve     read the draft, suggest a better version.
 *   references  list pages the draft could name, each opened once.
 *
 * NOTHING THE OWNER WROTE IS OVERWRITTEN. The one direct write is into a draft
 * with no body, and only while the draft is still the version this job marked
 * (ifMatch). If anything changed in between, the article is kept as a
 * suggestion instead. Every other write touches `draftWriter` alone.
 *
 * Log lines carry counts: no title, address, note or answer.
 */
import { storedFailure } from '../../http/error-response.js';
import { isPreconditionFailed } from '../../cosmos-precondition.js';
import { JobFailedError } from '../../job-model.js';
import { buildDraftUpdate, toDraftView } from '../../cms/drafts.js';
import { inferProviderFromTags } from '../../cms/repo-draft.js';
import { inferProviderFromUrl, scrapeToSource } from '../draft-from-url.js';
import { buildVoiceAndFormatBlock, pickNextFormat } from '../voice.js';
import { linksInDraft } from '../deep-review/sources.js';
import { finish, keep, start } from './claim.js';
import { MAX_SOURCE_CHARS, buildFixPrompt, buildWriterPrompt, personalMaterial, writerSystemPrompt } from './prompt.js';
import { checkedVersion, writerIssues } from './check.js';
import { findReferences } from './references.js';
import { readNotes } from './notes.js';

const MAX_ID_CHARS = 200;
const MAX_SOURCE_LINKS = 60;
const EDITOR = 'draft-writer';
/**
 * How long each try may take, its retries included. Together with reading the
 * page they fit inside the job's fifteen minutes, so a slow second try cannot
 * take the first article down with it.
 */
const FIRST_TRY_MS = 8 * 60 * 1000;
const SECOND_TRY_MS = 4 * 60 * 1000;

/** The payload rule: `{ contentId }`. */
export function parseWriteDraftPayload(payload) {
  const contentId = typeof payload?.contentId === 'string' ? payload.contentId.trim() : '';
  if (!contentId) return { error: 'contentId is required.' };
  if (contentId.length > MAX_ID_CHARS) return { error: 'contentId is too long.' };
  return { value: { contentId } };
}

/** The page or draft the article is made from. */
async function materialFor(request, fields, deps) {
  if (request.mode === 'improve') {
    if (!fields.body.trim()) throw new JobFailedError('This draft has no text to improve yet.');
    if (fields.body.length > MAX_SOURCE_CHARS) throw new JobFailedError('This draft is too long for the writer to rewrite in one go. Nothing was changed.');
    return { source: { title: fields.title, subtitle: fields.subtitle, body: fields.body }, page: null };
  }
  const { env, log, signal } = deps;
  const page = await deps.scrapeToSource(request.url, { env, log, signal });
  return {
    source: { title: page.title, subtitle: page.description, body: page.markdown.slice(0, MAX_SOURCE_CHARS) },
    page: { url: request.url, title: page.title.slice(0, 300), links: linksInDraft(page.markdown).slice(0, MAX_SOURCE_LINKS) },
  };
}

/** The voice, format and block rules, with the owner's Voice & profile settings. */
async function voiceFor({ request, fields, deps }) {
  const provider = inferProviderFromTags(fields.tags) || inferProviderFromUrl(`${request.url || ''} ${fields.title}`);
  const [prompts, profile, format] = await Promise.all([
    deps.config.loadForgePrompts(),
    deps.config.loadForgeProfile(),
    pickNextFormat(deps.store, 'content', provider),
  ]);
  const block = buildVoiceAndFormatBlock(provider, format, {
    masterPrompt: prompts.masterPrompt,
    extraBanned: prompts.extraBannedPhrases,
    styleRules: prompts.styleRules,
  });
  // The owner's own description of what they care about: a point of view, not
  // a story, so it is background here and never counts as a personal detail.
  return profile.wordSoup ? `${block}\n\nWhat the author cares about (background only, not a story to tell):\n${profile.wordSoup.slice(0, 3000)}` : block;
}

/** One article, checked, with one second try at what code cannot fix. */
async function writeVersion({ request, fields, material, notes, deps }) {
  const { ai, signal } = deps;
  const personal = personalMaterial(request.answers, notes);
  const hasPersonal = Boolean(personal);
  const systemPrompt = writerSystemPrompt({ mode: request.mode, voiceBlock: await voiceFor({ request, fields, deps }), hasPersonal });
  const prompt = buildWriterPrompt({ mode: request.mode, source: material.source, personal });
  // An improved draft may already hold the author's own links and stories, and those are theirs to keep.
  const original = request.mode === 'improve' ? fields.body : '';
  const ask = async (text, limitMs) => {
    const within = AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(limitMs)]);
    const answer = await ai.generateJsonResponse({ prompt: text, systemPrompt, purpose: 'draft', feature: 'draftWriter', signal: within });
    return checkedVersion(answer, { keepLinksOf: original });
  };
  const issuesOf = (version) => writerIssues(version, { hasPersonal, original });

  const first = await ask(prompt, FIRST_TRY_MS);
  const issues = issuesOf(first);
  if (!issues.length) return { version: first, issues };
  try {
    const second = await ask(buildFixPrompt({ prompt, answer: first, issues }), SECOND_TRY_MS);
    const left = issuesOf(second);
    return left.length <= issues.length ? { version: second, issues: left } : { version: first, issues };
  } catch (error) {
    // The first article is good enough to show; a failed second try is not a reason to lose it.
    if (signal?.aborted) throw error;
    return { version: first, issues };
  }
}

/** The draft's fields with the new article in them; a title or subtitle the owner typed stays. */
function filledFields(fields, version, madeUpTitle) {
  const replaceTitle = Boolean(madeUpTitle) && fields.title === madeUpTitle;
  return {
    ...fields,
    title: replaceTitle && version.title ? version.title : fields.title,
    subtitle: fields.subtitle || version.subtitle,
    tags: fields.tags.length ? fields.tags : version.tags,
    body: version.body,
  };
}

/** A finished request keeps no note ids: they were for that one run. */
const spent = (request) => (request.noteIds ? { ...request, noteIds: [] } : request);

async function runWriter({ doc, etag, record, deps }) {
  const { store, now, contentId } = deps;
  const { request } = record;
  const { fields } = toDraftView(doc);
  const notes = await readNotes(request.noteIds, deps);
  const material = await materialFor(request, fields, deps);
  const { version, issues } = await writeVersion({ request, fields, material, notes, deps });

  const finishedAt = now().toISOString();
  const done = { ...record, status: 'complete', request: spent(request), error: null, issues: [], finishedAt, ...(material.page && { source: material.page }) };
  const wasEmpty = request.mode === 'write' && !fields.body.trim();
  if (wasEmpty) {
    try {
      await store.patchDoc(
        'content',
        contentId,
        {
          ...buildDraftUpdate(filledFields(fields, version, request.madeUpTitle), { current: doc, editor: EDITOR, now }),
          draftWriter: { ...done, suggestion: null, issues },
        },
        { ifMatch: etag }
      );
      return { applied: true, issues: issues.length };
    } catch (error) {
      if (!isPreconditionFailed(error)) throw error;
    }
  }
  await finish(deps, { ...done, suggestion: { ...version, issues, createdAt: finishedAt } });
  return { applied: false, issues: issues.length };
}

async function runReferences({ doc, record, deps }) {
  const { fields } = toDraftView(doc);
  const { ai, fetchPage, signal, log, now } = deps;
  const found = await findReferences({ doc, title: fields.title, tags: fields.tags, links: record.request.links, ai, fetchPage, signal, log });
  await finish(deps, { ...record, status: 'complete', error: null, finishedAt: now().toISOString(), references: found.references, referencesNote: found.note });
  return { references: found.references.length };
}

/**
 * @param {object} payload
 * @param {object} deps - store { readDoc, patchDoc, queryDocs }, ai, config, env, job, now, signal, log,
 *   and scrapeToSource and fetchPage for tests
 * @returns {Promise<object>} the job's small result: counts, never text
 */
export async function runWriteDraftJob(payload, { now = () => new Date(), env = process.env, job = {}, ...rest }) {
  const parsed = parseWriteDraftPayload(payload);
  if (parsed.error) throw new JobFailedError(parsed.error);
  const { contentId } = parsed.value;
  const deps = { scrapeToSource, ...rest, env, now, contentId, jobId: job?.id || null };
  const { doc, record, etag } = await start(deps);

  try {
    const run = record.request.mode === 'references' ? runReferences : runWriter;
    const result = await run({ doc, etag, record, deps });
    deps.log?.log?.(`draft-writer: ${record.request.mode} finished (${result.issues ?? 0} issues, ${result.references ?? 0} references)`);
    return { contentId, mode: record.request.mode, ...result };
  } catch (error) {
    const sentence = storedFailure(error, 'The writer could not finish. Your draft was not changed.');
    try {
      await keep(deps, { ...record, request: spent(record.request), status: 'failed', error: sentence, finishedAt: now().toISOString() });
    } catch {
      // A write after the job's own time limit is refused; the page then reads
      // a run that never ended as failed (model.js writerView).
    }
    throw error;
  }
}
