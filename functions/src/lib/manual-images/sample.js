/**
 * generatePromptSetSample (ADR 0033) — the Image Prompts page's "Generate"
 * on a set: one hero through the same path, so a set can be tried without
 * leaving the page. The row it writes carries the set's lineage and shows
 * up under the set as its generation history (PR #841 split of
 * manual-images.js).
 */
import { PACK_DRAWING, generatedImageRecordFields, promptFromSet } from '../triggers/ai-cover.js';
import { isStylePackSet } from '../style-packs/index-doc.js';
import { USAGE_SOURCES } from '../ai/usage.js';
import {
  loadKeywordMatrix,
  normalizePromptConfigKey,
  promptTemplateVersionFor,
} from '../cms/image-prompts.js';
import { mediaUrlFor } from '../blob-paths.js';
import {
  NO_IMAGE_KEY,
  PREVIEW_SLOTS,
  compact,
  generationFailure,
  json,
  modelInfo,
  readNamedSet,
} from './shared.js';

/**
 * Why a sample cannot be generated, as the response to send, or null when it
 * can (PR #841). Checked in the order the page can act on: name the set, the
 * set itself, then the image model's key, which a style pack does not need.
 */
function sampleRefusal(setName, configured, set) {
  if (!setName) return json(400, { error: 'setName required' });
  if (!set) return json(404, { error: `Prompt set "${setName}" not found` });
  if (set.archivedAt) return json(409, { error: `Prompt set "${setName}" is archived` });
  if (!configured && !isStylePackSet(set)) return NO_IMAGE_KEY();
  return null;
}

function cleanTagsOf(tags) {
  return Array.isArray(tags)
    ? tags
        .map((t) =>
          String(t || '')
            .trim()
            .toLowerCase()
        )
        .filter(Boolean)
    : [];
}

/** The sample itself: drawn by the site from a style pack, or made by the image model with a house style's words on it. */
async function samplePicture({ replicate, fetchImage, composeCover, renderPictures }, { prompt, aspectRatio, brief, drawing }) {
  if (drawing) return (await renderPictures({ ...drawing, only: 'cover' }))[0];
  const generated = await replicate.generate(prompt, { aspectRatio, source: USAGE_SOURCES.imageManual });
  const fetched = await fetchImage(generated);
  if (fetched.refused) throw new Error(`Generated sample refused: ${fetched.reason}`);
  // A house style hero gets its words drawn on; any other picture is stored as it came.
  return brief ? composeCover({ art: fetched.buffer, brief }) : fetched;
}

/** `promptset-{slug}` — the article id every sample of a set files under. */
function sampleArticleId(setName) {
  const slug = setName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `promptset-${slug || 'set'}`;
}

/**
 * POST /api/cms/image-prompts/sample — { setName, promptName?, slot?,
 * title?, summary?, provider? } → { success, imageUrl, imageId, prompt,
 * imageProvider, imageModel, costPerImageUsd }. One image from a set, so a
 * set can be tried from the Image Prompts page. The row is a `preview`
 * under `promptset-{slug}` and carries the set's lineage.
 */
export async function generatePromptSetSample(ctx, request, context) {
  const { guard, store, storage, replicate, ai, packs, now, uuid } = ctx;
  const auth = await guard.requireRole(request, 'editor');
  if (auth.error) return auth.error;
  try {
    const body = (await request.json().catch(() => null)) || {};
    const setName = normalizePromptConfigKey(body.setName);
    const slot = PREVIEW_SLOTS.includes(String(body.slot || '')) ? String(body.slot) : 'hero';
    const named = setName ? await readNamedSet(store, setName, body.promptName) : {};
    const refusal = sampleRefusal(setName, replicate.configured, named.set);
    if (refusal) return refusal;
    const { set, prompt: promptDoc } = named;

    const article = {
      title: String(body.title || '').trim() || `${setName} sample`,
      summary: String(body.summary || '').trim(),
      cloudProvider: String(body.provider || '').trim(),
    };
    const keyword = await loadKeywordMatrix(store, context);
    const plan = await promptFromSet(
      { ai, packs, log: context },
      { set, prompt: promptDoc, slot, data: article, keyword, source: 'sample' }
    );
    const { prompt, lineage } = plan;
    const maker = plan.drawing ? PACK_DRAWING : replicate;
    const { buffer, contentType } = await samplePicture(ctx, plan);
    const stamp = now().toISOString();
    const articleId = sampleArticleId(setName);
    const blobPath = `${articleId}-${slot}-${compact(stamp)}.png`;
    await storage.uploadBlob('covers', blobPath, buffer, contentType, { metadata: { articleId, slot } });
    const imageUrl = mediaUrlFor('covers', blobPath);
    const imageId = uuid();
    await store.upsertDoc('generated_content_images', {
      id: imageId,
      contentId: articleId,
      articleId,
      slot,
      imageUrl,
      title: article.title,
      altText: (plan.drawing?.form ?? plan.brief)?.altText || article.title,
      provider: article.cloudProvider,
      contentType: 'sample',
      sourceCollection: 'preview',
      approvalStatus: 'draft',
      folder: 'default',
      customTags: cleanTagsOf(set.tags),
      createdAt: stamp,
      ...generatedImageRecordFields({
        buffer,
        contentType,
        blobPath,
        replicate: maker,
        lineage,
      }),
    });
    return json(200, {
      success: true,
      imageUrl,
      imageId,
      prompt,
      promptTemplateVersion: promptTemplateVersionFor(set),
      ...modelInfo(maker),
    });
  } catch (error) {
    return generationFailure(
      context,
      'generatePromptSetSample',
      error,
      'Failed to generate sample image'
    );
  }
}
