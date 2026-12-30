/**
 * How long an AI call may take (tasks.js, HOW LONG A CALL MAY TAKE).
 *
 * In the background: every task a job runs ends inside that job's own limit,
 * however slow the providers are. A call the job's limit cuts off is paid for
 * and leaves the owner nothing but "timed out".
 *
 * With somebody waiting: Claude gets three quarters when it writes a long text,
 * and the backup still has time.
 */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import '../../functions/forge-jobs.js';
import '../../functions/inspect-jobs.js';
import '../../functions/podcast-jobs.js';
import '../../functions/listen-and-learn-jobs.js';
import '../../functions/interviews-jobs.js';
import '../../functions/publish-jobs.js';
import '../../functions/deep-review-jobs.js';
import '../../functions/write-draft-jobs.js';
import { getJobType } from '../job-model.js';
import { PASS_TIMEOUT_MS } from '../interviews/draft-pass.js';
import { createAiRouter } from './router.js';
import { AI_TASKS, TASK_NAMES } from './tasks.js';
import { claudeWritesChars, leaderReserveMs, leaderShareMs } from './time-budget.js';

const limitOf = (type) => getJobType(type).timeoutMs;
const ms = (task) => AI_TASKS[task].backgroundMs;

const ENV = { ANTHROPIC_API_KEY: 'a', OPENAI_API_KEY: 'o', NVIDIA_API_KEY: 'n', FOUNDRY_ENDPOINT: 'https://ais-test.openai.azure.com/' };
const HOSTS = { 'api.anthropic.com': 'anthropic', 'api.openai.com': 'openai', 'integrate.api.nvidia.com': 'nvidia', 'ais-test.openai.azure.com': 'foundry' };
const ok = (body) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });

/** A router whose providers do what `behave(provider)` says: 'hang', or `[ms, response]`. `sent` notes each attempt. */
function slowRouter(behave, { selection = null } = {}) {
  const sent = [];
  const startedAt = Date.now();
  const fetchImpl = (url, init) =>
    new Promise((resolve, reject) => {
      const provider = HOSTS[new URL(url).host];
      const attempt = { provider, at: Date.now() - startedAt };
      sent.push(attempt);
      const does = behave(provider);
      const timer = does === 'hang' ? null : setTimeout(() => resolve(does[1]), does[0]);
      init.signal.addEventListener('abort', () => {
        clearTimeout(timer);
        attempt.lasted = Date.now() - startedAt - attempt.at;
        reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
      });
    });
  const store = selection && {
    readDoc: async (_c, id) => (id === 'ai-routing' ? selection : null),
    queryDocs: async () => [],
    upsertDoc: async (_c, row) => row,
  };
  const router = createAiRouter({
    env: ENV,
    fetch: fetchImpl,
    log: { warn: () => {} },
    getToken: async () => ({ token: 'tok', expiresOnTimestamp: Date.now() + 3_600_000 }),
    ...(store ? { store } : {}),
  });
  return { router, sent };
}

