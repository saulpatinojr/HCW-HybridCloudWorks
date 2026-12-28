/**
 * The AI cover reads the Image Prompts library (ADR 0033). Before this the
 * change-feed trigger composed every cover from one hardcoded prompt no
 * matter what the admin had assigned, and the lineage fields on every
 * generated row were written empty. These pin the order of precedence
 * (override → library → built-in), the composition (primary prompt, hero
 * slot template, style rules, keyword matrix), and the lineage each row
 * carries.
 */
import { describe, it, expect, vi } from 'vitest';
import { buildImageReadinessReport } from '../cms/image-readiness.js';
import { createReplicateClient } from './ai-cover.js';
import {
  aiCoverBlobPath,
  compactStamp,
  createAiCoverGenerator,
  generatedImageRecordFields,
  resolveCoverPrompt,
} from './ai-cover.js';

const NOW = new Date('2026-10-03T09:30:15.000Z');
const now = () => NOW;

function memStore(containers = {}) {
  const data = Object.fromEntries(
    Object.entries(containers).map(([k, v]) => [k, new Map(v.map((d) => [d.id, d]))])
  );
  const get = (c) => (data[c] ||= new Map());
  return {
    data,
    readDoc: vi.fn(async (c, id) => get(c).get(id) || null),
    upsertDoc: vi.fn(async (c, doc) => {
      get(c).set(doc.id, doc);
      return doc;
    }),
    patchDoc: vi.fn(async (c, id, u) => {
      const next = { ...(get(c).get(id) || { id }), ...u };
      get(c).set(id, next);
      return next;
    }),
    replaceDocIfMatch: vi.fn(async (c, doc) => {
      const next = { ...doc, _etag: `${doc._etag || 'e'}+` };
      get(c).set(doc.id, next);
      return next;
    }),
    deleteDoc: vi.fn(async (c, id) => get(c).delete(id)),
    queryDocs: vi.fn(async (c) => [...get(c).values()]),
  };
}

const SET = {
  id: 'Azure Chibi',
  name: 'Azure Chibi',
  primaryPrompt: 'Chibi engineers building Azure services',
  styleRules: 'Soft gradients, isometric camera',
  negativePrompt: 'photorealism, text',
  aspectRatio: '1:1',
  version: 3,
};
const PROMPT = {
  id: 'Hero',
  name: 'Hero',
  setName: 'Azure Chibi',
  additionalParameters: 'one character in focus',
  slotTemplates: { hero: 'Wide establishing shot of the data centre' },
};
const CONTENT = {
  id: 'c1',
  Title: 'Scaling AKS with KEDA',
  summary: 'Event-driven autoscaling for Kubernetes on Azure.',
  'Cloud Provider': 'Azure',
  type: 'blog',
  altCoverImageTrigger: true,
  _etag: 'e',
};

describe('compactStamp / aiCoverBlobPath', () => {
  it('stamps the path with digits only, so regeneration never overwrites', () => {
    expect(compactStamp(NOW.toISOString())).toBe('20261003093015');
    expect(aiCoverBlobPath('c1', 'hero', NOW.toISOString())).toBe('c1-ai-hero-20261003093015.png');
  });
});

