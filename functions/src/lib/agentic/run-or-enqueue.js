/**
 * agentic/run-or-enqueue.js — the one helper every caller of a queueable AI
 * task goes through (ADR 0052, section 1).
 *
 * It reads the task's engine and runs ONE of two callbacks:
 *
 *   - `cloud({ engineOverride })` when the engine is cloud, or when the
 *     engine is Agentic AI and the caller asked for a cloud run
 *     (`engineOverride: 'cloud'`, which only the Run on cloud once route
 *     sends). The callback hands `engineOverride` to the router, which reads
 *     the engine again and refuses on its own if the two disagree.
 *   - `agentic()` when the engine is Agentic AI: the caller queues a job
 *     instead. A caller with no `agentic` callback (an agent key's request,
 *     for example) gets AgenticEngineSelectedError, and nothing is queued.
 *
 * An engine that cannot be read is AgenticEngineUnknownError: never cloud.
 * A source-scan test (agentic/source-scan.test.js) holds every call site of a
 * queueable task to this helper.
 */
import { AgenticEngineSelectedError, engineForTask } from './engine.js';

/**
 * @param {object} args
 * @param {{ readDoc: Function }} args.store
 * @param {string} args.task - a key of ai/tasks.js
 * @param {'cloud'|null} [args.engineOverride]
 * @param {(opts: { engineOverride: 'cloud'|null }) => Promise<unknown>} args.cloud
 * @param {(() => Promise<unknown>)|null} [args.agentic]
 * @returns {Promise<{ engine: 'cloud'|'agentic', result: unknown }>}
 */
export async function runOrEnqueue({ store, task, engineOverride = null, cloud, agentic = null }) {
  const override = engineOverride === 'cloud' ? 'cloud' : null;
  const engine = await engineForTask(store, task);
  if (engine === 'agentic' && override !== 'cloud') {
    if (typeof agentic !== 'function') throw new AgenticEngineSelectedError(task);
    return { engine: 'agentic', result: await agentic() };
  }
  return { engine: 'cloud', result: await cloud({ engineOverride: engine === 'agentic' ? override : null }) };
}