/** How long a call took on the clock, whatever came of it. */
async function timeOf(call) {
  const startedAt = Date.now();
  const ended = call().then(
    () => Date.now() - startedAt,
    () => Date.now() - startedAt
  );
  await vi.advanceTimersByTimeAsync(3_600_000);
  return ended;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('a background task ends inside its job', () => {
  // What one piece of work asks for, one after the other, at its worst. An
  // episode also needs time for its audio (three minutes here), and the Deep
  // review for its source check.
  it.each([
    ['forge-article', ms('forgeDrafting') + ms('forgeGrading')],
    ['forge-from-url', ms('forgeDrafting') + ms('forgeGrading')],
    ['batch-inspect', ms('inspector') + 5 * ms('altText') + ms('critique')],
    ['voice-calibration', ms('voiceCalibration')],
    ['build-newsletter-issue', ms('forgeDrafting')],
    ['generate-podcast-transcript', ms('podcastScript') + 180_000],
    ['generate-podcast-transcript-from-recording', ms('podcastScript') + 180_000],
    ['generate-listen-and-learn', ms('listenAndLearn') + 180_000],
    ['interview-draft', PASS_TIMEOUT_MS],
    ['publish-content', ms('socialCaption')],
    ['deep-review', ms('deepReview') + 8 * 60_000],
    // Reading the page (two minutes here), the article, and the second try's own four minutes (draft-writer/job.js).
    ['write-draft', 120_000 + ms('draftWriter') + 4 * 60_000],
  ])('%s', (type, worst) => {
    expect(worst).toBeLessThan(limitOf(type));
  });

  it('one interview pass ends inside its three minutes', () => {
    expect(ms('interviewDrafting')).toBeLessThan(PASS_TIMEOUT_MS);
  });

  const BACKGROUND = TASK_NAMES.filter((task) => AI_TASKS[task].backgroundMs);

  it('every task Claude leads has a limit, except the ones that always have somebody waiting', () => {
    const without = TASK_NAMES.filter((task) => AI_TASKS[task].defaultChain?.[0]?.provider === 'anthropic' && !AI_TASKS[task].backgroundMs);
    // The two that read the web have their own (claude-research.js RESEARCH_TOTAL_MS).
    expect(without).toEqual(['deepReviewSources', 'sourceGrounding', 'forgeAssist']);
  });

  it.each(BACKGROUND)('%s: the limit holds when no provider answers', async (task) => {
    const { router } = slowRouter(() => 'hang');
    expect(await timeOf(() => router.generateJsonResponse({ prompt: 'x', feature: task }))).toBeLessThanOrEqual(ms(task));
  });

  it.each(BACKGROUND)('%s: the limit holds when late answers are malformed and have to be repaired', async (task) => {
    const { router } = slowRouter((provider) =>
      provider === 'anthropic'
        ? 'hang'
        : [55_000, ok({ choices: [{ message: { content: 'not json' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } })]
    );
    expect(await timeOf(() => router.generateJsonResponse({ prompt: 'x', feature: task }))).toBeLessThanOrEqual(ms(task));
  });

  it('the limit holds whatever order the owner saves', async () => {
    const selection = {
      id: 'ai-routing',
      version: 2,
      claudeFirst: '2026-12-26',
      global: { priority: ['nvidia', 'openai', 'foundry', 'anthropic'].map((provider) => ({ provider, model: null })) },
      tasks: { podcastScript: { mode: 'global' } },
      updatedAt: 'r1',
    };
    const { router, sent } = slowRouter(() => 'hang', { selection });
    expect(await timeOf(() => router.generateTextResponse({ prompt: 'x', feature: 'podcastScript' }))).toBeLessThanOrEqual(ms('podcastScript'));
    expect(sent[0].provider).toBe('nvidia');
  });

  /** How long each attempt of a task lasted when no provider answers, by provider. */
  const hangs = async (feature) => {
    const { router, sent } = slowRouter(() => 'hang');
    await timeOf(() => router.generateJsonResponse({ prompt: 'x', feature }));
    const lasted = (provider) => sent.filter((a) => a.provider === provider).map((a) => a.lasted);
    return { claude: lasted('anthropic'), backup: lasted('foundry') };
  };

  it("the three-minute attempt is Claude's alone: the backup of a task that reads and judges keeps its minute", async () => {
    expect(await hangs('forgeGrading')).toEqual({ claude: [180_000], backup: [60_000, 60_000, 60_000] });
  });

  // A whole long text does not fit a chat reply's minute (tasks.js LONG_WRITING).
  it.each([
    ['forgeDrafting', [120_000, 98_000]],
    ['listenAndLearn', [120_000, 98_000]],
    ['podcastScript', [120_000, 58_000]],
  ])('%s: the backup of a long text gets two minutes, and a second attempt in what is left', async (task, backup) => {
    expect(await hangs(task)).toEqual({ claude: [180_000], backup });
  });

  it('no task gives its backup less than the ordinary minute', () => {
    for (const task of TASK_NAMES) {
      expect(AI_TASKS[task].backupAttemptTimeoutMs ?? 60_000, task).toBeGreaterThanOrEqual(60_000);
    }
  });
});

describe('somebody is waiting for a long text', () => {
  const attempts = async (feature, budgetMs) => {
    const { router, sent } = slowRouter(() => 'hang');
    const took = await timeOf(() => router.generateTextResponse({ prompt: 'x', feature, budgetMs }));
    expect(took).toBeLessThanOrEqual(budgetMs);
    return sent.map((a) => [a.provider, a.lasted]);
  };

  it('Claude gets three quarters and the backup the rest', async () => {
    expect(await attempts('forgeDrafting', 80_000)).toEqual([['anthropic', 60_000], ['foundry', 20_000]]);
    // More than the ordinary minute, because a cut-off draft is worth nothing.
    expect(await attempts('forgeAssist', 85_000)).toEqual([['anthropic', 63_750], ['foundry', 21_250]]);
  });

  it('a short budget still leaves the backup one attempt', async () => {
    expect(await attempts('forgeDrafting', 14_000)).toEqual([['anthropic', 9_000], ['foundry', 5_000]]);
  });

  it('a short answer keeps the half', async () => {
    expect(await attempts('telegram', 40_000)).toEqual([['anthropic', 20_000], ['foundry', 20_000]]);
  });

  it('the share, the reserve and what Claude can write in it', () => {
    expect(leaderReserveMs(80_000, 0.75)).toBe(20_000);
    expect(leaderReserveMs(14_000, 0.75)).toBe(5_000);
    expect(leaderShareMs(80_000, 0.75)).toBe(60_000);
    // 55 s at 60 tokens a second: about 2,200 words at six characters a word.
    expect(claudeWritesChars(60_000)).toBe(13_200);
    expect(claudeWritesChars(1_000)).toBe(0);
  });
});