describe('resolveCoverPrompt', () => {
  it('uses the page-assigned set, with the hero slot template, style rules and keyword matrix', async () => {
    const store = memStore({
      image_prompt_sets: [SET],
      image_prompt_sets_prompts: [PROMPT],
      image_prompt_pages: [{ id: 'azure_blog', pagePath: '/azure/blog', setName: 'Azure Chibi', promptName: 'Hero' }],
      prompt_keyword_synonyms: [{ id: 'k8s', canonical: 'Kubernetes', patterns: ['aks', 'kubernetes'] }],
      prompt_keyword_augmentations: [
        { id: 'keda', label: 'KEDA', patterns: ['keda'], directive: 'Show a gauge needle swinging upward.' },
      ],
    });
    const resolved = await resolveCoverPrompt({ store }, CONTENT);
    expect(resolved.source).toBe('library');
    expect(resolved.aspectRatio).toBe('1:1');
    expect(resolved.prompt).toContain('Chibi engineers building Azure services');
    expect(resolved.prompt).toContain('Variation: one character in focus');
    expect(resolved.prompt).toContain('Slot composition: Wide establishing shot');
    expect(resolved.prompt).toContain('Subject: Scaling AKS with KEDA.');
    expect(resolved.prompt).toContain('Key concepts: Kubernetes.');
    expect(resolved.prompt).toContain('Show a gauge needle swinging upward.');
    expect(resolved.prompt).toContain('Style rules: Soft gradients');
    expect(resolved.prompt).toContain('Avoid: photorealism, text');
    expect(resolved.form).toBeNull();
    expect(resolved.lineage).toMatchObject({
      promptSetId: 'Azure Chibi',
      promptSet: 'Azure Chibi',
      promptName: 'Hero',
      promptTemplateVersion: 'Azure Chibi@v3',
      promptSource: 'page',
    });
  });

  it("prefers the document's own lineage over the page, and the override over both", async () => {
    const other = { ...SET, id: 'AWS Lego', name: 'AWS Lego', primaryPrompt: 'Lego builders on AWS' };
    const store = memStore({
      image_prompt_sets: [SET, other],
      image_prompt_pages: [{ id: 'azure_blog', pagePath: '/azure/blog', setName: 'Azure Chibi' }],
    });
    const own = await resolveCoverPrompt({ store }, { ...CONTENT, imagePromptSet: 'AWS Lego' });
    expect(own.lineage.promptSet).toBe('AWS Lego');
    expect(own.lineage.promptSource).toBe('content');

    const override = await resolveCoverPrompt(
      { store },
      { ...CONTENT, altCoverImagePrompt: 'Exactly this, verbatim' }
    );
    expect(override).toMatchObject({ prompt: 'Exactly this, verbatim', source: 'override' });
  });

  it('falls back to the house style when no set applies or the set is archived', async () => {
    const none = await resolveCoverPrompt({ store: memStore() }, CONTENT);
    expect(none.source).toBe('builtin');
    expect(none.lineage).toMatchObject({
      promptSet: 'Folio',
      promptName: 'House style',
      promptTemplateVersion: 'Folio@v1',
      promptSource: 'builtin',
    });
    expect(none.form).toMatchObject({ style: 'Folio', provider: 'azure', title: ['Scaling AKS with KEDA'], minis: [] });

    const archived = memStore({
      image_prompt_sets: [{ ...SET, archivedAt: '2026-09-01T00:00:00Z' }],
      image_prompt_pages: [{ id: 'azure_blog', pagePath: '/azure/blog', setName: 'Azure Chibi' }],
    });
    expect((await resolveCoverPrompt({ store: archived }, CONTENT)).source).toBe('builtin');
  });

  it('falls back to the house style when the library read throws: a cover is still owed', async () => {
    const store = memStore();
    store.readDoc = vi.fn(async () => {
      throw new Error('cosmos down');
    });
    const resolved = await resolveCoverPrompt({ store, log: { warn: vi.fn() } }, CONTENT);
    expect(resolved.source).toBe('builtin');
    expect(resolved.form.style).toBe('Folio');
  });

  it('sets aside the old built-in prompt the review page sends back as if it had been typed', async () => {
    const old =
      'Create a professional technical illustration in blue and white color scheme with a modern and corporate aesthetic. The scene features cute Lego minifigure-style characters collaborating to build cloud infrastructure.';
    const resolved = await resolveCoverPrompt({ store: memStore() }, { ...CONTENT, altCoverImagePrompt: old });
    expect(resolved.source).toBe('builtin');
  });

  it("fills in the form from the article, with the set's words and the keyword notes as standing notes", async () => {
    const ai = {
      generateJsonResponse: vi.fn(async () => ({ tag: 'Kubernetes', title: ['Scaling AKS', 'with KEDA'], object: 'thermometer' })),
    };
    const store = memStore({
      prompt_keyword_augmentations: [{ id: 'keda', patterns: ['keda'], directive: 'Show something that climbs.' }],
    });
    const resolved = await resolveCoverPrompt({ store, ai }, CONTENT);
    expect(resolved.form).toMatchObject({ tag: 'KUBERNETES', title: ['Scaling AKS', 'with KEDA'], object: 'thermometer', provider: 'azure' });
    expect(JSON.parse(resolved.lineage.detailsPrompt)).toEqual(resolved.form);
    const [call] = ai.generateJsonResponse.mock.calls[0];
    expect(call).toMatchObject({ feature: 'coverBrief' });
    expect(call.prompt).toContain('Show something that climbs.');
    expect(call.prompt).toContain('dry humor');
  });

  it('draws Neo-flat for an article that names it, and a copy of a house style in that style', async () => {
    const neo = await resolveCoverPrompt({ store: memStore() }, { ...CONTENT, imagePromptSet: 'Neo-flat' });
    expect(neo).toMatchObject({ source: 'library', form: { style: 'Neo-flat' }, lineage: { promptSet: 'Neo-flat' } });
    const copy = { ...SET, id: 'Mine', name: 'Mine', layout: 'folio' };
    const mine = await resolveCoverPrompt({ store: memStore({ image_prompt_sets: [copy] }) }, { ...CONTENT, imagePromptSet: 'Mine' });
    expect(mine.form.style).toBe('Folio');
    expect(mine.lineage.promptName).toBe('');
  });
});

