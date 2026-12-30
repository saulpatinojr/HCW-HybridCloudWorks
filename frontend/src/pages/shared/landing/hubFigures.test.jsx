/**
 * A provider hub shows only what the catalogues say.
 *
 * WHY. Eight hubs carried figures typed into the page ("2+ Reference Designs"
 * beside seven designs, "40+ Ready-to-Use Modules" beside six cards, three
 * "Validated Designs" where there were none), course codes no vendor
 * publishes ("GH-FOUND", "TF-MULTI"), and a beta mark the catalogue's own
 * dates had moved past. Each of those is now read from a catalogue. These
 * tests fail when a number or a code is typed into a hub again:
 *
 *   - every figure a hub shows is the one `hubFigures` counts from the
 *     catalogues, in the same order, and nothing else is shown;
 *   - every stop on a certification path is a row of the provider's
 *     catalogue, and every id a hub names is in that catalogue;
 *   - no hub file holds a word shaped like an exam code that no catalogue has;
 *   - no button in a hub's opening, and no "All frameworks" link, opens a
 *     section with nothing in it.
 */
import React from 'react';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getFramework } from '@/config/wellArchitectedPillars';
import { CATALOGUES } from '@/data/catalogues';
import { availableLabs, labs, labsForProvider, labsPath } from '@/data/labs/catalogue';
import { publishedCount } from '@/data/publishedRoutes';
import { linkHasContent } from '@/data/sectionContent';
import { availableCertifications } from '@/lib/certAvailability';
import { todayIso } from '@/lib/certStatus';
import { BLUEPRINTS_BY_PROVIDER } from '@/components/home/homeContent';
import { frameworkGuides, hubFigures, pathStops } from './hubFigures';

vi.mock('react-helmet-async', () => ({ Helmet: () => null }));
vi.mock('@/hooks/useAudioEpisodes', () => ({ default: () => ({ episodes: [] }) }));
vi.mock('@/hooks/useCoderCornerData', () => ({
  useCoderCornerData: () => ({ items: [], loading: false, error: null }),
}));
vi.mock('@/components/landing/ProviderLatestContentPanel', () => ({ default: () => null }));

// The manifest's own counts, unless a test says otherwise for one section.
const pretend = vi.hoisted(() => ({ counts: {} }));
vi.mock('@/data/publishedRoutes', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    publishedCount: (provider, section) =>
      pretend.counts[`${provider}/${section}`] ?? actual.publishedCount(provider, section),
  };
});
afterEach(() => {
  pretend.counts = {};
});

const HUB_MODULES = import.meta.glob('/src/pages/*/LandingPage.jsx', { eager: true });

/** The same files as text, for the scan of what is written in them. */
const HUB_SOURCES = import.meta.glob('/src/pages/*/LandingPage.jsx', {
  query: '?raw',
  import: 'default',
  eager: true,
});

/** `{ provider, Page, certPath }` for every hub, in path order. */
const HUBS = Object.entries(HUB_MODULES)
  .map(([file, module]) => ({
    provider: file.split('/').at(-2),
    file,
    Page: module.default,
    certPath: module.CERT_PATH ?? [],
  }))
  .sort((a, b) => a.provider.localeCompare(b.provider));

/** Hubs that show no figures under their button: Docker's opening is its three guides. */
const NO_FIGURES = ['docker'];

const blueprintsOf = (provider) => BLUEPRINTS_BY_PROVIDER[provider] ?? [];
const certificationsOf = (provider) => CATALOGUES[provider].certifications;

function renderHub({ provider, Page }) {
  return render(
    <MemoryRouter initialEntries={[`/${provider}`]}>
      <Page />
    </MemoryRouter>
  );
}

/** The figures under a hub's button as `[label, value]`, as the page prints them. */
const shownFigures = (container) =>
  [...container.querySelectorAll('.hub-facts > div')].map((row) => [
    row.querySelector('dt').textContent,
    row.querySelector('dd').textContent,
  ]);

