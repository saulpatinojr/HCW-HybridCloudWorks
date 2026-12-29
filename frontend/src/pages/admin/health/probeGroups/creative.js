/** The Creative hub's probes (ADR 0033 §1 Platform, §8): the models, image generation, the forge. */
import {
  AI_ENGINE,
  FORGE,
  GALLERY,
  INTEGRATIONS,
  fromService,
  liveProbe,
  snapshotProbe,
} from '../probeKit';
import { evaluateForge, evaluateOrphanedImages } from '../probeEvaluators';
import { runAgentic, runAiProviders, runMcpServers } from '../probeRunners';

export const CREATIVE_PROBES = [
  liveProbe({
    id: 'ai-providers',
    label: 'AI providers',
    hub: 'creative',
    costNote: 'One short prompt per enabled provider, the same as the AI engine Test button.',
    covers: 'Every provider enabled on the AI engine page, asked one word.',
    impact: 'Drafts, summaries, inspection and scripts fail or fall to a backup.',
    action: 'Reorder or disable a provider on AI engine; rotate a rejected key on Keys.',
    href: AI_ENGINE,
    run: runAiProviders,
  }),
  liveProbe({
    id: 'mcp-servers',
    label: 'MCP servers',
    hub: 'creative',
    covers: 'Every MCP server switched on in the AI engine, by its last tool sync.',
    impact: 'Tools called through MCP fail, and the Recording hub loses Plaud.',
    action: 'Sync the server’s tools on AI engine; reconnect its sign-in if it was refused.',
    href: AI_ENGINE,
    run: runMcpServers,
  }),
  liveProbe({
    id: 'agentic-ai',
    label: 'Agentic AI',
    hub: 'creative',
    covers:
      'The worker on the owner’s computer: when it last asked for work, and how long the oldest queued job has waited.',
    impact: 'Tasks set to Agentic AI wait in the queue; nothing moves to a cloud model on its own.',
    action:
      'Turn on the worker computer, or cancel jobs that are no longer needed, on the Agentic AI card.',
    href: INTEGRATIONS('gen-ai'),
    run: runAgentic,
  }),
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