describe('a form in the override box', () => {
  it('is drawn as it is, held to the article, with no model asked', async () => {
    const ai = { generateJsonResponse: vi.fn() };
    const altCoverImagePrompt = JSON.stringify({ style: 'Neo-flat', title: ['Scaling AKS', 'with KEDA'], object: 'speed-sign', stamp: 'HTTP 500' });
    const resolved = await resolveCoverPrompt({ store: memStore(), ai }, { ...CONTENT, altCoverImagePrompt });
    expect(ai.generateJsonResponse).not.toHaveBeenCalled();
    expect(resolved).toMatchObject({ source: 'override', form: { style: 'Neo-flat', object: 'speed-sign', provider: 'azure' }, lineage: { promptSet: 'Neo-flat' } });
    // The article has no HTTP 500 in it.
    expect(resolved.form.stamp).toBe('');
  });

  it('is refused, not sent to the image model, when it cannot be read', async () => {
    await expect(resolveCoverPrompt({ store: memStore() }, { ...CONTENT, altCoverImagePrompt: '{ "title": ' })).rejects.toThrow('not valid JSON');
  });
});

describe('createAiCoverGenerator in a house style', () => {
  const MINI = { after: 'scales on queue length', align: 'left', caption: 'A queue that waits.' };
  const PICTURES = [
    { slot: 'hero', buffer: Buffer.from('cover'), contentType: 'image/png' },
    { slot: 'square', buffer: Buffer.from('square'), contentType: 'image/png' },
    { slot: 'mini1', buffer: Buffer.from('mini'), contentType: 'image/png', mini: MINI },
  ];

  it('makes the whole set in one run, asks no image model, and says where each mini picture belongs', async () => {
    const earlier = { hero: 'old', square: 'old', mini1: 'old', mini2: 'old', secondary1: 'kept' };
    const store = memStore({ content: [{ ...CONTENT, aiImageTargets: ['hero', 'secondary1'], aiImageUrls: earlier, imageLineage: { kept: 1 } }] });
    const storage = { uploadBlob: vi.fn(async () => 'u') };
    const replicate = { generate: vi.fn() };
    const renderPictures = vi.fn(async () => PICTURES);
    let n = 0;
    const gen = createAiCoverGenerator({ store, storage, replicate, renderPictures, fetchImage: vi.fn(), now, uuid: () => `g${++n}` });
    expect(await gen.run('c1', 'ev1')).toMatchObject({ ran: true, promptSource: 'builtin' });

    expect(replicate.generate).not.toHaveBeenCalled();
    expect(renderPictures.mock.calls[0][0].form.title).toEqual(['Scaling AKS with KEDA']);
    expect(storage.uploadBlob.mock.calls.map((call) => call[2].toString())).toEqual(['cover', 'square', 'mini']);

    const doc = store.data.content.get('c1');
    expect(doc.altCoverImagePrompt).toBeNull();
    // The earlier set's second mini picture is gone with it; another slot stays.
    expect(Object.keys(doc.aiImageUrls).sort()).toEqual(['hero', 'mini1', 'secondary1', 'square']);
    expect(doc.aiImageUrls.mini1).toContain('c1-ai-mini1-');
    expect(doc.articlePictures).toEqual([{ slot: 'mini1', ...MINI }]);
    expect(doc.imageLineage).toMatchObject({ kept: 1, promptSet: 'Folio', promptName: 'House style' });
    expect(buildImageReadinessReport({ ...doc, altCoverImage: 'https://example.com/c.png' }, 'blog')).toMatchObject({
      ready: true,
      issues: [],
    });
    const rows = store.data.generated_content_images;
    expect(rows.get('g1')).toMatchObject({ slot: 'hero', altText: 'Cover of the article "Scaling AKS with KEDA".', imageProvider: 'hcw-kit' });
    expect(rows.get('g3')).toMatchObject({ slot: 'mini1', altText: 'A queue that waits.' });
  });
});

