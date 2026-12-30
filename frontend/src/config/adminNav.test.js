import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import {
  NAV_GROUPS,
  NAV_ITEMS,
  ROLE_NAMES,
  formerGroupFor,
  labelSlug,
  landingItemFor,
  navGroupFor,
  navItemById,
  navItemFor,
  roleLabel,
  roleLevel,
  satisfiesRole,
  visibleNavFor,
} from './adminNav';

/** Every tab list in the portal, by the folder its `tabs.js` is in. */
const TAB_LISTS = Object.fromEntries(
  Object.entries(
    import.meta.glob(['../components/admin/*/tabs.js', '../pages/admin/*/tabs.js'], { eager: true })
  ).map(([file, module]) => [file.split('/').at(-2), module.TABS])
);

describe('navItemFor', () => {
  it('matches a route exactly, then by longest prefix, never the bare /admin for deeper paths', () => {
    expect(navItemFor('/admin').label).toBe('Home');
    expect(navItemFor('/admin/review-queue').label).toBe('Review queue');
    expect(navItemFor('/admin/review-queue/abc123').label).toBe('Review queue');
    expect(navItemFor('/admin/editor/abc123').label).toBe('Editor');
    expect(navItemFor('/admin/ai-engine/docs/gemini').label).toBe('AI engine');
    expect(navItemFor('/admin/nope')).toBeNull();
    expect(navItemFor('')).toBeNull();
  });

  it('does not read a renamed slug as a prefix of its old one', () => {
    // /admin/platform-settings must not resolve through /admin/platform (the
    // old slug, now a redirect) and the reverse; only an exact match or a
    // deeper path under the item counts.
    expect(navItemFor('/admin/platform')).toBeNull();
    expect(navItemFor('/admin/platform-settings').label).toBe('Platform settings');
  });
});

/**
 * The finding (AP-F13, #937): the menu said "Publish", the address bar said
 * /admin/published, the heading said something else again. The route is the
 * label's slug, so the three cannot drift; the old slugs are redirects
 * (adminRedirects.test.jsx).
 */
describe('the route is the label', () => {
  it('slugs a label the way the routes are spelt', () => {
    expect(labelSlug('Review queue')).toBe('review-queue');
    expect(labelSlug('Listen & Learn')).toBe('listen-and-learn');
    expect(labelSlug('Platform settings')).toBe('platform-settings');
    expect(labelSlug('  Home ')).toBe('home');
  });

  it('routes every item at /admin/<slug of its label>', () => {
    for (const item of NAV_ITEMS) {
      const expected = item.label === 'Home' ? '/admin' : `/admin/${labelSlug(item.label)}`;
      expect(item.to, item.label).toBe(expected);
    }
  });

  it('gives every item a unique id, the route segment, findable by navItemById', () => {
    const ids = NAV_ITEMS.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(navItemById('dashboard').to).toBe('/admin');
    expect(navItemById('review-queue').label).toBe('Review queue');
    expect(navItemById('newsletter-hub').to).toBe('/admin/newsletter-hub');
    expect(navItemById('queue')).toBeNull();
  });
});

/**
 * Owner decisions of 2026-11-29 and 2026-11-30 (#1951): no Blade, Page or Tab
 * is named for a vendor or a vendor's product. Three Pages were (now
 * Networking, Search insights and Link hub) and two Tabs were (now Cloud
 * Spend on Cost and Workspaces on Labs). A vendor's name still belongs
 * inside a Page (its cards, its tabs' content, its description), never in
 * the menu.
 */