/** Every exam code in the nine catalogues, and each word of one: `RHCE (EX294)` gives both. */
const CATALOGUE_CODES = new Set(
  Object.values(CATALOGUES)
    .flatMap((catalogue) => catalogue.certifications.map((row) => row.code))
    .flatMap((code) => [code, ...code.split(/[^A-Za-z0-9-]+/)])
);

/**
 * A word in capitals, with or without digits and hyphens: the shape of an
 * exam code (`AZ-104`, `GH-FOUND`, `GHAS`, `EX999`).
 */
const CODE_SHAPE = /\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*\b/g;

/** The words in a text with that shape, three characters or longer (`CI` and `CD` are not codes). */
const codeShaped = (text) => (text.match(CODE_SHAPE) ?? []).filter((word) => word.length >= 3);

/**
 * Words of that shape the hubs use that are not exams: clouds, products and
 * terms. A new one is added here on purpose, after checking it is not a code.
 */
const NOT_EXAM_CODES = new Set([
  ...['AWS', 'GCP', 'OCI'],
  ...['HCX', 'NSX', 'SDDC', 'WSL', 'EDA', 'OPA', 'VCS', 'SBOM', 'FOCUS'],
  // Two instructions of the lab image's build file, on the Docker hub.
  ...['COPY', 'FROM'],
]);