describe('generatedImageRecordFields', () => {
  it('records the delete ref, bytes, dimensions, format, model and lineage', () => {
    // A 1×1 PNG header: signature, IHDR length+type, width 1, height 1.
    const png = Buffer.concat([
      Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'),
      Buffer.from('00000001', 'hex'),
      Buffer.from('00000001', 'hex'),
      Buffer.alloc(8),
    ]);
    const fields = generatedImageRecordFields({
      buffer: png,
      contentType: 'image/png',
      blobPath: 'x-ai-hero-1.png',
      replicate: { provider: 'replicate', model: 'google/imagen-4-fast' },
      lineage: { promptSet: 'S', prompt: 'p' },
    });
    expect(fields).toMatchObject({
      storagePath: 'covers/x-ai-hero-1.png',
      bytes: png.length,
      width: 1,
      height: 1,
      format: 'png',
      imageProvider: 'replicate',
      imageModel: 'google/imagen-4-fast',
      promptSet: 'S',
      prompt: 'p',
    });
  });
});

describe('createAiCoverGenerator with a library set', () => {
  it('generates from the set, stamps the path, and writes lineage on the row and the doc', async () => {
    const store = memStore({
      content: [CONTENT],
      image_prompt_sets: [SET],
      image_prompt_sets_prompts: [PROMPT],
      image_prompt_pages: [{ id: 'azure_blog', pagePath: '/azure/blog', setName: 'Azure Chibi', promptName: 'Hero' }],
    });
    const storage = { uploadBlob: vi.fn(async () => 'u') };
    const replicate = { provider: 'replicate', model: 'm1', generate: vi.fn(async () => 'https://img/x.png') };
    const gen = createAiCoverGenerator({
      store,
      storage,
      replicate,
      fetchImage: vi.fn(async () => ({ buffer: Buffer.from('png'), contentType: 'image/png' })),
      now,
      uuid: () => 'g1',
    });
    const result = await gen.run('c1', 'ev1');
    expect(result).toMatchObject({ ran: true, promptSource: 'library' });
    expect(replicate.generate.mock.calls[0][0]).toMatch(/Chibi engineers[\s\S]*Image slot: hero/);
    expect(replicate.generate.mock.calls[0][1]).toEqual({
      aspectRatio: '1:1',
      source: 'images:cover',
    });
    expect(storage.uploadBlob.mock.calls[0][1]).toBe('c1-ai-hero-20261003093015.png');

    const row = store.data.generated_content_images.get('g1');
    expect(row).toMatchObject({
      promptSet: 'Azure Chibi',
      promptName: 'Hero',
      promptTemplateVersion: 'Azure Chibi@v3',
      imageModel: 'm1',
      storagePath: 'covers/c1-ai-hero-20261003093015.png',
      approvalStatus: 'approved',
    });
    expect(row.prompt).toContain('Image slot: hero');

    const doc = store.data.content.get('c1');
    expect(doc).toMatchObject({
      imagePromptSet: 'Azure Chibi',
      imagePromptName: 'Hero',
      promptTemplateVersion: 'Azure Chibi@v3',
      altCoverImagePromptSource: 'library',
      altCoverImage: '/api/public/media/covers/c1-ai-hero-20261003093015.png',
    });
  });
});

