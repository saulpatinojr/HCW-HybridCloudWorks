/** The Creative hub's probes (ADR 0033 §1 Platform, §8): image generation and the forge. */
import { FORGE, GALLERY, fromService, snapshotProbe } from '../probeKit';
import { evaluateForge, evaluateOrphanedImages } from '../probeEvaluators';

export const CREATIVE_PROBES = [
  fromService('replicate', {
    hub: 'creative',
    covers: 'Cover image generation.',
    impact: 'New posts fall back to a stock cover.',
    action: 'Rotate the key on the Keys tab if the account is refused.',
  }),
  fromService('firecrawl', {
    hub: 'creative',
    covers: 'Finding new articles on blog listing pages.',
    impact: 'Blog pages that have no feed bring in no new drafts.',
    action: 'Top up credits or rotate the key.',
  }),
  snapshotProbe({
    id: 'forge',
    label: 'Scheduled forge',
    hub: 'creative',
    covers: 'The schedule that drafts articles by itself, and its daily limit.',
    impact: 'Nothing is drafted overnight.',
    action: 'Check the forge schedule and daily limit in Forge Studio.',
    href: FORGE,
    evaluate: evaluateForge,
  }),
  snapshotProbe({
    id: 'orphaned-images',
    label: 'Orphaned generated images',
    hub: 'creative',
    covers: 'Images made for an article that no longer exists.',
    impact: 'The site stores images that nothing shows.',
    action: 'Archive or delete them from the Image gallery.',
    href: GALLERY,
    evaluate: evaluateOrphanedImages,
  }),
];