/** The text a hub file can put on the page: its quoted strings and the words between its tags. */
function writtenText(source) {
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/^import [\s\S]*?;$/gm, '');
  const pieces = code.match(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`[^`]*`|>[^<>{}]+</g) ?? [];
  return pieces.join('\n');
}

/** The addresses of the buttons in a hub's opening. */
const heroButtons = (container) =>
  [...container.querySelectorAll('.hub-buttons a')].map((link) => link.getAttribute('href'));

/** Section pages that show only what is published, by the manifest's name for each. */
const PUBLISHED_SECTIONS = ['blog', 'frameworks', 'code', 'coder-corner', 'audio', 'interviews'];

/** Pages written in the repository, which always have their content. */
const WRITTEN_PAGES = [/^\/tools\/landing-zone$/, /^\/[a-z]+\/(?:workflows|modules|focus)$/];

/** Whether the page at this address has something on it, by the lists the site keeps. */
function opensSomething(href) {
  if (href === labsPath()) return availableLabs.length > 0;
  const [, provider, section] = href.split('/');
  if (section === 'architecture-designs') {
    return blueprintsOf(provider).length + publishedCount(provider, section) > 0;
  }
  if (section === 'education') {
    return availableCertifications(certificationsOf(provider), todayIso()).length > 0;
  }
  if (PUBLISHED_SECTIONS.includes(section)) return publishedCount(provider, section) > 0;
  return WRITTEN_PAGES.some((page) => page.test(href));
}

describe('the nine hubs are all here', () => {
  it('finds a hub for every catalogue', () => {
    expect(HUBS.map((hub) => hub.provider)).toEqual(Object.keys(CATALOGUES).sort());
  });
});

describe.each(HUBS)('$provider hub', (hub) => {
  const { provider } = hub;

  it('shows the figures the catalogues give, and no others', () => {
    const { container } = renderHub(hub);
    const expected = hubFigures({
      provider,
      blueprints: blueprintsOf(provider),
      certifications: certificationsOf(provider),
      today: todayIso(),
    }).map((figure) => [figure.label, String(figure.value)]);
    const shown = shownFigures(container);
    expect(shown).toEqual(NO_FIGURES.includes(provider) ? [] : expected);
    for (const [, value] of shown) expect(value).toMatch(/^[1-9]\d*$/);
  });

  it('names only certifications its catalogue has', () => {
    const ids = new Set(certificationsOf(provider).map((row) => row.id));
    expect(hub.certPath.filter((id) => !ids.has(id))).toEqual([]);
  });

  it('prints each stop of its certification path from the catalogue', () => {
    const { container } = renderHub(hub);
    const expected = pathStops(certificationsOf(provider), hub.certPath, todayIso());
    const shown = [...container.querySelectorAll('.hub-path li h3')].map((h) => h.textContent);
    expect(shown).toEqual(expected.map((stop) => stop.title));
  });

  it('holds no exam code the catalogues do not have', () => {
    const source = HUB_SOURCES[hub.file];
    expect(source).toContain('ProviderLandingTemplate');
    const unknown = codeShaped(writtenText(source)).filter(
      (word) => !CATALOGUE_CODES.has(word) && !NOT_EXAM_CODES.has(word)
    );
    expect(unknown).toEqual([]);
  });

  it('opens with buttons that lead to something', () => {
    const { container } = renderHub(hub);
    const buttons = heroButtons(container);
    expect(buttons.length).toBeGreaterThan(0);
    expect(buttons.filter((href) => !opensSomething(href))).toEqual([]);
  });

  it('types no number into a guide card', () => {
    const { container } = renderHub(hub);
    const fromPillarList = new Set(frameworkGuides(provider).map((guide) => guide.name));
    const typed = [...container.querySelectorAll('.hub-card-guide')]
      .filter((card) => !fromPillarList.has(card.querySelector('h3').textContent))
      .map((card) => card.textContent)
      .filter((text) => /\d/.test(text));
    expect(typed).toEqual([]);
  });

  it('draws no link to a section page with nothing on it, anywhere on the page', () => {
    // Every link the hub draws: its buttons, its cards and each section's
    // "All …" link. The rule is the one the menus and the search use.
    const { container } = renderHub(hub);
    const hrefs = [...container.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'));
    expect(hrefs.length).toBeGreaterThan(3);
    expect(hrefs.filter((href) => href.startsWith('/') && !linkHasContent(href))).toEqual([]);
  });

  it('links to its frameworks page only when something is published there', () => {
    const { container } = renderHub(hub);
    const link = container.querySelector(`a[href="/${provider}/frameworks"]`);
    if (publishedCount(provider, 'frameworks') === 0) expect(link).toBeNull();
  });
});

describe('the scan for exam codes', () => {
  it('finds a code with no hyphen, and one with', () => {
    const source = "const cards = [{ code: 'GHAS' }, { code: 'EX999' }];\n<p>TF-MULTI and AWS</p>";
    const found = codeShaped(writtenText(source));
    expect(found).toEqual(['GHAS', 'EX999', 'TF-MULTI', 'AWS']);
    expect(found.filter((w) => !CATALOGUE_CODES.has(w) && !NOT_EXAM_CODES.has(w))).toEqual([
      'GHAS',
      'EX999',
      'TF-MULTI',
    ]);
  });

  it('does not read comments, imports or names in the code', () => {
    const source = "// GH-FOUND\n/* TF-MULTI */\nimport X from '@/NOPE';\nconst DESIGNS = [];";
    expect(codeShaped(writtenText(source))).toEqual([]);
  });
});

describe('links that depend on what is published', () => {
  const hubOf = (provider) => HUBS.find((hub) => hub.provider === provider);
  const linkNamed = (container, name) =>
    [...container.querySelectorAll('a')].find((link) => link.textContent.includes(name));

  it('shows "All frameworks" once a framework is published', () => {
    expect(linkNamed(renderHub(hubOf('azure')).container, 'All frameworks')).toBeUndefined();
    pretend.counts = { 'azure/frameworks': 2 };
    const link = linkNamed(renderHub(hubOf('azure')).container, 'All frameworks');
    expect(link).toHaveAttribute('href', '/azure/frameworks');
  });

  it('opens VMware with its certifications until it has a design', () => {
    expect(heroButtons(renderHub(hubOf('vmware')).container)).toEqual(['/vmware/education']);
    pretend.counts = { 'vmware/architecture-designs': 1 };
    const { container } = renderHub(hubOf('vmware'));
    expect(heroButtons(container)).toEqual(['/vmware/architecture-designs']);
    expect(linkNamed(container, 'All designs')).toHaveAttribute(
      'href',
      '/vmware/architecture-designs'
    );
  });

  it('opens Ansible and GitHub with the code list only once code is published', () => {
    expect(heroButtons(renderHub(hubOf('ansible')).container)).toEqual(['/ansible/education']);
    expect(heroButtons(renderHub(hubOf('github')).container)).toEqual(['/github/workflows']);
    // The count of the Code page itself, as the sitemap reads it: the one
    // rule for an empty section (data/sectionContent.js).
    pretend.counts = { 'ansible/code': 1, 'github/code': 1 };
    expect(heroButtons(renderHub(hubOf('ansible')).container)).toEqual(['/ansible/code']);
    expect(heroButtons(renderHub(hubOf('github')).container)).toEqual([
      '/github/workflows',
      '/github/code',
    ]);
  });
});

describe('figures on a fixed day', () => {
  // Typed on purpose: these are what the catalogues held on 2026-12-30. A
  // catalogue change that moves one is a reason to read this line again.
  const figuresOf = (provider) =>
    Object.fromEntries(
      hubFigures({
        provider,
        blueprints: blueprintsOf(provider),
        certifications: certificationsOf(provider),
        today: '2026-12-30',
      }).map((figure) => [figure.label, figure.value])
    );

  it('counts four Terraform certifications', () => {
    expect(figuresOf('terraform').Certifications).toBe(4);
  });

  it('counts seven Azure designs and five pillars', () => {
    const azure = figuresOf('azure');
    expect(azure['Reference designs']).toBe(7);
    expect(azure['Azure Well-Architected Framework pillars']).toBe(5);
  });

  it('shows no design figure for VMware', () => {
    expect(figuresOf('vmware')).not.toHaveProperty('Reference designs');
  });
});

describe('the browser labs figure', () => {
  it.each(Object.keys(CATALOGUES))('counts only %s labs that are available', (provider) => {
    const counted = labsForProvider(provider);
    expect(counted.every((lab) => lab.status === 'available')).toBe(true);
    const listed = labs.filter(
      (lab) => lab.status === 'available' && lab.providers.includes(provider)
    );
    expect(counted.map((lab) => lab.id)).toEqual(listed.map((lab) => lab.id));
  });

  it('leaves a lab that is coming out of the count', () => {
    const coming = labs.filter((lab) => lab.status === 'coming');
    for (const lab of coming) {
      for (const provider of lab.providers) {
        expect(labsForProvider(provider).map((row) => row.id)).not.toContain(lab.id);
      }
    }
  });
});

describe('hubFigures', () => {
  it('counts each figure from its catalogue', () => {
    const today = '2026-12-30';
    const figures = hubFigures({
      provider: 'azure',
      blueprints: blueprintsOf('azure'),
      certifications: certificationsOf('azure'),
      today,
    });
    expect(figures).toEqual([
      {
        label: 'Azure Well-Architected Framework pillars',
        value: getFramework('azure').pillars.length,
      },
      { label: 'Reference designs', value: blueprintsOf('azure').length },
      {
        label: 'Certifications',
        value: availableCertifications(certificationsOf('azure'), today).length,
      },
      { label: 'Browser labs', value: labsForProvider('azure').length },
    ]);
  });

  it('leaves out a figure that counts nothing', () => {
    // VMware has no design and no framework in the pillar list.
    const labels = hubFigures({
      provider: 'vmware',
      blueprints: [],
      certifications: certificationsOf('vmware'),
      today: '2026-12-30',
    }).map((figure) => figure.label);
    expect(labels).not.toContain('Reference designs');
    expect(labels.some((label) => /pillars|domains/.test(label))).toBe(false);
    expect(hubFigures({ provider: 'vmware', today: '2026-12-30' })).toEqual(
      labsForProvider('vmware').length > 0
        ? [{ label: 'Browser labs', value: labsForProvider('vmware').length }]
        : []
    );
  });

  it('calls the FinOps lines domains', () => {
    const [first] = hubFigures({ provider: 'finops', today: '2026-12-30' });
    expect(first).toEqual({ label: 'FinOps Framework domains', value: 4 });
    expect(getFramework('finops').pillars).toHaveLength(4);
  });
});

describe('pathStops', () => {
  const rows = [
    { id: 'made-up-1', slug: 'made-up-1', code: 'MU-1', title: 'Made-up one', level: 'Associate' },
    {
      id: 'made-up-2',
      slug: 'made-up-2',
      code: 'MU-2',
      title: 'Made-up two',
      level: 'Associate',
      status: 'beta',
      betaEndDate: '2026-05-07',
      topics: ['a', 'b', 'c', 'd'],
    },
    { id: 'made-up-3', code: 'MU-3', title: 'Made-up three', status: 'retired' },
  ];

  it('keeps the order asked for and reads each stop from its row', () => {
    const stops = pathStops(rows, ['made-up-2', 'made-up-1'], '2026-05-01');
    expect(stops.map((stop) => stop.code)).toEqual(['MU-2', 'MU-1']);
    expect(stops[0].topics).toEqual(['a', 'b', 'c']);
  });

  it('says beta only while the row is in beta', () => {
    const [during] = pathStops(rows, ['made-up-2'], '2026-05-01');
    const [after] = pathStops(rows, ['made-up-2'], '2026-06-01');
    expect(during.statusWord).toBe('beta');
    expect(after.statusWord).toBeNull();
  });

  it('leaves out an id the catalogue lacks and a row that cannot be booked', () => {
    expect(pathStops(rows, ['made-up-9', 'made-up-3', 'made-up-1'], '2026-05-01')).toHaveLength(1);
  });

  it('does not mark AI-103 as a beta once its beta has closed', () => {
    const [stop] = pathStops(certificationsOf('azure'), ['ai-103'], '2026-12-30');
    expect(stop.code).toBe('AI-103');
    expect(stop.statusWord).toBeNull();
  });
});

describe('frameworkGuides', () => {
  it.each(['aws', 'azure', 'gcp', 'finops'])(
    'reads the %s card from the pillar list',
    (provider) => {
      const framework = getFramework(provider);
      const [card] = frameworkGuides(provider);
      expect(card.name).toBe(framework.frameworkName);
      expect(card.description.startsWith(`${framework.pillars.length} `)).toBe(true);
      for (const pillar of framework.pillars) expect(card.description).toContain(pillar.label);
    }
  );

  it('has no card for a provider the pillar list does not cover', () => {
    expect(frameworkGuides('vmware')).toEqual([]);
  });

  it.each(['aws', 'azure', 'gcp'])(
    'opens the page of the clouds’ pillars from the %s card',
    (provider) => {
      expect(frameworkGuides(provider)[0].to).toBe('/frameworks');
    }
  );

  it('gives the FinOps card no link: that page shows the three clouds only', () => {
    expect(frameworkGuides('finops')[0]).not.toHaveProperty('to');
  });
});

describe.each(HUBS.filter(({ provider }) => ['aws', 'azure', 'gcp'].includes(provider)))(
  'the framework card on the $provider hub',
  (hub) => {
    it('is a link to /frameworks, named by the framework, with no new words on it', () => {
      const { container } = renderHub(hub);
      const [guide] = frameworkGuides(hub.provider);
      const card = [...container.querySelectorAll('a.hub-card-guide')].find(
        (link) => link.querySelector('h3')?.textContent === guide.name
      );
      expect(card).toBeTruthy();
      expect(card.getAttribute('href')).toBe('/frameworks');
      // The card holds its name and its description, as before, and nothing else.
      expect(card.textContent).toBe(`${guide.name}${guide.description}`);
    });
  }
);

describe('the framework card on the FinOps hub', () => {
  it('stays plain text', () => {
    const hub = HUBS.find(({ provider }) => provider === 'finops');
    const { container } = renderHub(hub);
    const [guide] = frameworkGuides('finops');
    const cards = [...container.querySelectorAll('.hub-card-guide')].filter(
      (card) => card.querySelector('h3')?.textContent === guide.name
    );
    expect(cards).toHaveLength(1);
    expect(cards[0].tagName).toBe('DIV');
  });
});
