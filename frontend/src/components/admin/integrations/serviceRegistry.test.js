/**
 * The service registry every tab reads (moved from IntegrationsPage.test.jsx,
 * #570): which services exist, where each lives, and that each browser-side
 * test reads the proxy envelope's `ok` rather than reporting Connected for a
 * refusal.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { SERVICES, SERVICE_GROUPS, agentKeyPanel } from './serviceRegistry';
import { AGENT_KEY_TABS } from '@/components/admin/ai-engine/agentKeys';

const postJSON = vi.fn();
const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  sendJSON: vi.fn(),
  postJSON: (...args) => postJSON(...args),
}));
const fetchCloudPricing = vi.fn();
vi.mock('@/lib/publicApi', () => ({
  fetchCloudPricing: (...args) => fetchCloudPricing(...args),
}));

describe('the service registry', () => {
  it('still names every service the old Connections page did', () => {
    // The original seven, less Klaviyo, which was removed on purpose when
    // Resend replaced it (ADR 0030). The order changed when the cards were
    // sorted into groups and three education profiles were added, so this
    // asserts PRESENCE rather than sequence - dropping one is the failure it
    // guards.
    const names = SERVICES.map((service) => service.name);
    for (const name of ['Publer', 'Plaud', 'Sessionize', 'Credly', 'Linkie', 'YouTube']) {
      expect(names, `${name} disappeared from the registry`).toContain(name);
    }
  });

  it('lists exactly the services it means to, in group order', () => {
    expect(SERVICES.map((service) => service.name)).toEqual([
      'Publer',
      'Resend',
      'Linkie',
      'Telegram',
      'Outlook calendar',
      // #2163: the shared secret the inbound mail service sends.
      'Speaking email intake',
      'Podbean',
      'StreamYard On-Air',
      'YouTube',
      'Plaud',
      // ADR 0058: the wearable whose voice notes reach the Second Brain.
      'Bee',
      'Sessionize',
      // #1823: the directory behind Speaking → Events to apply to.
      'Community Days',
      'Credly',
      'Microsoft Learn',
      'AWS Skill Builder',
      'Google Developer',
      // ADR 0033: the AI keys that used to be loose rows on the Keys tab.
      'Google Gemini',
      'Anthropic',
      'OpenAI',
      'NVIDIA API',
      // 2026-11-22: the keyless provider the router has called since #849.
      'Microsoft Foundry (Azure OpenAI)',
      // ADR 0052: the model on the owner's computer, reached by a worker there.
      'Agentic AI',
      'ElevenLabs',
      'Azure AI Speech',
      'Firecrawl',
      'Replicate',
      'Cloud pricing cache',
      'Qlty',
      'Aikido',
      // 2026-11-22: two sign-ins the hub lists and does not hold.
      'GitHub Copilot code review',
      // 2026-11-24: Muse's read-only secret and Terraform's keyless sign-in.
      'Microsoft Azure and Entra ID',
      // The agent keys this site issues itself, one box per key.
      'Agent keys (issued by this site)',
      // #1905: every Cloudflare key on one card, the admin token tested.
      'Cloudflare',
      'Hybrid Lab (Coder)',
      // #2140: the private network the lab host joins.
      'Tailscale',
      // ADR 0057: the notes the owner's two agents share.
      'Agent Vault',
      'Hostinger',
      // ADR 0035: the first tool add-on, read through the status proxy.
      'Migration add-on',
    ]);
  });

  it('groups every Coder key on the Hybrid Lab card under Coder, with the automatic renewal, and Turnstile on the Cloudflare card', () => {
    const lab = SERVICES.find((service) => service.id === 'hybrid-lab');
    expect(lab.keyGroups).toEqual([
      { title: 'Coder', secrets: ['CODER-URL', 'CODER-STATUS-TOKEN'], panel: 'coderAutomation' },
      {
        title: 'Visitor places (one Coder account and one token each)',
        secrets: ['CODER-BROKER-TOKEN', 'CODER-BROKER-TOKEN-2'],
      },
    ]);
    expect(lab.secrets).not.toContain('TURNSTILE-SECRET-KEY');
  });

  it('puts every Cloudflare key on one platform card, with a box each, and tests the admin token only (#1905)', () => {
    const card = SERVICES.find((service) => service.id === 'cloudflare');
    expect(card.group).toBe('platform');
    expect(card.secrets).toEqual([
      'CLOUDFLARE-ADMIN-TOKEN',
      'CF-ORIGIN-SECRET',
      'CLOUDFLARE-ANALYTICS-TOKEN',
      'TURNSTILE-SECRET-KEY',
    ]);
    expect(card.keyGroups.map((group) => group.secrets)).toEqual([
      ['CLOUDFLARE-ADMIN-TOKEN'],
      ['CF-ORIGIN-SECRET'],
      ['CLOUDFLARE-ANALYTICS-TOKEN'],
      ['TURNSTILE-SECRET-KEY'],
      // The audit-log token is GitHub's alone: a listed box, with no key of the site's.
      undefined,
    ]);
    expect(card.keyGroups.at(-1)).toEqual({
      title: 'Audit-log token (held by GitHub, for the daily DNS check)',
      panel: 'cloudflareAuditLog',
    });
    expect(card.secrets.join(' ')).not.toMatch(/AUDIT/);
    expect(card.usedIn).toContain('GitHub (the daily DNS check)');
    expect(card.securityNote).toMatch(/audit-log token is read-only/);
    expect(card.keyGroups[0].title).toBe(
      'Admin token (the Networking page, Claude Network Guy and the daily rate limit check use it)'
    );
    expect(card.testedSecrets).toEqual(['CLOUDFLARE-ADMIN-TOKEN']);
    expect(typeof card.test).toBe('function');
    // No key from this vendor is on any other card.
    for (const service of SERVICES.filter((s) => s.id !== 'cloudflare')) {
      for (const name of card.secrets) expect(service.secrets ?? []).not.toContain(name);
    }
    expect(card.usedIn).toEqual(
      expect.arrayContaining(['Networking', 'Agents (Claude Network Guy)'])
    );
    expect(card.cost).toMatch(/Free plan/);
    expect(card.costOnLedger).toBe(true);
  });

  it('tests Cloudflare through its connection probe and reads the zone it answered with', async () => {
    postJSON.mockReset();
    const runner = SERVICES.find((service) => service.id === 'cloudflare').test;
    postJSON.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: { result: { name: 'example.com', status: 'active' } },
    });
    await expect(runner()).resolves.toBe('Connected:  the zone example.com is active.');
    expect(postJSON).toHaveBeenLastCalledWith('connectionProbe', { probe: 'cloudflare' });
    postJSON.mockResolvedValueOnce({ ok: true, status: 200, data: {} });
    await expect(runner()).resolves.toBe('Connected to Cloudflare.');
    postJSON.mockResolvedValueOnce({
      ok: false,
      status: 503,
      error: 'CLOUDFLARE_ADMIN_TOKEN is not set',
    });
    await expect(runner()).rejects.toThrow('CLOUDFLARE_ADMIN_TOKEN is not set');
  });

  it('lists both Anthropic credentials on the one Anthropic card: the API key with its key row, and Claude Code as a box of its own', () => {
    const anthropic = SERVICES.find((service) => service.id === 'anthropic');
    expect(anthropic.keyGroups).toEqual([
      { title: 'API key (the site writes with it)', secrets: ['ANTHROPIC-API-KEY'] },
      { title: 'Claude Code (answers @claude on GitHub)', panel: 'claudeCode' },
    ]);
    // The token is GitHub's alone, so it is never a key this card stores.
    expect(anthropic.secrets).toEqual(['ANTHROPIC-API-KEY']);
    expect(SERVICES.filter((service) => /claude/i.test(service.name))).toEqual([]);
  });

  it('gives the keyless Foundry provider a card with a test and no key, and says there is no key', () => {
    const foundry = SERVICES.find((service) => service.id === 'foundry');
    expect(foundry.group).toBe('gen-ai');
    expect(foundry.secrets).toEqual([]);
    expect(typeof foundry.test).toBe('function');
    expect(foundry.securityNote).toMatch(/No key exists/);
  });

  it('says what every service costs, and that the Anthropic button is the API key’s', () => {
    // Every card, not only the language models: a card with no bill says
    // “Nothing”, and one whose plan is not known yet says that in words.
    for (const service of SERVICES) {
      expect(service.cost, `${service.name} does not say what it costs`).toMatch(/\w{6,}/);
    }
    const anthropic = SERVICES.find((service) => service.id === 'anthropic');
    expect(anthropic.rotateLabel).toBe('Rotate or replace the API key');
    expect(anthropic.rotateNote).toMatch(/Claude Code token/);
  });

  it('says who does which AI work since Claude, ElevenLabs and Plaud took it over from Gemini', () => {
    const byId = (id) => SERVICES.find((service) => service.id === id);
    // Speech to Text is the one permission an older key is missing.
    expect(byId('elevenlabs').securityNote).toMatch(/Speech to Text \(Access\)/);
    expect(byId('elevenlabs').usedIn).toContain('Listen & Learn');
    expect(byId('plaud').usedIn).toContain('Interviews');
    expect(byId('gemini').description).toMatch(/Nothing uses it by itself/);
    expect(byId('gemini').usedIn).toEqual(['AI engine (the tasks you choose it for)']);
    expect(byId('anthropic').description).toMatch(/first choice/);
    expect(byId('foundry').description).toMatch(/backup when Claude cannot/);
  });

  it('never guesses a price: a subscription card points at the Cost page’s ledger instead', () => {
    for (const service of SERVICES) {
      expect(service.cost, `${service.name} says “not recorded”`).not.toMatch(/not recorded/i);
    }
    const onLedger = SERVICES.filter((service) => service.costOnLedger).map(
      (service) => service.id
    );
    expect(onLedger).toEqual([
      'publer',
      'resend',
      'linkie',
      'podbean',
      'streamyard',
      'plaud',
      // ADR 0058: nothing here needs Bee Pro, but it is a subscription when the owner has it.
      'bee',
      'anthropic',
      // The first ledger row the site adds for it asks for its plan and price.
      'elevenlabs',
      // A paid plan since 2026-11-25 (#1848).
      'firecrawl',
      'qlty',
      'aikido',
      'copilot-review',
      // #1905: free today; a paid plan would be a subscription.
      'cloudflare',
      'hybrid-lab',
      // #2140: the Free plan, as the owner stated; the ledger keeps the row.
      'tailscale',
      'hostinger',
    ]);
  });

  it('puts both Tailscale credentials on one Hybrid Lab card: the OAuth client held and tested, the lab host’s join key listed (#2140)', () => {
    const card = SERVICES.find((service) => service.id === 'tailscale');
    expect(card.group).toBe('labs');
    expect(card.secrets).toEqual(['TAILSCALE-CLIENT-ID', 'TAILSCALE-CLIENT-SECRET']);
    expect(card.keyGroups).toEqual([
      {
        title: 'OAuth client (the site reads the device list with it)',
        secrets: ['TAILSCALE-CLIENT-ID', 'TAILSCALE-CLIENT-SECRET'],
      },
      { title: 'Lab host join key (held by the lab host)', panel: 'tailscaleAuthKey' },
    ]);
    expect(typeof card.test).toBe('function');
    expect(card.cost).toMatch(/Free plan/);
    expect(card.costOnLedger).toBe(true);
    expect(card.securityNote).toMatch(/devices:core:read/);
  });

  it('lists the sign-ins the hub does not hold as boxes on their vendor’s card, with no key row', () => {
    const byId = (id) => SERVICES.find((service) => service.id === id);
    // A second sign-in from a vendor with a card joins that card.
    expect(byId('replicate').keyGroups.map((group) => group.panel ?? null)).toEqual([
      null,
      'replicateMcp',
    ]);
    expect(byId('replicate').secrets).toEqual(['REPLICATE-API-KEY']);
    // A vendor with no card gets one, holding nothing.
    for (const [id, panel] of [
      ['hostinger', 'hostingerMcp'],
      ['copilot-review', 'copilotReview'],
    ]) {
      expect(byId(id).secrets, `${id} must hold no key`).toEqual([]);
      expect(byId(id).keyGroups.map((group) => group.panel)).toEqual([panel]);
      expect(byId(id).test).toBeNull();
      expect(byId(id).untestedReason).toMatch(/\w.{20,}/);
    }
  });

  it('lists the two Azure sign-ins the site does not hold on one platform card, with no key, no test and no ledger link', () => {
    const azure = SERVICES.find((service) => service.id === 'azure');
    expect(azure.group).toBe('platform');
    // Terraform keeps Muse's secret in its own state and the run identity has
    // none, so neither is a Key Vault key and the card can test neither.
    expect(azure.secrets).toEqual([]);
    expect(azure.test).toBeNull();
    expect(azure.untestedReason).toMatch(/cannot test/);
    expect(azure.keyGroups).toEqual([
      { title: 'Muse reader secret (read-only access for Muse)', panel: 'museReader' },
      { title: 'Terraform run identity (no stored secret)', panel: 'terraformRunIdentity' },
    ]);
    // No bill comes with either, so the card says Nothing and links no ledger.
    expect(azure.cost).toMatch(/^Nothing/);
    expect(azure.costOnLedger).toBeUndefined();
    // What each can reach, in the card's own "Key reach" line.
    expect(azure.securityNote).toMatch(/Reader/);
    expect(azure.securityNote).toMatch(/Application\.ReadWrite\.OwnedBy/);
    // The Foundry card still says it has no key: the secret did not go there.
    expect(SERVICES.find((service) => service.id === 'foundry').keyGroups).toBeUndefined();
  });

  it('only groups keys a card actually uses, each once, and only names panels the Services tab draws', () => {
    // IntegrationsServices.jsx KEY_GROUP_PANELS: a name not there would draw
    // an empty box; a grouped key the card does not use would never show.
    const KNOWN_PANELS = [
      'coderAutomation',
      'claudeCode',
      'replicateMcp',
      'hostingerMcp',
      'copilotReview',
      'cloudflareAuditLog',
      'museReader',
      'terraformRunIdentity',
      'tailscaleAuthKey',
      'agentVaultKeys',
      'agenticAi',
      ...AGENT_KEY_TABS.map((agent) => agentKeyPanel(agent.id)),
    ];
    for (const service of SERVICES.filter((s) => s.keyGroups)) {
      const grouped = service.keyGroups.flatMap((group) => group.secrets ?? []);
      expect(new Set(grouped).size, `${service.name} groups a key twice`).toBe(grouped.length);
      for (const name of grouped) {
        expect(service.secrets, `${service.name} groups ${name}, which it does not use`).toContain(
          name
        );
      }
      for (const group of service.keyGroups) {
        expect(group.title, `${service.name} has an untitled key group`).toMatch(/\w/);
        if (group.panel) expect(KNOWN_PANELS).toContain(group.panel);
      }
    }
  });

  it('lists every agent key the site issues as its own box on one platform card, holding nothing and testing nothing', () => {
    const card = SERVICES.find((service) => service.id === 'agent-keys');
    expect(card.group).toBe('platform');
    expect(card.secrets).toEqual([]);
    expect(card.test).toBeNull();
    expect(card.untestedReason).toMatch(/cannot test/);
    expect(card.keyGroups.map((group) => group.panel)).toEqual(
      AGENT_KEY_TABS.map((agent) => agentKeyPanel(agent.id))
    );
    expect(card.keyGroups.map((group) => group.title)).toEqual([
      'Koda key (made on its Agents tab)',
      'Claude Publisher key (made on its Agents tab)',
      'Claude Network Guy key (made on its Agents tab)',
      'Hermes key (made on its Agents tab)',
    ]);
    expect(card.cost).toMatch(/^Nothing/);
    expect(card.costOnLedger).toBeUndefined();
    expect(card.securityNote).toMatch(/hash/);
  });

  it('gives every service a URL, since that is the one thing they all have', () => {
    // A card with no globe is a dead end: no key to rotate, no test to run and
    // nowhere to go. Education profiles have only the globe, which is the
    // whole reason they are on the page.
    for (const service of SERVICES) {
      expect(service.url, `${service.name} has no url`).toMatch(/^https:\/\//);
    }
  });

  it('sends a credential with no test straight to the page that manages it', () => {
    // No beaker means the globe is the only thing this page can do about a red
    // light, so it has to land where the credential is minted - not on the
    // vendor's front door. A bare host would be a shrug.
    //
    // This used to assert the set was non-empty, because a vacuous rule is its
    // own kind of broken. #483 emptied it legitimately - Telegram, the podcast
    // host and YouTube were the last three and they all have server-side tests now - so
    // that guard would fail for the right reason, which makes it the wrong
    // guard. It is replaced by the test below, which pins the set to empty
    // rather than to non-empty. The rule here still stands and starts holding
    // again the moment anything joins the set.
    const untestable = SERVICES.filter(
      (service) => !service.test && (service.secrets ?? []).length > 0
    );
    for (const service of untestable) {
      const { pathname } = new URL(service.url);
      expect(
        pathname.replace(/\/+$/, '').length,
        `${service.name} points at a bare host (${service.url}) with no test beside it`
      ).toBeGreaterThan(0);
    }
  });

  it('names exactly the credentialed services with no test, and says why on each (ADR 0033)', () => {
    // #483 emptied this set. ADR 0033 added a card for every AI key, and one
    // of them has no cheap read to test with: Azure Speech is unprovisioned on
    // purpose (Perplexity, the other, went with its key in #1029). It is a
    // decision made HERE, in the open, and the card says so in words.
    const untestable = SERVICES.filter(
      (service) => !service.test && (service.secrets ?? []).length > 0
    );
    // #2163 added the Speaking email intake: its secret is a value the owner
    // makes, and only the mail service that sends it can prove it matches.
    expect(untestable.map((service) => service.name)).toEqual([
      'Speaking email intake',
      'Azure AI Speech',
    ]);
    for (const service of untestable) {
      expect(service.untestedReason, `${service.name} says nothing`).toMatch(/\w{10,}/);
    }
  });

  it('says what every service is for, where it is used and which way data flows (ADR 0033)', () => {
    for (const service of SERVICES) {
      expect(Array.isArray(service.usedIn), `${service.name} has no usedIn`).toBe(true);
      expect(service.dataDirection, `${service.name} has no dataDirection`).toMatch(/\w/);
      if ((service.secrets ?? []).length > 0) {
        expect(service.securityNote, `${service.name} has no securityNote`).toMatch(/\w/);
      }
    }
  });

  describe('the AI and lab cards (ADR 0033)', () => {
    const runnerFor = (id) => SERVICES.find((service) => service.id === id).test;
    beforeEach(() => {
      postJSON.mockReset();
      getJSON.mockReset();
    });

    it('tests each language model through the AI engine’s own testAiProvider', async () => {
      for (const id of ['gemini', 'anthropic', 'openai', 'nvidia']) {
        postJSON.mockResolvedValueOnce({ status: 'connected', latencyMs: 812 });
        await expect(runnerFor(id)()).resolves.toBe('Connected:  answered in 812 ms.');
        expect(postJSON).toHaveBeenLastCalledWith('testAiProvider', { providerId: id });
      }
      postJSON.mockResolvedValueOnce({ status: 'error', error: 'timeout after 45000 ms' });
      await expect(runnerFor('nvidia')()).rejects.toThrow('timeout after 45000 ms');
    });

    it('reads ElevenLabs’ plan without synthesising anything', async () => {
      getJSON.mockResolvedValueOnce({
        configured: true,
        subscription: { tier: 'free', creditsLeft: 7000, creditLimit: 10000 },
      });
      await expect(runnerFor('elevenlabs')()).resolves.toBe(
        'Connected on the free plan, with 7000 of 10000 credits left.'
      );
      expect(getJSON).toHaveBeenCalledWith('cms/podcast/elevenlabs');
      getJSON.mockResolvedValueOnce({ configured: false, reason: 'ELEVENLABS_API_KEY is not set' });
      await expect(runnerFor('elevenlabs')()).rejects.toThrow(/not set/);
      getJSON.mockResolvedValueOnce({ configured: true, subscriptionError: 'missing_permissions' });
      await expect(runnerFor('elevenlabs')()).rejects.toThrow('missing_permissions');
    });

    it('posts the Replicate and Firecrawl probe names and reads the envelope’s ok', async () => {
      postJSON.mockResolvedValueOnce({ ok: true, status: 200, data: { username: 'hcw' } });
      await expect(runnerFor('replicate')()).resolves.toBe('Connected as hcw.');
      expect(postJSON).toHaveBeenLastCalledWith('connectionProbe', { probe: 'replicate' });
      postJSON.mockResolvedValueOnce({
        ok: true,
        status: 200,
        data: { data: { remainingCredits: 412 } },
      });
      await expect(runnerFor('firecrawl')()).resolves.toBe('Connected:  412 credits remaining.');
      expect(postJSON).toHaveBeenLastCalledWith('connectionProbe', { probe: 'firecrawl' });
      // Version 1 of Firecrawl's API spelled the field `remaining_credits`
      // (#1848). An answer in that shape is not read as a count.
      postJSON.mockResolvedValueOnce({
        ok: true,
        status: 200,
        data: { data: { remaining_credits: 412 } },
      });
      await expect(runnerFor('firecrawl')()).resolves.toBe('Connected to Firecrawl.');
      // A balance of nothing is still a count, and the owner needs to see it.
      postJSON.mockResolvedValueOnce({
        ok: true,
        status: 200,
        data: { data: { remainingCredits: 0 } },
      });
      await expect(runnerFor('firecrawl')()).resolves.toBe('Connected:  0 credits remaining.');
      // A count below zero is not a balance Firecrawl documents: the card
      // says no usable count came back, not "-1 credits remaining" (#2064).
      postJSON.mockResolvedValueOnce({
        ok: true,
        status: 200,
        data: { data: { remainingCredits: -1 } },
      });
      await expect(runnerFor('firecrawl')()).resolves.toBe(
        'Connected to Firecrawl, but no usable credit count came back.'
      );
      postJSON.mockResolvedValueOnce({ ok: false, status: 401, error: 'Unauthenticated' });
      await expect(runnerFor('replicate')()).rejects.toThrow(/Unauthenticated/);
    });

    it('tests the token of each visitor place on the Hybrid Lab card, and does not fail for one nobody has made (ADR 0065)', async () => {
      const healthy = {
        configured: true,
        reachable: true,
        templates: [],
        capacity: { running: 0, max: 5 },
      };
      const answers = { coderVisitorFirst: { ok: true }, coderVisitorSecond: { ok: true } };
      postJSON.mockImplementation(async (_route, { probe }) => answers[probe]);
      const press = () => {
        getJSON.mockResolvedValueOnce(healthy).mockResolvedValueOnce(null);
        return runnerFor('hybrid-lab')();
      };
      await expect(press()).resolves.toMatch(/ 2 of 2 visitor places have a working token\.$/);
      expect(postJSON.mock.calls.slice(-2)).toEqual([
        ['connectionProbe', { probe: 'coderVisitorFirst' }],
        ['connectionProbe', { probe: 'coderVisitorSecond' }],
      ]);

      const unset = { ok: false, code: 'INTEGRATION_NOT_CONFIGURED', error: 'No token yet.' };
      answers.coderVisitorSecond = unset;
      await expect(press()).resolves.toMatch(/ 1 of 2 visitor places have a working token\.$/);
      answers.coderVisitorFirst = unset;
      await expect(press()).resolves.toMatch(/ No visitor place has a token yet\.$/);

      // One that is set and wrong is a failure, in the server's words.
      answers.coderVisitorSecond = { ok: false, error: 'Coder did not accept it' };
      await expect(press()).rejects.toThrow(
        'The token of the second visitor place does not work: Coder did not accept it'
      );

      // A server from before the two checks says nothing about them.
      postJSON.mockRejectedValue(new Error('probe must be one of telegram'));
      await expect(press()).resolves.toMatch(/workspaces running\.$/);
      postJSON.mockReset();
    });

    it('tests the Hybrid Lab through the public coder-status read, then says when the token expires', async () => {
      // The visitor places are their own test, above.
      postJSON.mockRejectedValue(new Error('not asked about here'));
      const healthy = {
        configured: true,
        reachable: true,
        templates: [{ name: 'a' }],
        capacity: { running: 1, max: 4 },
      };
      getJSON.mockResolvedValueOnce(healthy).mockResolvedValueOnce({
        configured: true,
        warningDays: 30,
        token: {
          known: true,
          expiresAt: '2027-09-28T10:00:00.000Z',
          daysLeft: 357,
          renewSoon: false,
        },
      });
      await expect(runnerFor('hybrid-lab')()).resolves.toBe(
        'Connected:  1 template(s), 1 of 4 workspaces running. Status token expires on 2027-09-28 (357 days).'
      );
      expect(getJSON).toHaveBeenCalledWith('public/labs/coder-status');
      expect(getJSON).toHaveBeenCalledWith('cms/labs/coder-token');

      // Inside the warning window the card goes red and names the steps.
      getJSON.mockResolvedValueOnce(healthy).mockResolvedValueOnce({
        configured: true,
        token: {
          known: true,
          expiresAt: '2026-10-20T10:00:00.000Z',
          daysLeft: 15,
          renewSoon: true,
        },
      });
      await expect(runnerFor('hybrid-lab')()).rejects.toThrow(
        /expires on 2026-10-20 \(15 days\)\. Renew it/
      );

      // A token without the api_key:read scope (Coder answers its own-record
      // read 403, or 404 since v2.38): still green, says to re-issue it.
      getJSON.mockResolvedValueOnce(healthy).mockResolvedValueOnce({
        configured: true,
        token: { known: false, reason: 'scope', scope: 'api_key:read' },
      });
      await expect(runnerFor('hybrid-lab')()).resolves.toMatch(
        /expiry unknown: .*Make the token again with api_key:read added/
      );

      // Expired or revoked: red.
      getJSON.mockResolvedValueOnce(healthy).mockResolvedValueOnce({
        configured: true,
        token: { known: false, reason: 'refused' },
      });
      await expect(runnerFor('hybrid-lab')()).rejects.toThrow(/expired or been revoked/);

      // A failed token read leaves the Coder sentence as it was.
      getJSON.mockResolvedValueOnce(healthy).mockRejectedValueOnce(new Error('403'));
      await expect(runnerFor('hybrid-lab')()).resolves.toBe(
        'Connected:  1 template(s), 1 of 4 workspaces running.'
      );

      getJSON.mockResolvedValueOnce({ configured: false });
      await expect(runnerFor('hybrid-lab')()).rejects.toThrow(/CODER_URL/);
      getJSON.mockResolvedValueOnce({ configured: true, reachable: false });
      await expect(runnerFor('hybrid-lab')()).rejects.toThrow(/did not answer/);
    });

    it('sends Plaud’s Reconnect to the Recording hub’s own sign-in', () => {
      const plaud = SERVICES.find((service) => service.id === 'plaud');
      expect(plaud.reconnectHref).toBe('/admin/recording-hub?tab=settings');
      expect(SERVICES.filter((service) => service.reconnectHref)).toHaveLength(1);
    });
  });

  describe('the server-side probes (#483, #569)', () => {
    // Exercised through SERVICES rather than by importing the runners, because
    // the field IS the contract: the card calls whatever sits in `test`.
    const runnerFor = (id) => SERVICES.find((service) => service.id === id).test;

    beforeEach(() => postJSON.mockReset());

    it('posts a probe NAME, never a path or a method', async () => {
      // The whole security argument for this route is that the caller supplies
      // no part of the outbound request. A runner that started sending a path
      // would silently undo it, so the shape is pinned here.
      for (const [id, probe] of [
        ['telegram', 'telegram'],
        ['podbean', 'podbean'],
        ['youtube', 'youtube'],
        ['resend', 'resend'],
        ['qlty', 'qlty'],
        ['aikido', 'aikido'],
        ['tailscale', 'tailscale'],
        ['agent-notes', 'agentNotes'],
        ['bee', 'bee'],
        ['community-days', 'communityDays'],
      ]) {
        postJSON.mockResolvedValueOnce({ ok: true, status: 200, data: {} });
        await runnerFor(id)();
        expect(postJSON).toHaveBeenLastCalledWith('connectionProbe', { probe });
      }
    });

    it('says what the Tailscale probe found: the counts and the lab host, never a device name (#2140)', async () => {
      postJSON.mockResolvedValueOnce({
        ok: true,
        status: 200,
        data: { devices: 3, online: 2, labHost: 'online' },
      });
      await expect(runnerFor('tailscale')()).resolves.toBe(
        'Connected:  3 device(s), 2 connected; the lab host is connected.'
      );
      postJSON.mockResolvedValueOnce({
        ok: true,
        status: 200,
        data: { devices: 1, online: 1, labHost: 'not-joined' },
      });
      await expect(runnerFor('tailscale')()).resolves.toMatch(/has not joined yet/);
      postJSON.mockResolvedValueOnce({ ok: true, status: 200, data: {} });
      await expect(runnerFor('tailscale')()).resolves.toBe('Connected to Tailscale.');
    });

    it('says what the Agent Vault probe found, and that an older server cannot run it yet (ADR 0057)', async () => {
      const answer = (data) => postJSON.mockResolvedValueOnce({ ok: true, status: 200, data });
      answer({ writesOn: true, paused: 0 });
      await expect(runnerFor('agent-notes')()).resolves.toBe(
        'Connected:  writing is on; no agent is paused.'
      );
      answer({ writesOn: false, paused: 1 });
      await expect(runnerFor('agent-notes')()).resolves.toMatch(
        /off for the whole vault; 1 of 2 agents paused/
      );
      postJSON.mockRejectedValueOnce(new Error('probe must be one of telegram, podbean'));
      await expect(runnerFor('agent-notes')()).rejects.toThrow(/after the next server deploy/);
    });

    it('says that Bee accepts the token, and that an older server cannot ask yet (ADR 0058)', async () => {
      postJSON.mockResolvedValueOnce({ ok: true, status: 200, data: {} });
      await expect(runnerFor('bee')()).resolves.toBe('Connected to Bee.');
      postJSON.mockRejectedValueOnce(new Error('probe must be one of telegram, podbean'));
      await expect(runnerFor('bee')()).rejects.toThrow(/after the next server deploy/);
    });

    it('throws on a refusal instead of reporting Connected', async () => {
      // #463 item 1 and #479: the proxies answer HTTP 200 for every outcome,
      // so a runner that does not read `ok` says Connected for a 401. That
      // defect has now been written three times in this file's history, which
      // is why every new runner gets this test.
      for (const id of [
        'telegram',
        'podbean',
        'youtube',
        'qlty',
        'aikido',
        'tailscale',
        'agent-notes',
        'bee',
        'replicate',
        'firecrawl',
      ]) {
        postJSON.mockResolvedValueOnce({
          ok: false,
          status: 401,
          error: 'Unauthorized',
          data: { description: 'Unauthorized' },
        });
        await expect(runnerFor(id)(), id).rejects.toThrow(/Unauthorized/);
      }
    });

    it('reports Plaud broken when mcpProxy answers ok: false with HTTP 200', async () => {
      postJSON.mockResolvedValueOnce({ ok: false, error: 'Plaud refused the token' });
      await expect(runnerFor('plaud')()).rejects.toThrow(/Plaud refused the token/);

      postJSON.mockResolvedValueOnce({ ok: true, result: '[]', raw: {} });
      await expect(runnerFor('plaud')()).resolves.toMatch(/Connected/);
    });

    it('names the bot a Telegram token belongs to, which is the useful half', async () => {
      postJSON.mockResolvedValueOnce({
        ok: true,
        status: 200,
        data: { ok: true, result: { username: 'hcw_bot' } },
      });
      await expect(runnerFor('telegram')()).resolves.toContain('@hcw_bot');
    });

    it('names the Podbean show the client credentials are for, and says Connected without one', async () => {
      postJSON.mockResolvedValueOnce({
        ok: true,
        status: 200,
        data: { podcast: { id: 'p1', title: 'Hybrid Cloud Insights' } },
      });
      await expect(runnerFor('podbean')()).resolves.toBe('Connected:  Hybrid Cloud Insights.');

      postJSON.mockResolvedValueOnce({ ok: true, status: 200, data: { podcast: {} } });
      await expect(runnerFor('podbean')()).resolves.toBe('Connected to Podbean.');
    });

    it('names the Qlty login a token belongs to, and says Connected without one', async () => {
      postJSON.mockResolvedValueOnce({ ok: true, status: 200, data: { login: 'saulpatinojr' } });
      await expect(runnerFor('qlty')()).resolves.toBe('Connected as saulpatinojr.');

      // A login that is not a string is not echoed; the verdict still stands.
      postJSON.mockResolvedValueOnce({ ok: true, status: 200, data: { login: { name: 'x' } } });
      await expect(runnerFor('qlty')()).resolves.toBe('Connected to Qlty.');
      postJSON.mockResolvedValueOnce({ ok: true, status: 200, data: {} });
      await expect(runnerFor('qlty')()).resolves.toBe('Connected to Qlty.');
    });

    it('refuses a Qlty token Qlty rejected, naming Qlty and its status', async () => {
      // The probe's failure shape since #945: its own sentence, no upstream body.
      postJSON.mockResolvedValueOnce({ ok: false, status: 401, error: 'Qlty answered HTTP 401.' });
      await expect(runnerFor('qlty')()).rejects.toThrow(/^Qlty answered HTTP 401\.$/);
    });

    it('says what a YouTube press costs, because pressing it spends quota', async () => {
      postJSON.mockResolvedValueOnce({ ok: true, status: 200, data: { items: [] } });
      await expect(runnerFor('youtube')()).resolves.toMatch(/quota/i);
    });
  });

  describe('the Community Days card (#1823)', () => {
    const card = () => SERVICES.find((service) => service.id === 'community-days');

    beforeEach(() => postJSON.mockReset());

    it('says what it is, where it is used, and that data only comes in', () => {
      expect(card()).toMatchObject({
        group: 'content',
        name: 'Community Days',
        secrets: ['COMMUNITY-DAYS-API-KEY'],
        usedIn: ['Speaking (Events to apply to)'],
        url: 'https://www.communitydays.org/developers',
      });
      expect(card().dataDirection).toMatch(/^Inbound only/);
    });

    it('says plainly that the key is not read-only and that the site only reads with it', () => {
      expect(card().securityNote).toMatch(/This key is not read-only/);
      expect(card().securityNote).toMatch(/create, change and delete/);
      expect(card().securityNote).toMatch(/The site only reads with it/);
      expect(card().securityNote).toMatch(/never reaches a browser/);
    });

    it('says the documentation states no charge, without calling it free or pointing at the ledger', () => {
      expect(card().cost).toBe('No charge is stated in the vendor’s documentation.');
      expect(card().cost).not.toMatch(/\bfree\b/i);
      expect(card().costOnLedger).toBeUndefined();
    });

    it('says how the key is tested, replaced and when it expires', () => {
      expect(card().credentialNote).toMatch(/Tested with the Test button/);
      expect(card().credentialNote).toMatch(/Expires: .*Your keys tab/);
      expect(card().rotateNote).toMatch(/delete the old key/);
    });

    it('says Connected only when the server-side probe passed', async () => {
      postJSON.mockResolvedValueOnce({ ok: true, status: 200, data: { total: 42 } });
      await expect(card().test()).resolves.toBe(
        'Connected:  the key works and API access is approved (42 event(s) published there).'
      );
      postJSON.mockResolvedValueOnce({ ok: true, status: 200, data: { total: null } });
      await expect(card().test()).resolves.toBe(
        'Connected:  the key works and API access is approved.'
      );
    });

    it.each([
      [
        'no key yet',
        {
          ok: false,
          code: 'INTEGRATION_NOT_CONFIGURED',
          error:
            'No key yet: the Community Days key has not been pasted on the Keys tab. Community Days must approve API access first; then paste the key there and press Test again.',
        },
        /^No key yet: /,
      ],
      [
        'a key that was not accepted',
        {
          ok: false,
          status: 401,
          error:
            'Community Days did not accept the key: it is missing, wrong, deleted or expired. Paste a current key on Integrations → Keys (HTTP 401).',
        },
        /did not accept the key/,
      ],
      [
        'API access not approved yet',
        {
          ok: false,
          status: 403,
          error:
            'Community Days answered that API access is not approved for this account yet, or the account is blocked. Nothing is wrong with this site; the approval is given on the Community Days developers page (HTTP 403).',
        },
        /not approved for this account yet/,
      ],
      [
        'too many requests',
        {
          ok: false,
          status: 429,
          error:
            'Community Days is limiting how often this site may ask. Wait a while and try again (HTTP 429).',
        },
        /limiting how often/,
      ],
    ])('shows the server’s own sentence for %s', async (_name, envelope, sentence) => {
      postJSON.mockResolvedValueOnce(envelope);
      await expect(card().test()).rejects.toThrow(sentence);
    });
  });

  describe('the Cloud pricing cache card (#613)', () => {
    const cloudPricing = () => SERVICES.find((service) => service.id === 'cloud-pricing');
    const cached = (over = {}) => ({
      region: 'us-east-1',
      regions: [],
      refreshedAt: '2026-09-14T06:00:00.000Z',
      ttlMinutes: 1440,
      ageMinutes: 95,
      stale: false,
      counts: { live: 22, baseline: 0, unavailable: 2 },
      services: [],
      ...over,
    });

    beforeEach(() => fetchCloudPricing.mockReset());

    it('sits under Cloud with the two provider keys the refresh spends, and carries the Refresh action', () => {
      const card = cloudPricing();
      expect(card.group).toBe('cloud');
      expect(card.secrets).toEqual([
        'AWS-ACCESS-KEY-ID',
        'AWS-SECRET-ACCESS-KEY',
        'GCP-BILLING-API-KEY',
      ]);
      expect(card.action).toBe('refreshCloudPricing');
      expect(card.url).toBe('https://hybridcloudworks.com/tools/comparison');
    });

    it('reads the default region FRESH and reports age and counts', async () => {
      fetchCloudPricing.mockResolvedValueOnce(cached());
      await expect(cloudPricing().test()).resolves.toBe(
        'Fresh: refreshed 2 hours ago (22 live, 0 catalogue, 2 unavailable).'
      );
      // Fresh, or the card would read the browser's pre-refresh copy for
      // fifteen minutes after Refresh now.
      expect(fetchCloudPricing).toHaveBeenCalledWith('us-east-1', { fresh: true });
    });

    it('is red when the cache is stale, saying how late and what it holds', async () => {
      fetchCloudPricing.mockResolvedValueOnce(cached({ stale: true, ageMinutes: 30 * 60 }));
      await expect(cloudPricing().test()).rejects.toThrow(
        'Stale: last refreshed 30 hours ago (22 live, 0 catalogue, 2 unavailable).'
      );
    });

    it('is red before the first refresh, and says which button fills it', async () => {
      fetchCloudPricing.mockResolvedValueOnce(cached({ refreshedAt: null, ageMinutes: null }));
      await expect(cloudPricing().test()).rejects.toThrow(/Refresh now/);
    });

    it('is red when the route is missing rather than Connected to nothing', async () => {
      fetchCloudPricing.mockResolvedValueOnce(null);
      await expect(cloudPricing().test()).rejects.toThrow(/404/);
    });
  });

  it('files Qlty under Code quality, with the key the catalogue declares', () => {
    expect(SERVICE_GROUPS.map((group) => group.id)).toContain('code-quality');
    const qlty = SERVICES.find((service) => service.id === 'qlty');
    expect(qlty.group).toBe('code-quality');
    expect(qlty.secrets).toEqual(['QLTY-API-TOKEN']);
    expect(qlty.url).toBe('https://qlty.sh/user/settings/tokens');
  });

  it('puts every service in a group that exists', () => {
    const ids = new Set(SERVICE_GROUPS.map((group) => group.id));
    for (const service of SERVICES) {
      expect(ids, `${service.name} is in group '${service.group}'`).toContain(service.group);
    }
  });

  it('leaves only YouTube out of Test all, and says why in words', () => {
    // Test all presses every beaker at once; YouTube's spends daily quota.
    const skipped = SERVICES.filter((service) => service.skipInTestAll);
    expect(skipped.map((service) => service.id)).toEqual(['youtube']);
    expect(skipped[0].skipInTestAll).toMatch(/quota/i);
  });

  describe('the Agentic AI card (ADR 0052)', () => {
    const card = () => SERVICES.find((service) => service.id === 'agentic');

    it('sits in the Gen AI group with its box for the worker, the engine and the queue', () => {
      expect(card()).toMatchObject({
        group: 'gen-ai',
        name: 'Agentic AI',
        test: null,
        secrets: [],
      });
      expect(card().keyGroups).toEqual([
        { title: 'Worker computer, engine and queue', panel: 'agenticAi' },
      ]);
      expect(card().usedIn).toContain('Social hub (Compose)');
    });

    it('says why there is no Test button, what it costs and that only a fingerprint of the token is kept', () => {
      expect(card().untestedReason).toMatch(/cannot reach the worker computer/);
      expect(card().cost).toMatch(/^Nothing per call/);
      expect(card().costOnLedger).toBeUndefined();
      expect(card().securityNote).toMatch(/hash/);
      expect(card().securityNote).toMatch(/180 days/);
    });
  });
});
