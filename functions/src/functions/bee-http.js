/**
 * bee-http.js — the Bee view's routes and the voice note timer (ADR 0058).
 * Registration only: what each route does is in lib/bee/waiting.js and
 * review.js, the run in lib/bee/collector.js. Every route asks for the Second Brain's owner.
 */
import { app } from '@azure/functions';
import { httpRouteByMethod } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import * as store from '../lib/cosmos-client.js';
import { createBrainRepository, cosmosBrainBatch } from '../lib/brain/repository.js';
import { createSourceService } from '../lib/brain/sources.js';
import { collectVoiceNotes } from '../lib/bee/collector.js';
import { beeClient, createBeeHandlers } from '../lib/bee/handlers.js';
import { createNotifier } from '../lib/notify.js';
import { logDisabledSkip } from '../lib/timers/flag-gate.js';
import { timerIsOn } from '../lib/timers/timer-switches.js';

const TIMER_NAME = 'collectBeeNotes';
const TIMER_FLAG = 'COLLECT_BEE_NOTES';

const repository = () => createBrainRepository(store, process.env.BRAIN_OWNER_OID || 'unconfigured', cosmosBrainBatch);
const handlers = (context) =>
  createBeeHandlers({ guard: getDefaultGuard(), repo: repository(), timerOn: () => timerIsOn(TIMER_FLAG, { store, log: context }), log: context });

const routes = [
  ['cmsBrainBee', '', { GET: 'overview' }],
  ['cmsBrainBeeWaiting', '/waiting', { GET: 'waiting' }],
  ['cmsBrainBeeConversation', '/conversations/{id}', { GET: 'conversation', POST: 'decideConversation' }],
  ['cmsBrainBeeVoiceNote', '/voice-notes/{id}', { POST: 'decideVoiceNote' }],
  ['cmsBrainBeeHoldWords', '/hold-words', { PUT: 'saveHoldWords' }],
  ['cmsBrainBeeCollect', '/collect', { POST: 'collectNow' }],
  ['cmsBrainBeeErase', '/erase/{id}', { POST: 'eraseNote' }],
];
for (const [name, path, methods] of routes) {
  httpRouteByMethod(name, {
    authLevel: 'anonymous',
    route: `cms/brain/bee${path}`,
    handlers: Object.fromEntries(
      Object.entries(methods).map(([method, action]) => [method, (request, context) => handlers(context)[action](request, context)])
    ),
  });
}

/**
 * New voice notes, every 30 minutes. It runs when Second Brain is on, the
 * timers' master switch and its own are on (lib/timers/timer-switches.js),
 * and the token is set. A failure at Bee is kept for the Bee view to say and
 * logged by its code; anything else is a failed run like any other.
 */
app.timer(TIMER_NAME, {
  schedule: '0 */30 * * * *',
  runOnStartup: false,
  handler: async (_timer, context) => {
    const { env } = process;
    if (env.BRAIN_ENABLED !== 'true' || !env.BRAIN_OWNER_OID || !env.BRAIN_OWNER_TENANT_ID) return;
    if (!(await timerIsOn(TIMER_FLAG, { store, log: context }))) {
      logDisabledSkip(context, TIMER_NAME);
      return;
    }
    const client = beeClient(env);
    if (!client) return;
    const repo = repository();
    const run = await collectVoiceNotes({ repo, sources: createSourceService(repo), client, notify: (alert) => createNotifier({ store, log: context }).notifyTelegram(alert) });
    if (run.reason) context.warn(`[${TIMER_NAME}] did not finish: ${run.reason}`);
  },
});
