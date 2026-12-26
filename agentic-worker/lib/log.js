/**
 * The worker's own log: one line per thing it did, kept on the worker's computer
 * (the job contract, section 6). It says what happened and how long it took. It
 * never holds the prompt, the model's answer, the worker token or the model's key.
 *
 * That is enforced here, not left to each caller. A line is an event name from a
 * fixed list and a few named fields; a field whose name is not on the list is
 * dropped, and a field value must be a number, a boolean or a short plain word
 * (letters, digits and . _ : / -). Anything else, such as a sentence, a token or a
 * piece of the prompt, is written as `[dropped]`. So a mistake in the worker can
 * at worst lose a field, never write a secret.
 *
 * The file is grown to about 1 MB, then renamed to `<name>.1` (replacing an older
 * one) and started again, so it never fills the disk.
 */
import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { dirname } from 'node:path';

export const MAX_LOG_BYTES = 1_000_000;

/** Every event the worker may log. */
export const EVENTS = Object.freeze([
  'worker-started',
  'worker-stopping',
  'worker-stopped',
  'config-refused',
  'token-missing',
  'token-refused',
  'claim',
  'claim-failed',
  'idle',
  'rate-limited',
  'job-claimed',
  'job-unsupported',
  'heartbeat',
  'heartbeat-failed',
  'heartbeat-stopped',
  'lease-lost',
  'model-call',
  'model-failed',
  'result-sent',
  'result-retry',
  'result-given-up',
  'released',
  'release-failed',
  'wait',
]);

/** Every field a line may carry. */
export const FIELDS = Object.freeze([
  'status',
  'code',
  'jobId',
  'task',
  'contractVersion',
  'ms',
  'waitMs',
  'leaseMs',
  'attempt',
  'idleCount',
  'reason',
  'model',
  'version',
  'outputBytes',
  'inputTokens',
  'outputTokens',
]);

const PLAIN = /^[A-Za-z0-9._:/-]{1,100}$/;

/** A field value as it may be written, or `[dropped]`. */
export function safeValue(value) {
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'number') return Number.isFinite(value) ? String(Math.round(value)) : '[dropped]';
  if (typeof value === 'string' && PLAIN.test(value) && !value.startsWith('hcwaw_')) return value;
  return '[dropped]';
}

/** One log line: `<iso time> <level> <event> key=value ...`. */
export function formatLine(at, level, event, fields = {}) {
  const name = EVENTS.includes(event) ? event : 'unknown-event';
  const parts = [at.toISOString(), level, name];
  for (const key of FIELDS) {
    if (fields[key] !== undefined && fields[key] !== null) parts.push(`${key}=${safeValue(fields[key])}`);
  }
  return `${parts.join(' ')}\n`;
}

/**
 * A logger that writes to `path` (and, when `echo` is given, to that function too,
 * which is how an interactive run shows the lines on screen).
 *
 * @param {{ path?: string|null, echo?: (line: string) => void, now?: () => Date, fs?: object }} options
 */
export function createLogger({ path = null, echo = null, now = () => new Date(), fs = { appendFileSync, mkdirSync, renameSync, statSync } } = {}) {
  let ready = false;
  const write = (level, event, fields) => {
    const line = formatLine(now(), level, event, fields);
    if (echo) echo(line);
    if (!path) return;
    try {
      if (!ready) {
        fs.mkdirSync(dirname(path), { recursive: true });
        ready = true;
      }
      try {
        if (fs.statSync(path).size > MAX_LOG_BYTES) fs.renameSync(path, `${path}.1`);
      } catch {
        // No file yet: nothing to roll over.
      }
      fs.appendFileSync(path, line);
    } catch {
      // A log that cannot be written never stops the worker.
    }
  };
  return {
    info: (event, fields) => write('info', event, fields),
    warn: (event, fields) => write('warn', event, fields),
    error: (event, fields) => write('error', event, fields),
  };
}
