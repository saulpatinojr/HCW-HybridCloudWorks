/**
 * agentic/engine.js — which engine each queueable AI task runs on (ADR 0052,
 * section 1), and the two errors that refuse a call the engine does not allow.
 *
 * WHAT AN ENGINE IS. A task marked `queueable: true` in ai/tasks.js may run on
 * one of two engines: `cloud` (the default, the router's providers, as today)
 * or `agentic` (Agentic AI: the model on the owner's own computer, which takes
 * a queued job through a worker and answers later). The choice is kept in one
 * document of its own, `admin_settings/agentic-engine`:
 *
 *   { id: 'agentic-engine', version: 1, tasks: { socialCaption: 'agentic' },
 *     updatedAt, updatedBy }
 *
 * WHY ITS OWN DOCUMENT. The AI Engine's selection document (`ai-routing`) is
 * rebuilt on every save by a function that drops what it does not know, so an
 * engine kept there would be removed by a save from an older website build,
 * and the task would go back to cloud with nothing on screen. This document
 * is written only by the engine picker's route (super_admin), never by the
 * selection save.
 *
 * AN UNKNOWN ENGINE IS NEVER READ AS CLOUD. A missing document means every
 * task is on cloud (nothing was ever chosen). A read that FAILS is different:
 * the engine is unknown, and a call for a queueable task is refused
 * (AgenticEngineUnknownError), so a hiccup cannot quietly send work the owner
 * put on the local model to a cloud model.
 *
 * This module imports no Cosmos client: callers hand it a store with readDoc.
 */
import { SETTINGS_CONTAINER } from '../ai/containers.js';
import { QUEUEABLE_TASKS, isQueueableTask } from '../ai/tasks.js';
import { AuthoredError } from '../http/error-response.js';

export const ENGINE_DOC_ID = 'agentic-engine';
export const ENGINE_CONTAINER = SETTINGS_CONTAINER;
export const ENGINE_DOC_VERSION = 1;

/** The two engines a queueable task may have. */
export const ENGINES = Object.freeze(['cloud', 'agentic']);
export const DEFAULT_ENGINE = 'cloud';

/**
 * The label a result carries, from one table so every screen shows the same
 * words (ADR 0052, section 8). A cloud result names the provider that served
 * it, through `cloudEngineLabel`.
 */
export const ENGINE_LABELS = Object.freeze({
  agentic: 'Agentic AI (local)',
  cloud: 'Cloud AI',
});

/** The provider names a cloud label shows. An unknown id is shown as it is. */
const CLOUD_PROVIDER_NAMES = Object.freeze({
  anthropic: 'Anthropic',
  foundry: 'Foundry',
  gemini: 'Gemini',
  nvidia: 'NVIDIA',
  openai: 'OpenAI',
});

/** "Cloud AI (Foundry)", or "Cloud AI" when the provider is not known. */
export function cloudEngineLabel(provider) {
  if (typeof provider !== 'string' || !/^[a-z0-9-]{1,40}$/.test(provider)) return ENGINE_LABELS.cloud;
  return `${ENGINE_LABELS.cloud} (${CLOUD_PROVIDER_NAMES[provider] || provider})`;
}

/** The task's engine is Agentic AI, and the call did not ask for a cloud run. */
export class AgenticEngineSelectedError extends AuthoredError {
  /** @param {string} task */
  constructor(task) {
    super(
      `The '${task}' AI task is set to run on Agentic AI, the model on the owner's computer. Queue it there, or use Run on cloud once.`,
      { code: 'agentic-engine-selected', status: 409 }
    );
    this.task = task;
  }
}

/** The engine document could not be read, so the task's engine is not known. */
export class AgenticEngineUnknownError extends AuthoredError {
  /** @param {string} task */
  constructor(task, cause = undefined) {
    super(
      `The engine setting for the '${task}' AI task could not be read, so the call was not made. Try again in a moment.`,
      { code: 'agentic-engine-unknown', status: 503, cause }
    );
    this.task = task;
  }
}

/** The stored engines, keeping only queueable tasks and known values. */
export function engineTasksOf(doc) {
  const stored = doc && typeof doc.tasks === 'object' && doc.tasks ? doc.tasks : {};
  const tasks = {};
  for (const task of QUEUEABLE_TASKS) {
    tasks[task] = ENGINES.includes(stored[task]) ? stored[task] : DEFAULT_ENGINE;
  }
  return tasks;
}

/**
 * The engine document, or null when there is none. Throws when the read
 * fails: the caller decides what an unknown engine means (it is never cloud).
 */
export async function readEngineDoc(store) {
  return (await store.readDoc(ENGINE_CONTAINER, ENGINE_DOC_ID, ENGINE_DOC_ID)) || null;
}

/**
 * The engine a task runs on. A task that is not queueable is always cloud,
 * without a read. Throws AgenticEngineUnknownError when the read fails.
 *
 * With no store (unit tests and tools that hand the router none) there is no
 * setting to read, and the task is on cloud, as every other router setting
 * falls back to the environment-only behaviour without a store.
 */
export async function engineForTask(store, task) {
  if (!isQueueableTask(task)) return DEFAULT_ENGINE;
  if (!store || typeof store.readDoc !== 'function') return DEFAULT_ENGINE;
  let doc;
  try {
    doc = await readEngineDoc(store);
  } catch (error) {
    throw new AgenticEngineUnknownError(task, error);
  }
  return engineTasksOf(doc)[task];
}

/**
 * The router's guard (router-chain.js chainDetails): refuse a call for a
 * queueable task whose engine is Agentic AI, unless the call carries
 * `engineOverride: 'cloud'`, and refuse any such call when the engine cannot
 * be read. A task that is not queueable is never read.
 */
export async function assertCloudAllowed(store, task, engineOverride = null) {
  if (!task || !isQueueableTask(task)) return;
  const engine = await engineForTask(store, task);
  if (engine === 'agentic' && engineOverride !== 'cloud') throw new AgenticEngineSelectedError(task);
}
