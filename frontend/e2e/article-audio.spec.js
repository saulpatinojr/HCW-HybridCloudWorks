import { readFileSync } from 'node:fs';
import { test, expect } from './fixtures/entra.js';

/**
 * Listening, in a real browser and under the site's own security header
 * (ADR 0056). A unit test cannot show either thing that matters here: that
 * the header lets the browser play sound this page read with the owner's
 * sign-in, and that a reader's player really plays.
 *
 * The sound is a second of silence made here. Every title and id is made up.
 */

const CSP = JSON.parse(
  readFileSync(new URL('../staticwebapp.config.json', import.meta.url), 'utf8')
).globalHeaders['Content-Security-Policy'];
const TAKE = '20261226093000a1b2c3';
const LISTEN = `/api/public/article-audio/content-1/${TAKE}`;

/** Two seconds of silence as a WAV: the browser reads a sound's kind from its bytes. */
function silence() {
  const data = Buffer.alloc(16000 * 2);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(8000, 24);
  head.writeUInt32LE(16000, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

/** Every page with the header the site is served with, and one route that answers sound. */
async function serve(page, soundPath) {
  await page.route(
    (url) => url.pathname.endsWith(soundPath),
    (route) => route.fulfill({ status: 200, contentType: 'audio/mpeg', body: silence() })
  );
  await page.route(
    (url) => url.port !== '' && !url.pathname.startsWith('/api/'),
    async (route) => {
      if (route.request().resourceType() !== 'document') return route.fallback();
      const response = await route.fetch();
      return route.fulfill({
        response,
        headers: { ...response.headers(), 'content-security-policy': CSP },
      });
    }
  );
}

/** Whether a player has loaded its sound: its length is known and nothing failed. */
const loaded = (player) =>
  player.evaluate(
    (audio) =>
      new Promise((resolve) => {
        const answer = () =>
          resolve({ seconds: Math.round(audio.duration), error: audio.error?.code });
        if (audio.readyState >= 1 || audio.error) answer();
        audio.addEventListener('loadedmetadata', answer);
        audio.addEventListener('error', answer);
      })
  );

const noSidewaysScroll = async (page) => {
  const [wide, seen] = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.clientWidth,
  ]);
  expect(wide).toBeLessThanOrEqual(seen);
};

test('a reader can play the audio at the top of an article', async ({ page, identity }) => {
  await serve(page, LISTEN);
  identity.answerApi('public/content/example-article', {
    item: {
      id: 'content-1',
      type: 'blog',
      Title: 'Example article',
      Summary: 'A made-up summary.',
      blogDraft: '## First part\n\nSome made-up words.',
      publishedDate: '2026-12-01',
      listenAudio: { url: LISTEN, durationSeconds: 372 },
    },
  });
  await page.goto('/azure/blog/example-article');
  const box = page.getByRole('region', { name: 'Listen to this article' });
  await expect(box.getByText('Listen to this article · 6 min')).toBeVisible();
  await expect(box.getByText('This audio is made with AI.')).toBeVisible();
  const player = box.getByLabel('Article audio');
  await player.evaluate((audio) => audio.play());
  await expect.poll(() => player.evaluate((audio) => audio.currentTime)).toBeGreaterThan(0);
  await noSidewaysScroll(page);
});

