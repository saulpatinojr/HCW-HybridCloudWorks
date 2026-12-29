/** The Enhanced hub's probes (ADR 0033 §1 Platform, §8): narration, the lab agents and the lab routes. */
import { LABS, fromService, liveProbe, sessionProbe } from '../probeKit';
import { evaluateLabsSession, evaluateUnauthSession } from '../probeEvaluators';
import { runLabAgents, runLabCheck } from '../probeRunners';

export const ENHANCED_PROBES = [
  fromService('elevenlabs', {
    hub: 'enhanced',
    covers: 'Podcast narration.',
    impact: 'Episodes cannot be rendered.',
    action: 'Check credits on the Audio tab; rotate the key on Keys.',
  }),
  liveProbe({
    id: 'lab-agents',
    label: 'Lab agents',
    hub: 'enhanced',
    covers: 'The lab’s agents, which report in every 30 seconds.',
    impact: 'Lab jobs wait with nothing to run them.',
    action: 'Restart the agent on the VPS; the Labs Agents tab shows which is offline.',
    href: LABS,
    run: runLabAgents,
  }),
  liveProbe({
    id: 'lab-drift',
    label: 'Lab host runs main',
    hub: 'enhanced',
    covers:
      'Whether each lab host runs the newest lab code. It is raised when a merged change is not applied within a day.',
    impact: 'Lab fixes, security fixes included, are merged but not running.',
    action:
      'Run bootstrap.sh on the lab host; the Labs Agents tab names the commit each host runs.',
    href: LABS,
    run: () => runLabCheck('lab-drift'),
  }),
  liveProbe({
    id: 'coder-template',
    label: 'Coder template published',
    hub: 'enhanced',
    covers:
      'Whether Coder uses the same version of the hcw-lab template as the lab host. The host reports it daily.',
    impact: 'Workspaces start from an older template, with older images or settings.',
    action: 'Run bootstrap.sh, or hcw-coder-automation push-template on the lab host.',
    href: LABS,
    run: () => runLabCheck('coder-template'),
  }),
  liveProbe({
    id: 'lab-canary',
    label: 'Lab job canary',
    hub: 'enhanced',
    covers:
      'One small real job an hour, sent to the lab and checked until its answer comes back. It is deleted afterwards.',
    impact: 'Lab jobs, the public Validate on the lab included, are not running.',
    action:
      'Read the agent on the lab host (journalctl -u hcw-labs-agent); arm LAB_CANARY if the card says it has not run.',
    href: LABS,
    run: () => runLabCheck('lab-canary'),
  }),
  liveProbe({
    id: 'coder-token',
    label: 'Coder status token',
    hub: 'enhanced',
    covers: 'Whether Coder still accepts the site’s status token (CODER-STATUS-TOKEN).',
    impact: 'The labs card cannot show its templates or running workspaces.',
    action:
      'Check the host’s Coder automation on Integrations → Hybrid Lab; it renews the token daily.',
    href: LABS,
    run: () => runLabCheck('coder-token'),
  }),
  // #1282: the host's own Portainer check reports every 15 minutes; the card reads its
  // verdict from the same labs snapshot as the other lab checks, so Test all may press it.
  liveProbe({
    id: 'portainer',
    label: 'Portainer',
    hub: 'enhanced',
    covers:
      'Portainer on the lab host, checked every 15 minutes: whether it is up, its license, containers in trouble, and images with updates.',
    impact:
      'Portainer, where you manage the lab host’s containers, could be down without anyone noticing.',
    action:
      'Open Portainer through the SSH tunnel (docs/runbooks/labs-host.md, Portainer through an SSH tunnel); the card’s detail names what the check saw.',
    href: LABS,
    run: () => runLabCheck('portainer'),
  }),
  sessionProbe({
    id: 'labs-noop',
    label: 'Labs job round trip',
    hub: 'enhanced',
    covers: 'Sends a small test job as the Labs console does, reads it back, then cancels it.',
    impact: 'The Labs console cannot submit jobs.',
    action: 'Run it from the card below; a job left queued is named with its id.',
    href: LABS,
    safe: false,
    costNote: 'Creates and cancels a real lab job.',
    evaluate: evaluateLabsSession,
    run: (ctx) => ctx.actions.runLabs(),
  }),
  sessionProbe({
    id: 'labs-unauth',
    label: 'Labs refuses anonymous jobs',
    hub: 'enhanced',
    covers: 'The same job sent without signing in, which must be refused.',
    impact: 'If it is accepted, anyone can send work to the lab.',
    action: 'If it is accepted, stop and check the route guard before anything else.',
    href: LABS,
    safe: true,
    evaluate: evaluateUnauthSession,
    run: (ctx) => ctx.actions.runUnauth(),
  }),
  fromService('hybrid-lab', {
    hub: 'enhanced',
    covers: 'Coder workspaces and the Turnstile check behind the public labs page.',
    impact: 'The labs page says the lab is not set up.',
    action: 'Add CODER-URL and CODER-STATUS-TOKEN on Keys.',
  }),
  // #2140: the private network the lab host joins, read with a read-only
  // OAuth client (connection-probe.js `tailscale`); changes nothing.
  fromService('tailscale', {
    hub: 'enhanced',
    covers: 'The private network the lab host joins, and whether the lab host is connected to it.',
    impact: 'The Tailscale card cannot say whether the lab host is on the private network.',
    action: 'Replace the Tailscale client ID and client secret on Keys.',
  }),
  // ADR 0057: the site's key reads the agents' switches on the lab host.
  fromService('agent-notes', {
    hub: 'enhanced',
    covers: 'Whether the site can reach the notes your two agents share on the lab host.',
    impact:
      'You cannot read the agents’ notes or pause an agent from the admin portal. The agents carry on.',
    action:
      'Check that the key on Keys and the one on the lab host are the same, then the lab host itself.',
  }),
  // ADR 0058: does Bee still accept the token.
  fromService('bee', {
    hub: 'enhanced',
    covers: 'Whether Bee accepts the site’s token.',
    impact:
      'New voice notes stop coming into the Second Brain, and the Bee view cannot show conversations. Notes already saved stay.',
    action: 'Make a new token with Bee’s own tool and paste it on Keys.',
  }),
  fromService('migration-addon', {
    hub: 'enhanced',
    covers: 'Whether the migration add-on answers.',
    impact: '/tools/migration says the tool is unavailable.',
    action: 'Check the add-on container on the lab host (runbook, "Tool add-ons").',
  }),
];