describe('createReplicateClient: usage rows and the monthly budget (2026-10-05)', () => {
  const settled = { id: 'p1', status: 'succeeded', output: 'https://img.example/x.png' };
  const fetchOk = () => vi.fn(async () => ({ ok: true, status: 200, json: async () => settled }));
  const noSleep = async () => {};
  function usageStore(rows = []) {
    const written = [];
    return {
      written,
      queryDocs: vi.fn(async () => rows),
      upsertDoc: vi.fn(async (container, doc) => {
        written.push({ container, doc });
        return doc;
      }),
    };
  }
  const env = { REPLICATE_API_KEY: 'r8_test', CONTENTFORGE_IMAGE_COST_USD: '0.02' };

  it('records one usage row per image, priced per image, with the source the caller names', async () => {
    const store = usageStore([]);
    const client = createReplicateClient({
      env,
      fetch: fetchOk(),
      sleep: noSleep,
      store,
      now,
      uuid: () => 'row-1',
    });
    const url = await client.generate('a cover', { source: 'images:cover' });
    expect(url).toBe('https://img.example/x.png');
    expect(store.written).toHaveLength(1);
    expect(store.written[0].container).toBe('ai_usage');
    // The row is the coverArt task's (ADR 0034 slice 5), the image slug kept
    // as `product` for the gallery and the budget query.
    expect(store.written[0].doc).toMatchObject({
      id: 'row-1',
      provider: 'replicate',
      model: 'google/imagen-4-fast',
      estimatedCostUsd: 0.02,
      promptTokens: 0,
      completionTokens: 0,
      source: 'ai:coverArt',
      product: 'images:cover',
      timestamp: NOW.toISOString(),
    });
    expect(store.written[0].doc).not.toHaveProperty('unpriced');
  });

  it('writes an unpriced row when no per-image price is configured, under the manual source by default', async () => {
    const store = usageStore([]);
    const client = createReplicateClient({
      env: { REPLICATE_API_KEY: 'r8_test' },
      fetch: fetchOk(),
      sleep: noSleep,
      store,
      now,
    });
    await client.generate('x');
    expect(store.written[0].doc).toMatchObject({
      estimatedCostUsd: 0,
      unpriced: true,
      source: 'ai:manualImages',
      product: 'images:manual',
    });
  });

  it('refuses once the month has reached the budget, before any call to Replicate', async () => {
    const store = usageStore(Array.from({ length: 500 }, () => ({ estimatedCostUsd: 0.02 })));
    const fetchImpl = fetchOk();
    const client = createReplicateClient({ env, fetch: fetchImpl, sleep: noSleep, store, now });
    await expect(client.generate('x')).rejects.toMatchObject({
      code: 'IMAGE_BUDGET_EXHAUSTED',
      status: 429,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(store.queryDocs.mock.calls[0][2]).toEqual([
      { name: '@provider', value: 'replicate' },
      { name: '@since', value: '2026-10-01T00:00:00.000Z' },
    ]);
    expect(client.monthlyBudgetUsd).toBe(10);
  });

  it('counts images as well as dollars, so an unpriced month still has a ceiling', async () => {
    // 199 made this month: the 200th is the last allowed, so the 201st is refused.
    const store = usageStore(Array.from({ length: 200 }, () => ({ estimatedCostUsd: 0 })));
    const client = createReplicateClient({
      env: { REPLICATE_API_KEY: 'r8_test' },
      fetch: fetchOk(),
      sleep: noSleep,
      store,
      now,
    });
    await expect(client.generate('x')).rejects.toMatchObject({ code: 'IMAGE_BUDGET_EXHAUSTED' });
  });

  it('honours the two settings', async () => {
    const store = usageStore(Array.from({ length: 3 }, () => ({ estimatedCostUsd: 0.02 })));
    const client = createReplicateClient({
      env: { ...env, CONTENTFORGE_IMAGE_MONTHLY_BUDGET_USD: '0.05' },
      fetch: fetchOk(),
      sleep: noSleep,
      store,
      now,
    });
    await expect(client.generate('x')).rejects.toMatchObject({ code: 'IMAGE_BUDGET_EXHAUSTED' });
  });

  it('fails closed: a month that cannot be read refuses with 503 before any call to Replicate', async () => {
    const store = usageStore([]);
    store.queryDocs = vi.fn(async () => {
      throw new Error('cosmos down');
    });
    const fetchImpl = fetchOk();
    const client = createReplicateClient({ env, fetch: fetchImpl, sleep: noSleep, store, now });
    await expect(client.generate('x')).rejects.toMatchObject({
      code: 'IMAGE_BUDGET_UNKNOWN',
      status: 503,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('counts the image it is about to make: $9.99 used does not permit a $0.02 image, $9.98 does', async () => {
    const at = (total) => usageStore([{ estimatedCostUsd: total }]);
    const refused = createReplicateClient({ env, fetch: fetchOk(), sleep: noSleep, store: at(9.99), now });
    await expect(refused.generate('x')).rejects.toMatchObject({ code: 'IMAGE_BUDGET_EXHAUSTED' });
    const allowed = createReplicateClient({ env, fetch: fetchOk(), sleep: noSleep, store: at(9.98), now });
    await expect(allowed.generate('x')).resolves.toBe('https://img.example/x.png');
  });

  it('a failed row write still returns the image: the record is best effort, the guard is not', async () => {
    const store = usageStore([]);
    store.upsertDoc = vi.fn(async () => {
      throw new Error('cosmos down');
    });
    const client = createReplicateClient({ env, fetch: fetchOk(), sleep: noSleep, store, now });
    await expect(client.generate('x')).resolves.toBe('https://img.example/x.png');
  });

  it('with no store, generates and records nothing', async () => {
    const client = createReplicateClient({ env, fetch: fetchOk(), sleep: noSleep, now });
    await expect(client.generate('x')).resolves.toBe('https://img.example/x.png');
  });
});

describe('createReplicateClient: the model is the task’s (ADR 0034 slice 5, #860)', () => {
  const settled = { id: 'p1', status: 'succeeded', output: 'https://img.example/x.png' };
  const fetchOk = () => vi.fn(async () => ({ ok: true, status: 200, json: async () => settled }));
  const noSleep = async () => {};
  const env = { REPLICATE_API_KEY: 'r8_test', CONTENTFORGE_IMAGE_MODEL: 'env/model' };
  const routerWith = (outcome) => ({
    modelForTask: vi.fn(async () => {
      if (outcome instanceof Error) throw outcome;
      return outcome;
    }),
  });

  it('without a resolver the setting or the default is the model, as before', async () => {
    const fetchImpl = fetchOk();
    const client = createReplicateClient({ env, fetch: fetchImpl, sleep: noSleep });
    expect(client.model).toBe('env/model');
    await client.generate('x');
    expect(fetchImpl.mock.calls[0][0]).toBe('https://api.replicate.com/v1/models/env/model/predictions');
    expect(createReplicateClient({ env: { REPLICATE_API_KEY: 'r8' } }).model).toBe('google/imagen-4-fast');
  });

  it('resolves the coverArt task for a cover and the manualImages task otherwise, and calls that model', async () => {
    const fetchImpl = fetchOk();
    const ai = routerWith({ provider: 'replicate', model: 'google/imagen-4', selection: 'custom' });
    const client = createReplicateClient({ env, fetch: fetchImpl, sleep: noSleep, modelForTask: ai.modelForTask });
    expect(client.model).toBe('env/model');
    await client.generate('a cover', { source: 'images:cover' });
    expect(ai.modelForTask).toHaveBeenLastCalledWith({ task: 'coverArt' });
    expect(fetchImpl.mock.calls[0][0]).toBe('https://api.replicate.com/v1/models/google/imagen-4/predictions');
    // What the gallery record and modelInfo read: the model the last generation used.
    expect(client.model).toBe('google/imagen-4');
    await client.generate('a preview', { source: 'images:manual' });
    expect(ai.modelForTask).toHaveBeenLastCalledWith({ task: 'manualImages' });
    await client.generate('a sample');
    expect(ai.modelForTask).toHaveBeenLastCalledWith({ task: 'manualImages' });
  });

  it('a task with nothing eligible, or switched off, refuses before any call to Replicate', async () => {
    const fetchImpl = fetchOk();
    const refused = new Error("No eligible model carries 'image' for 'coverArt'");
    refused.code = 'AI_NOT_CONFIGURED';
    const client = createReplicateClient({
      env,
      fetch: fetchImpl,
      sleep: noSleep,
      modelForTask: routerWith(refused).modelForTask,
    });
    await expect(client.generate('x', { source: 'images:cover' })).rejects.toBe(refused);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('a task that resolves to a provider this client cannot call is a refusal, not a substitution', async () => {
    const fetchImpl = fetchOk();
    const client = createReplicateClient({
      env,
      fetch: fetchImpl,
      sleep: noSleep,
      modelForTask: routerWith({ provider: 'gemini', model: 'imagen-4.0-generate-001' }).modelForTask,
    });
    await expect(client.generate('x')).rejects.toThrow(/resolved to gemini, which this image client cannot call/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