test('the owner can hear audio that is not live yet, and is told what a new one costs', async ({
  page,
  identity,
}) => {
  await serve(page, `/takes/${TAKE}`);
  identity.answerApi('cms/content', {
    items: [
      {
        id: 'content-1',
        type: 'blog',
        Title: 'Example article',
        contentStatus: 'published',
        Live: true,
        slug: 'example-article',
        'Cloud Provider': 'Azure',
      },
    ],
  });
  identity.answerApi('cms/article-audio/content-1', {
    ok: true,
    canMake: true,
    reason: null,
    text: { characters: 5200, creditsNeeded: 5200, leftOut: { codeBlocks: 2, tables: 1 } },
    month: { creditsUsed: 1000, creditsAllowed: 20000 },
    plan: { creditsLeft: 90000, creditsError: null },
    voiceId: 'OwnVoice000000000001',
    run: null,
    take: { id: TAKE, durationSeconds: 2, outOfDate: false, licenceProblem: null },
    live: null,
  });
  identity.answerApi('cms/calendar-alerts', { alerts: [], today: '2026-12-26' });
  await identity.signIn('/admin/live-pages');
  await page.getByRole('button', { name: 'Audio', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Listen to this article' });
  await expect(dialog.getByText('5,200 credits')).toBeVisible();
  // Fails if: `blob:` leaves media-src in staticwebapp.config.json.
  await dialog.getByRole('button', { name: /^Load audio/ }).click();
  const player = dialog.locator('audio');
  await expect(player).toBeVisible();
  expect(await loaded(player)).toEqual({ seconds: 2, error: undefined });
  await expect(dialog.getByRole('button', { name: 'Put it live' })).toBeEnabled();
  await noSidewaysScroll(page);
});

test('the Audio settings hold the article voice and the intro music, and the music plays', async ({
  page,
  identity,
}) => {
  await serve(page, `/tracks/${TAKE}`);
  const setting = (name, value) => ({
    success: true,
    setting: name,
    value,
    exists: true,
    stored: 'valid',
    updatedAt: '2026-12-26T09:00:00.000Z',
  });
  const own = 'OwnVoice000000000001';
  const old = 'DefaultVoice00000001';
  identity.answerApi(
    'cms/platform-settings/podcast-feeds',
    setting('podcast-feeds', { feeds: [] })
  );
  identity.answerApi(
    'cms/platform-settings/podcast-voices',
    setting('podcast-voices', { Maya: old, Elena: own })
  );
  identity.answerApi(
    'cms/platform-settings/learning-voices',
    setting('learning-voices', { Maya: '', Elena: '' })
  );
  identity.answerApi(
    'cms/platform-settings/article-voice',
    setting('article-voice', { voiceId: own, monthlyCredits: 20000 })
  );
  identity.answerApi('cms/podcast/elevenlabs', {
    success: true,
    configured: true,
    subscription: null,
  });
  identity.answerApi('cms/podcast/elevenlabs/voices', {
    success: true,
    configured: true,
    voices: [
      { voiceId: old, name: 'Example default', type: 'default', usable: true, labels: {} },
      { voiceId: own, name: 'My voice', type: 'own', usable: true, labels: {} },
    ],
  });
  identity.answerApi('cms/intro-music', {
    ok: true,
    intro: {
      run: null,
      draft: null,
      saved: { id: TAKE, prompt: 'Warm piano with a soft beat', durationSeconds: 5 },
      useFor: { podcast: true, learning: false },
      limits: {
        minSeconds: 3,
        maxSeconds: 10,
        minPrompt: 10,
        maxPrompt: 500,
        creditsPerSecond: 15,
      },
    },
  });
  identity.answerApi('cms/calendar-alerts', { alerts: [], today: '2026-12-26' });
  await identity.signIn('/admin/platform-settings');
  await expect(page.getByRole('heading', { name: 'All settings' })).toBeVisible();
  await page.goto('/admin/platform-settings?tab=audio');
  await expect(page.getByLabel('Voice for articles', { exact: true })).toHaveValue(own);
  await expect(page.getByText(/This is an ElevenLabs Default voice/)).toBeVisible();
  await expect(page.getByRole('switch', { name: 'New podcast episodes' })).toBeChecked();
  const player = page.getByLabel('Saved music', { exact: true }).locator('audio');
  await player.scrollIntoViewIfNeeded();
  expect(await loaded(player)).toEqual({ seconds: 2, error: undefined });
  await noSidewaysScroll(page);
});

/** Six seconds as a WAV file: three of silence, then three of a tone. */
function musicFile() {
  const rate = 8000;
  const data = Buffer.alloc(rate * 6 * 2);
  for (let i = rate * 3; i < rate * 6; i += 1)
    data.writeInt16LE(Math.round(9000 * Math.sin((2 * Math.PI * 440 * i) / rate)), i * 2);
  const head = Buffer.from(silence().subarray(0, 44));
  head.writeUInt32LE(36 + data.length, 4);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

test('a part of the owner’s own file is cut in the browser and only that part is sent', async ({
  page,
  identity,
}) => {
  await serve(page, `/tracks/${TAKE}`);
  const intro = {
    run: null,
    draft: null,
    saved: null,
    canUpload: true,
    useFor: { podcast: false, learning: false },
    limits: { minSeconds: 3, maxSeconds: 10, minPrompt: 10, maxPrompt: 500, creditsPerSecond: 15 },
  };
  const draft = { id: TAKE, source: 'upload', prompt: '', description: null, durationSeconds: 3 };
  let sent = null;
  identity.answerApi('cms/calendar-alerts', { alerts: [], today: '2026-12-26' });
  identity.answerApi('cms/intro-music', { ok: true, intro });
  identity.answerApi('cms/intro-music/upload', (request) => {
    sent = request.postDataBuffer();
    return { ok: true, intro: { ...intro, draft } };
  });
  await identity.signIn('/admin/platform-settings');
  await expect(page.getByRole('heading', { name: 'All settings' })).toBeVisible();
  await page.goto('/admin/platform-settings?tab=audio');
  await page
    .getByLabel('Music file')
    .setInputFiles({ name: 'my-music.wav', mimeType: 'audio/wav', buffer: musicFile() });
  await expect(page.getByText('The file is 6 seconds long.')).toBeVisible();
  // Five seconds from the third do not fit in six.
  await page.getByLabel('Start at').fill('3');
  await expect(page.getByText(/file ends before this part/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Use this part' })).toBeDisabled();
  await page.getByLabel('Length').fill('3');
  expect(await loaded(page.getByLabel('The part you chose'))).toEqual({
    seconds: 3,
    error: undefined,
  });
  await noSidewaysScroll(page);
  await page.getByRole('button', { name: 'Use this part' }).click();
  await expect(page.getByText('From your own file')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Upload music' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Describe it' })).toBeEnabled();
  // Three seconds of one channel at 44,100 a second, and it is the tone, not the silence before it.
  expect(sent.length).toBe(3 * 44_100 * 2);
  let loudest = 0;
  for (let i = 0; i < 4410; i += 1) loudest = Math.max(loudest, Math.abs(sent.readInt16LE(i * 2)));
  expect(loudest).toBeGreaterThan(5000);
  await noSidewaysScroll(page);
});
