/** The AI hub's probes: the models, their tools, the owner's worker, and the agents' notes. */
import { AI_ENGINE, INTEGRATIONS, fromService, liveProbe } from '../probeKit';
import { runAgentic, runAiProviders, runMcpServers } from '../probeRunners';

export const AI_PROBES = [
  liveProbe({
    id: 'ai-providers',
    label: 'AI providers',
    hub: 'ai',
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
    hub: 'ai',
    covers: 'Every MCP server switched on in the AI engine, by its last tool sync.',
    impact: 'Tools called through MCP fail, and the Recording hub loses Plaud.',
    action: 'Sync the server’s tools on AI engine; reconnect its sign-in if it was refused.',
    href: AI_ENGINE,
    run: runMcpServers,
  }),
  liveProbe({
    id: 'agentic-ai',
    label: 'Agentic AI',
    hub: 'ai',
    covers:
      'The worker on the owner’s computer: when it last asked for work, and how long the oldest queued job has waited.',
    impact: 'Tasks set to Agentic AI wait in the queue; nothing moves to a cloud model on its own.',
    action:
      'Turn on the worker computer, or cancel jobs that are no longer needed, on the Agentic AI card.',
    href: INTEGRATIONS('gen-ai'),
    run: runAgentic,
  }),
  // ADR 0057: the site's key reads the agents' switches on the lab host.
  fromService('agent-notes', {
    hub: 'ai',
    covers: 'Whether the site can reach the notes your two agents share on the lab host.',
    impact:
      'You cannot read the agents’ notes or pause an agent from the admin portal. The agents carry on.',
    action:
      'Check that the key on Keys and the one on the lab host are the same, then the lab host itself.',
  }),
];
