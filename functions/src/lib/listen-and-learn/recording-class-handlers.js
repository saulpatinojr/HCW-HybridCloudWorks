/**
 * The route behind "Make an audio class" on a recording (recording-class.js).
 *
 * Editor, like the podcast's own "script this recording" route: it queues a
 * draft, and publishing stays a separate, publisher-only step. It is not in
 * the agent keys' table, so every agent key is refused: recordings are closed
 * to them.
 */
import { JOBS_CONTAINER } from '../jobs.js';
import { recordingRefusal } from '../podcast/recording-handlers.js';
import { EPISODE_CONTAINER, setId } from './publish.js';
import { json, parseBody } from './handlers-shared.js';
import {
  RECORDING_CLASS_JOB_TYPE,
  classJobPayload,
  existingClass,
  parseRecordingClassPayload,
} from './recording-class.js';

/** A queued or running job older than this has died and does not hold a new one back. */
const JOB_STILL_COUNTS_MS = 60 * 60 * 1000;

/** The job already making this class, or null. */
async function jobInFlight({ store, stamp }, { platform, examCode, recording }) {
  const [field, id] = Object.entries(recording)[0];
  const [job] = await store.queryDocs(
    JOBS_CONTAINER,
    `SELECT TOP 1 c.id FROM c WHERE c.type = @type AND c.status IN ('queued', 'running') AND c.createdAt > @since AND c.payload.platform = @platform AND c.payload.examCode = @examCode AND c.payload.${field} = @recording`,
    [
      { name: '@type', value: RECORDING_CLASS_JOB_TYPE },
      { name: '@since', value: new Date(Date.parse(stamp()) - JOB_STILL_COUNTS_MS).toISOString() },
      { name: '@platform', value: platform },
      { name: '@examCode', value: examCode },
      { name: '@recording', value: id },
    ]
  );
  return job || null;
}

/** The answer when there is nothing to queue: made, not allowed, or being made. Null to go on. */
async function alreadyAnswered(ctx, value) {
  const doc = await ctx.store.readDoc(EPISODE_CONTAINER, value.areaSlug, setId(value.platform, value.examCode));
  const found = existingClass(doc, value);
  if (found?.refused) return json(409, { error: found.refused, code: 'class_is_live' });
  if (found) return json(200, { ok: true, alreadyMade: true, ...found.made });
  const job = await jobInFlight(ctx, value);
  if (!job) return null;
  return json(202, {
    ok: true,
    jobId: job.id,
    type: RECORDING_CLASS_JOB_TYPE,
    status: 'queued',
    poll: `getJob?jobId=${job.id}`,
    areaSlug: value.areaSlug,
    alreadyQueued: true,
  });
}

/**
 * POST /api/cms/listen-and-learn/from-recording
 * `{ platform, examCode, recordingId | storedRecordingId, title?, certTitle?, certSlug?, again? }`
 */
export const generateFromRecording = (ctx) =>
  ctx.guarded(
    'editor',
    'generateClassFromRecording',
    'Failed to queue the audio class',
    async ({ request, context, auth, io }) => {
      const read = parseBody(await request.json().catch(() => null), parseRecordingClassPayload);
      if (!read.ok) return json(read.status, { error: read.error });
      const value = read.parsed;

      const refused = await recordingRefusal(ctx, value.recording);
      if (refused) return json(refused.status, { error: refused.error });
      const answered = await alreadyAnswered(ctx, value);
      if (answered) return answered;

      if (typeof io.enqueue !== 'function') {
        context.error?.('generateClassFromRecording: no queue output wired');
        return json(500, { error: 'Job queue is not configured' });
      }
      const response = await ctx.queueJob({
        type: RECORDING_CLASS_JOB_TYPE,
        payload: classJobPayload(value),
        user: auth.user,
        enqueue: io.enqueue,
        extra: { areaSlug: value.areaSlug },
      });
      context.log?.('generateClassFromRecording: queued');
      return response;
    }
  );