describe('no Blade, Page or Tab is named for a vendor (#1951)', () => {
  /**
   * The vendors and vendor products whose services the admin portal shows.
   * This list is kept by hand: when the portal gains a new vendor (a new
   * card on Integrations → Services), add the vendor's name here as well.
   * Checked against the card names in serviceRegistry.jsx on 2026-11-30.
   *
   * One card's name is left out on purpose: "Microsoft Learn". "Microsoft"
   * is on the list; "Learn" alone is an ordinary word, and the Page "Listen
   * & Learn" is named for what the owner does there.
   */
  const VENDOR_NAMES = [
    'Cloudflare',
    'Google',
    'Gemini',
    'Search Console',
    'Microsoft',
    'Azure',
    'Entra',
    'Foundry',
    'GitHub',
    'Copilot',
    'Anthropic',
    'Claude',
    'OpenAI',
    'NVIDIA',
    'AWS',
    'ElevenLabs',
    'Telegram',
    'Resend',
    'Linkie',
    'Coder',
    'Publer',
    'Plaud',
    'Podbean',
    'StreamYard',
    'Sessionize',
    'Credly',
    'YouTube',
    'Firecrawl',
    'Replicate',
    'Hostinger',
    'Qlty',
  ];

  /**
   * The labels the owner chose to keep on 2026-11-30, although each holds a
   * name on the list above. "Coder Corner" is a section of the public site
   * for people who write code, not the vendor's product. The two Tabs on the
   * Agents Page are the agents' own display names. Adding a label here is
   * the owner's decision, never a way to make this test pass.
   */
  const KEPT_BY_OWNER = ['Coder Corner', 'Claude Publisher', 'Claude Network Guy'];

  /**
   * A vendor's name as a whole word, any capitals: "AWS" is not found in
   * "Draws". The names on the list are letters, digits and spaces only, so
   * they go into the pattern as they are.
   */
  const asWholeWord = (vendor) => new RegExp(`(^|[^a-z0-9])${vendor.toLowerCase()}($|[^a-z0-9])`);

  /** The vendor names a label holds, unless the owner chose to keep the label. */
  const vendorsIn = (label) =>
    KEPT_BY_OWNER.includes(label)
      ? []
      : VENDOR_NAMES.filter((vendor) => asWholeWord(vendor).test(label.toLowerCase()));

  it('holds only names that are safe to put in a pattern as they are', () => {
    for (const vendor of VENDOR_NAMES) expect(vendor, vendor).toMatch(/^[A-Za-z0-9 ]+$/);
  });

  it('finds a vendor as a whole word, in any capitals, and not inside another word', () => {
    expect(vendorsIn('Cloudflare')).toEqual(['Cloudflare']);
    expect(vendorsIn('azure costs')).toEqual(['Azure']);
    expect(vendorsIn('Google Search Console')).toEqual(['Google', 'Search Console']);
    expect(vendorsIn('Draws')).toEqual([]);
    expect(vendorsIn('Resending')).toEqual([]);
    expect(vendorsIn('Coder Corner')).toEqual([]);
    expect(vendorsIn('Decoder')).toEqual([]);
  });

  it('keeps every vendor name out of the Blade and Page labels', () => {
    const labels = [...NAV_GROUPS.map((group) => group.label), ...NAV_ITEMS.map((i) => i.label)];
    for (const label of labels) expect(vendorsIn(label), label).toEqual([]);
  });

  it('keeps every vendor name out of the Tab labels', () => {
    expect(Object.keys(TAB_LISTS).length).toBeGreaterThan(15);
    for (const [pageId, tabs] of Object.entries(TAB_LISTS)) {
      for (const tab of tabs) {
        expect(vendorsIn(tab.label), `${pageId}: ${tab.label}`).toEqual([]);
      }
    }
  });

  /**
   * Every Page's tab list lives in a tabs.js, so the
   * test above covers every Tab label (#1951; Platform settings, the
   * Newsletter hub and Search insights were the last to move). A page file
   * that writes a tab list of its own again would slip past that test, so
   * the page files are read as text to make sure none does. They are found
   * by looking, not from a list of file names, so a new Page is read too.
   */
  const pagesFolder = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    'pages',
    'admin'
  );

  /** The labels of a `TABS = [ … ]` list written out in a page file, or [] when it has none. */
  const inPageTabLabels = (source) => {
    const list = /\bconst TABS = (?:Object\.freeze\()?\[([\s\S]*?)\n\]/.exec(source);
    if (!list) return [];
    return [...list[1].matchAll(/\blabel:\s*(['"`])(.*?)\1/g)].map((match) => match[2]);
  };

  const pagesWithOwnTabs = fs
    .readdirSync(pagesFolder)
    .filter((name) => name.endsWith('Page.jsx'))
    .map((name) => ({
      name,
      labels: inPageTabLabels(fs.readFileSync(path.join(pagesFolder, name), 'utf8')),
    }))
    .filter((page) => page.labels.length > 0);

  it('finds no page file that writes a tab list of its own', () => {
    // Put the list in the Page's tabs.js, so the label rules above read it.
    expect(pagesWithOwnTabs.map((page) => page.name)).toEqual([]);
  });

  it('reads a tab list the way the page files write it', () => {
    const sample = [
      'const TABS = Object.freeze([',
      "  { id: 'one', label: 'First tab' },",
      '  { id: "two", label: "Second tab" },',
      ']);',
    ].join('\n');
    expect(inPageTabLabels(sample)).toEqual(['First tab', 'Second tab']);
    expect(inPageTabLabels('const OTHER = [];')).toEqual([]);
  });

  it('still lists every label the owner chose to keep, so the kept list holds nothing stale', () => {
    const labels = new Set([
      ...NAV_ITEMS.map((item) => item.label),
      ...Object.values(TAB_LISTS).flatMap((tabs) => tabs.map((tab) => tab.label)),
    ]);
    for (const kept of KEPT_BY_OWNER) expect(labels.has(kept), kept).toBe(true);
  });

  it('names the three renamed Pages by what the owner does there, at the new ids', () => {
    expect(navItemById('networking')).toMatchObject({
      label: 'Networking',
      to: '/admin/networking',
    });
    expect(navItemById('search-insights')).toMatchObject({
      label: 'Search insights',
      to: '/admin/search-insights',
    });
    expect(navItemById('link-hub')).toMatchObject({ label: 'Link hub', to: '/admin/link-hub' });
    // The old ids name nothing, so code still reading one fails loudly.
    for (const oldId of ['cloudflare', 'search-console', 'linkie-hub']) {
      expect(navItemById(oldId), oldId).toBeNull();
    }
  });

  it('renames the two Tabs by label only, so a `?tab=` link written before still opens them', () => {
    expect(TAB_LISTS.cost.find((tab) => tab.id === 'azure').label).toBe('Cloud spend');
    expect(TAB_LISTS.labs.find((tab) => tab.id === 'coder').label).toBe('Workspaces');
  });
});

describe('navGroupFor', () => {
  it('finds the group an item belongs to', () => {
    const labs = NAV_ITEMS.find((i) => i.label === 'Labs');
    expect(navGroupFor(labs).label).toBe('Enhanced');
    expect(navGroupFor({ to: '/x' })).toBeNull();
  });
});

describe('the registry', () => {
  it('is frozen so a page cannot rewrite the menu', () => {
    expect(Object.isFrozen(NAV_GROUPS)).toBe(true);
    expect(Object.isFrozen(NAV_ITEMS)).toBe(true);
  });
});

/**
 * Role gating (AP-F4, #928): every item names the lowest role the server
 * accepts on the routes it exists to call, and the menu is cut to it.
 */
describe('the role ladder', () => {
  it('is the server ladder, lowest first, and an unknown name sits below all of it', () => {
    expect(ROLE_NAMES).toEqual(['viewer', 'editor', 'publisher', 'super_admin']);
    expect(ROLE_NAMES.map(roleLevel)).toEqual([1, 2, 3, 4]);
    expect(roleLevel('PUBLISHER')).toBe(3);
    expect(roleLevel('publishor')).toBe(0);
    expect(roleLevel(null)).toBe(0);
  });

  it('satisfies a requirement at the role and above, never on an unknown requirement', () => {
    expect(satisfiesRole('editor', 'editor')).toBe(true);
    expect(satisfiesRole('super_admin', 'viewer')).toBe(true);
    expect(satisfiesRole('editor', 'publisher')).toBe(false);
    expect(satisfiesRole(null, 'viewer')).toBe(false);
    expect(satisfiesRole('super_admin', 'owner')).toBe(false);
  });

  it('prints a role the way the chrome shows it', () => {
    expect(roleLabel('super_admin')).toBe('Super admin');
    expect(roleLabel('viewer')).toBe('Viewer');
    expect(roleLabel('')).toBe('Unknown role');
  });
});

describe('minRole on every item', () => {
  it('names a role from the ladder on every item', () => {
    for (const item of NAV_ITEMS) {
      expect(ROLE_NAMES, item.label).toContain(item.minRole);
    }
  });

  it('reads the server: Home and Health are viewer reads, Publish and the Doc vault are publisher, the Session catalog, Events, the Cert tracker and the Agent vault are super_admin, the rest is editor', () => {
    /** An item's role by its label, so the assertions read as the table above ITEMS does. */
    const roleOf = (label) => NAV_ITEMS.find((item) => item.label === label).minRole;
    expect(roleOf('Home')).toBe('viewer');
    expect(roleOf('Health')).toBe('viewer');
    expect(roleOf('Publish')).toBe('publisher');
    // Private letters and applications: above the editor role collaborators hold (doc-vault/model.js).
    expect(roleOf('Doc vault')).toBe('publisher');
    // The owner's private reviewer notes and scores: the owner's own role (session-catalog/model.js).
    expect(roleOf('Session catalog')).toBe('super_admin');
    // The owner's own trips, costs and who pays (attend-events/lists.js EVENTS_ROLE, #2228).
    expect(roleOf('Events')).toBe('super_admin');
    // The owner's own vouchers, deadlines and study (cert-tracker/lists.js TRACKER_ROLE, #2436).
    expect(roleOf('Cert tracker')).toBe('super_admin');
    // The agents' notes and their switches (agent-notes/handlers.js, ADR 0057).
    expect(roleOf('Agent vault')).toBe('super_admin');
    for (const label of ['Review queue', 'Live pages', 'Integrations', 'Platform settings']) {
      expect(roleOf(label), label).toBe('editor');
    }
    const rest = NAV_ITEMS.filter(
      (item) =>
        ![
          'Home',
          'Health',
          'Publish',
          'Doc vault',
          'Session catalog',
          'Events',
          'Cert tracker',
          'Agent vault',
        ].includes(item.label)
    );
    expect(rest.every((item) => item.minRole === 'editor')).toBe(true);
  });
});

describe('visibleNavFor', () => {
  /** The labels `role` is shown, flat, so a case compares the whole menu in one line. */
  const labels = (role) => visibleNavFor(role).flatMap((group) => group.items.map((i) => i.label));
  /** The groups `role` is shown, so an empty group that was dropped shows up as a missing id. */
  const groupIds = (role) => visibleNavFor(role).map((group) => group.id);

  it('shows a viewer Home and Health only, with the empty groups dropped', () => {
    expect(labels('viewer')).toEqual(['Home', 'Health']);
    expect(groupIds('viewer')).toEqual(['home', 'platform']);
  });

  it('shows an editor everything but Publish, the Doc vault and the owner-only Pages, in registry order', () => {
    const editor = labels('editor');
    expect(editor).not.toContain('Publish');
    expect(editor).not.toContain('Doc vault');
    expect(editor).not.toContain('Session catalog');
    expect(editor).not.toContain('Events');
    expect(editor).not.toContain('Cert tracker');
    expect(editor).not.toContain('Agent vault');
    expect(editor).toEqual(
      NAV_ITEMS.filter((i) => !i.requiresBrain)
        .map((i) => i.label)
        .filter(
          (l) =>
            ![
              'Publish',
              'Doc vault',
              'Session catalog',
              'Events',
              'Cert tracker',
              'Agent vault',
            ].includes(l)
        )
    );
    expect(groupIds('editor')).toEqual(NAV_GROUPS.map((g) => g.id));
  });

  it('shows a publisher every Page but the owner-only ones, and a super_admin the whole registry', () => {
    expect(labels('publisher')).toEqual(
      NAV_ITEMS.filter((i) => !i.requiresBrain && i.minRole !== 'super_admin').map((i) => i.label)
    );
    expect(labels('publisher')).not.toContain('Session catalog');
    expect(labels('super_admin')).toEqual(
      NAV_ITEMS.filter((i) => !i.requiresBrain).map((i) => i.label)
    );
  });

  it('treats an unknown or missing role as a viewer, never as more', () => {
    expect(labels('owner')).toEqual(labels('viewer'));
    expect(labels(null)).toEqual(labels('viewer'));
    expect(labels(undefined)).toEqual(labels('viewer'));
  });

  it('keeps Home for every role, first', () => {
    for (const role of [...ROLE_NAMES, null]) {
      expect(labels(role)[0], String(role)).toBe('Home');
    }
  });

  it('hands back the registry items themselves, so navGroupFor still finds them', () => {
    const health = visibleNavFor('viewer')
      .flatMap((group) => group.items)
      .find((item) => item.label === 'Health');
    expect(navGroupFor(health).id).toBe('platform');
    expect(Object.isFrozen(NAV_GROUPS)).toBe(true);
  });
});

describe('owner-only Second Brain navigation', () => {
  it('requires a server-derived capability even for a super_admin', () => {
    expect(
      visibleNavFor('super_admin')
        .flatMap((g) => g.items)
        .some((i) => i.id === 'second-brain')
    ).toBe(false);
    expect(
      visibleNavFor('editor', { brain: true })
        .flatMap((g) => g.items)
        .some((i) => i.id === 'second-brain')
    ).toBe(true);
    expect(
      visibleNavFor('viewer', { brain: true })
        .flatMap((g) => g.items)
        .some((i) => i.id === 'second-brain')
    ).toBe(false);
  });

  it('shows Bee right after Second Brain, to the same account only (ADR 0058)', () => {
    const creative = (role, capabilities) =>
      visibleNavFor(role, capabilities)
        .find((g) => g.id === 'creative')
        .items.map((i) => i.to);
    // Last in Creative since 2026-12-30, so the Blade opens on New content and not on a notes tool.
    expect(creative('super_admin', { brain: true }).slice(-2)).toEqual([
      '/admin/second-brain',
      '/admin/bee',
    ]);
    expect(creative('super_admin')).not.toContain('/admin/bee');
  });
});

/**
 * The regrouping by task (2026-12-30). Pages moved between Blades; nothing
 * about a Page itself changed. The list below is every Page's id and route as
 * they were before the regrouping, written out, so a route or an id that
 * changes, a Page that goes missing and a Page listed twice all fail here.
 */
describe('regrouped by task, with every route unchanged', () => {
  const ROUTES_BEFORE = {
    dashboard: '/admin',
    'new-content': '/admin/new-content',
    drafts: '/admin/drafts',
    interviews: '/admin/interviews',
    'review-queue': '/admin/review-queue',
    editor: '/admin/editor',
    publish: '/admin/publish',
    'live-pages': '/admin/live-pages',
    'listen-and-learn': '/admin/listen-and-learn',
    labs: '/admin/labs',
    frameworks: '/admin/frameworks',
    'coder-corner': '/admin/coder-corner',
    blogs: '/admin/blogs',
    'forge-studio': '/admin/forge-studio',
    'prompt-library': '/admin/prompt-library',
    'image-prompts': '/admin/image-prompts',
    'image-gallery': '/admin/image-gallery',
    'second-brain': '/admin/second-brain',
    bee: '/admin/bee',
    calendar: '/admin/calendar',
    'newsletter-hub': '/admin/newsletter-hub',
    'social-hub': '/admin/social-hub',
    'link-hub': '/admin/link-hub',
    'recording-hub': '/admin/recording-hub',
    speaking: '/admin/speaking',
    'session-catalog': '/admin/session-catalog',
    events: '/admin/events',
    certifications: '/admin/certifications',
    'cert-tracker': '/admin/cert-tracker',
    ambassador: '/admin/ambassador',
    'doc-vault': '/admin/doc-vault',
    'agent-vault': '/admin/agent-vault',
    'ai-engine': '/admin/ai-engine',
    agents: '/admin/agents',
    'platform-settings': '/admin/platform-settings',
    health: '/admin/health',
    integrations: '/admin/integrations',
    networking: '/admin/networking',
    cost: '/admin/cost',
    'search-insights': '/admin/search-insights',
  };

  /** The Blade each Page is under, by the Page's id. */
  const bladeOf = (id) => navGroupFor(navItemById(id)).id;

  it('holds the same forty Pages, each exactly once, at the id and route it had', () => {
    expect(Object.keys(ROUTES_BEFORE)).toHaveLength(40);
    expect(NAV_ITEMS).toHaveLength(40);
    expect(Object.fromEntries(NAV_ITEMS.map((item) => [item.id, item.to]))).toEqual(ROUTES_BEFORE);
    const inBlades = NAV_GROUPS.flatMap((group) => group.items.map((item) => item.id));
    expect(inBlades.slice().sort()).toEqual(Object.keys(ROUTES_BEFORE).sort());
  });

  it('keeps the eight Blades and their names', () => {
    expect(NAV_GROUPS.map((group) => group.label)).toEqual([
      'Home',
      'Pipeline',
      'Enhanced',
      'Creative',
      'Amplify',
      'Spotlight',
      'AI',
      'Platform',
    ]);
  });

  it('puts every Page that starts a piece under Creative', () => {
    for (const id of ['new-content', 'drafts', 'interviews', 'blogs', 'forge-studio']) {
      expect(bladeOf(id), id).toBe('creative');
    }
  });

  it('leaves Pipeline the four Pages a piece is decided on, in the order the work happens', () => {
    expect(NAV_GROUPS.find((group) => group.id === 'pipeline').items.map((i) => i.id)).toEqual([
      'review-queue',
      'editor',
      'publish',
      'live-pages',
    ]);
  });

  it('names the Blade each moved Page left, and none for a Page that stayed', () => {
    const moved = Object.fromEntries(
      NAV_ITEMS.filter((item) => item.was).map((item) => [item.id, formerGroupFor(item).label])
    );
    expect(moved).toEqual({
      'new-content': 'Pipeline',
      drafts: 'Pipeline',
      interviews: 'Pipeline',
      blogs: 'Enhanced',
      'prompt-library': 'Creative',
    });
    // A moved Page is under another Blade now, never the one it names.
    for (const item of NAV_ITEMS.filter((i) => i.was)) {
      expect(navGroupFor(item).id, item.label).not.toBe(item.was);
    }
    expect(formerGroupFor(navItemById('labs'))).toBeNull();
    expect(formerGroupFor(null)).toBeNull();
  });
});

/**
 * A Blade opens its default Page, chosen by name, not whichever Page is first
 * in the list (the Platform Blade used to open on the settings index).
 */
describe('the Page a Blade opens on', () => {
  /** The route each Blade opens for `role`, by the Blade's id. */
  const landings = (role, capabilities) =>
    Object.fromEntries(
      visibleNavFor(role, capabilities).map((group) => [group.id, landingItemFor(group).to])
    );

  it('opens each Blade on its most-used Page for the owner', () => {
    expect(landings('super_admin', { brain: true })).toEqual({
      home: '/admin',
      pipeline: '/admin/review-queue',
      enhanced: '/admin/listen-and-learn',
      creative: '/admin/new-content',
      amplify: '/admin/calendar',
      spotlight: '/admin/speaking',
      ai: '/admin/agent-vault',
      platform: '/admin/health',
    });
  });

  it('names a default Page of its own on every Blade', () => {
    for (const group of NAV_GROUPS) {
      expect(
        group.items.map((item) => item.id),
        group.label
      ).toContain(group.defaultPage);
    }
  });

  it('opens the first Page a role can open when the default is not one of them', () => {
    // Agent vault is the owner's alone, so an editor's AI Blade opens on AI engine.
    expect(landings('editor').ai).toBe('/admin/ai-engine');
    expect(landings('editor').platform).toBe('/admin/health');
    expect(landings('viewer')).toEqual({ home: '/admin', platform: '/admin/health' });
    expect(landingItemFor({ items: [] })).toBeNull();
  });
});

/**
 * Acceptance: every Page is at most two presses from Home. On a computer the
 * first press is a Blade in the side bar, which opens the Blade's default
 * Page and shows the row of that Blade's Pages; the second press is a Page in
 * that row. On a phone the first press is Menu, which lists every Page, and
 * the second is the Page.
 */
describe('every Page is at most two presses from Home', () => {
  /** How many presses reach `item` through the side bar and the row of Pages. */
  const pressesTo = (item, groups) => {
    const blade = groups.find((group) => group.items.includes(item));
    if (!blade) return Infinity;
    return landingItemFor(blade) === item ? 1 : 2;
  };

  const CASES = [
    ['viewer', {}],
    ['editor', {}],
    ['publisher', {}],
    ['super_admin', {}],
    ['super_admin', { brain: true }],
  ];

  it.each(CASES)('reaches every Page a %s is shown in one or two presses', (role, capabilities) => {
    const groups = visibleNavFor(role, capabilities);
    const pages = groups.flatMap((group) => group.items);
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages) {
      expect(pressesTo(page, groups), page.label).toBeLessThanOrEqual(2);
    }
  });

  it('reaches all forty Pages for the owner, and a Page in no Blade would not count', () => {
    const groups = visibleNavFor('super_admin', { brain: true });
    expect(groups.flatMap((group) => group.items)).toHaveLength(40);
    expect(pressesTo({ id: 'nowhere' }, groups)).toBe(Infinity);
  });
});
