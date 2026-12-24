/**
 * The third colour pass (#1951): what a colour means on Speaking,
 * Certifications, Link Hub, Doc Vault, the image pages, Social Hub, Forge
 * Studio, Agents, Submit URLs, Search Insights, Networking and Second Brain.
 *
 * Each test holds one decision from that pass, so a later change that
 * reverses it fails with the reason. The palette itself is held by
 * admin-colour.test.js, and the first two passes by admin-tones.test.jsx.
 */
import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { getIssuerOptions } from '@/lib/certIssuers';
import { toneClasses } from '@/lib/status';
import { StatsStrip } from '@/components/admin/certifications/CatalogTab';
import CertCard from '@/components/admin/certifications/CertCard';
import { FAMILY_ICONS } from '@/components/admin/cloudflare/CloudflareOverview';
import { QUEUE_STATUS } from '@/components/admin/forge-studio/queueModel';
import PromptSetCard from '@/components/admin/images/PromptSetCard';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { BAR_LOOKS, BarKey } from '@/components/admin/search-console/IndexingTab';
import { LINE_LOOKS } from '@/components/admin/search-console/PerformanceTab';
import { TONE_TEXT } from '@/components/admin/search-console/shared';
import { ACCOUNT_ON, AccountToggle, PlatformBadge } from '@/components/admin/social/shared';
import { PLATFORM_META } from '@/components/admin/social/socialView';
import { SHAPES } from '@/components/admin/speaking-events/ApplyCalendar';
import { CLOSE_TONES, Overlap } from '@/components/admin/speaking-events/ApplyRowParts';
import { EDITING_ROW } from '@/components/admin/speaking-events/EventTables';
import { EDGE_TYPES, NODE_TYPES } from '@/pages/admin/brain/graphModel';
import { organisationColour } from '@/lib/organisationLogos';

const STATUS_CLASS = /(?:text|bg|border|ring)-(?:ok|warn|bad)(?![\w])/;

/** A class that fades what it is on: `opacity-80`, or a text colour cut down (`text-bad/70`). */
const FADING = /(?<![\w:-])opacity-\d|text-[a-z-]+\/\d/;

/** `element` and everything inside it that carries a fading class. */
const faded = (element) =>
  [element, ...element.querySelectorAll('*')].filter((node) =>
    FADING.test(node.getAttribute('class') ?? '')
  );

/** A class that names a Tailwind palette colour, such as `bg-blue-100` or `dark:text-rose-300`. */
const PALETTE =
  /-(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d{2,3}\b/;

/** A colour written as a value: a hex code or a colour function given numbers. */
const VALUE = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(\s*[\d.]/;

const NOW = Date.parse('2026-11-30T12:00:00.000Z');
const cert = (over) => ({
  _docId: 'cert-example',
  name: 'Example Certification',
  issuer: 'Example Issuer',
  display: true,
  featured: false,
  ...over,
});
const actions = { onEdit() {}, onDelete() {}, onToggleFeatured() {}, onToggleDisplay() {} };

describe('Certifications: a count of a kind is plain; a state is coloured above zero', () => {
  const figure = (label) => screen.getByText(label).parentElement.querySelector('p:last-child');

  it('shows Showing and Featured in plain ink, whatever their size', () => {
    render(
      <StatsStrip
        nowMs={NOW}
        items={[cert({ featured: true }), cert({ _docId: 'b', featured: true })]}
      />
    );
    for (const label of ['Total', 'Showing', 'Featured']) {
      expect(figure(label).textContent, label).toBe('2');
      expect(figure(label).className, label).not.toMatch(STATUS_CLASS);
    }
  });

  it('colours Expiring only when a certification is expiring', () => {
    const { unmount } = render(<StatsStrip nowMs={NOW} items={[cert()]} />);
    expect(figure('Expiring 90d').textContent).toBe('0');
    expect(figure('Expiring 90d').className).not.toMatch(STATUS_CLASS);
    unmount();

    render(<StatsStrip nowMs={NOW} items={[cert({ expDate: '2026-12-20' })]} />);
    expect(figure('Expiring 90d').textContent).toBe('1');
    expect(figure('Expiring 90d')).toHaveClass(toneClasses('warn').text);
  });
});

describe('Certifications: a card says its state in a word, and is never faded', () => {
  const card = (over) => {
    render(
      <MemoryRouter>
        <CertCard cert={cert(over)} nowMs={NOW} actions={actions} />
      </MemoryRouter>
    );
    return screen.getByTestId('cert-card');
  };

  it('marks Expiring as a warning and Expired as bad, each with its word', () => {
    const expiring = card({ expDate: '2026-12-20' });
    expect(within(expiring).getByText('Expiring')).toHaveClass(
      ...toneClasses('warn').box.split(' ')
    );
    expect(within(expiring).queryByText('Expired')).toBeNull();
  });

  it('marks an expired certification with the bad badge', () => {
    const expired = card({ expDate: '2026-10-01' });
    expect(within(expired).getByText('Expired').className).toMatch(/bg-destructive/);
    expect(within(expired).queryByText('Expiring')).toBeNull();
  });

  it('shows Featured in grey, with a star and the word: it is a kind, not a state', () => {
    const featured = card({ featured: true });
    expect(featured.className).toMatch(/ring-muted-foreground/);
    const badge = within(featured).getByText('Featured');
    expect(badge.className).not.toMatch(STATUS_CLASS);
    expect(badge.querySelector('svg')).toBeInTheDocument();
  });

  it('shows a hidden certification with a dashed edge and the word, not at part strength', () => {
    // Fading the card would also fade an Expired or Expiring badge on it.
    const hidden = card({ display: false, expDate: '2026-10-01' });
    expect(hidden).toHaveClass('border-dashed');
    expect(within(hidden).getByText('Hidden')).toBeInTheDocument();
    expect(faded(hidden)).toEqual([]);
  });

  it('draws every issuer as one chip: its words in the page ink, never a palette or a status colour', () => {
    // An issuer the logo table has gets its logo and its own colour on the
    // chip's edge (`org-chip`, through a CSS variable); one it does not have
    // is the same chip in grey. Neither takes a palette or a status class.
    expect(organisationColour('Example Issuer')).toBeNull();
    expect(getIssuerOptions().some((issuer) => organisationColour(issuer))).toBe(true);
    for (const issuer of [...getIssuerOptions(), 'Example Issuer']) {
      const { unmount } = render(
        <MemoryRouter>
          <CertCard cert={cert({ issuer })} nowMs={NOW} actions={actions} />
        </MemoryRouter>
      );
      const chip = within(screen.getByTestId('cert-card')).getByText(issuer);
      expect(chip, issuer).toHaveClass('text-foreground');
      expect(chip.className, issuer).not.toMatch(PALETTE);
      expect(chip.className, issuer).not.toMatch(STATUS_CLASS);
      expect(chip.classList.contains('org-chip'), issuer).toBe(Boolean(organisationColour(issuer)));
      unmount();
    }
  });
});

describe('Speaking: a kind of day is a shape; a clash and a closing date are states', () => {
  it('draws each calendar mark as its own shape, with no status colour', () => {
    expect(Object.keys(SHAPES)).toEqual(['event', 'unmarked', 'talk', 'deadline']);
    for (const [kind, classes] of Object.entries(SHAPES)) {
      expect(classes, kind).not.toMatch(STATUS_CLASS);
      expect(classes, kind).not.toMatch(FADING);
    }
    // Four different shapes: a square, a smaller dot, a diamond and a ring.
    expect(SHAPES.event).toContain('rounded-sm');
    expect(SHAPES.unmarked).toContain('h-1 w-1');
    expect(SHAPES.talk).toContain('rotate-45');
    expect(SHAPES.deadline).toMatch(/rounded-full border /);
    expect(new Set(Object.values(SHAPES)).size).toBe(4);
  });

  it('shows a clash as a warning, with its word and a warning sign', () => {
    render(
      <Overlap
        overlap={{
          clashes: [{ kind: 'event', name: 'Example Conference', detail: '1 to 2 December' }],
          wouldMeet: [],
          speakingHere: null,
        }}
      />
    );
    const clash = screen.getByTestId('clash');
    expect(clash).toHaveClass(...toneClasses('warn').box.split(' '));
    expect(clash).toHaveTextContent('Clash:');
    expect(clash.querySelector('svg')).toBeInTheDocument();
  });

  it('reads a closing date as a tone: closed is bad, close is a warning, far off is grey', () => {
    expect(CLOSE_TONES).toEqual({
      bad: toneClasses('bad').text,
      warn: toneClasses('warn').text,
      muted: 'text-muted-foreground',
    });
  });

  it('marks the row being edited with an edge on its cells, not a tint alone', () => {
    // admin-tones-slice3-review.test.jsx draws the table and looks at the row.
    expect(EDITING_ROW).toContain('[&>td]:border-muted-foreground');
    expect(EDITING_ROW).toContain('bg-muted');
    expect(EDITING_ROW).not.toMatch(STATUS_CLASS);
  });
});

describe('Social Hub: a network keeps its colour on its mark and nowhere else', () => {
  it('holds one colour per network, for the mark, and no tint for a card', () => {
    for (const [id, meta] of Object.entries(PLATFORM_META)) {
      expect(Object.keys(meta).sort(), id).toEqual(['Icon', 'color', 'label']);
      expect(meta.color, id).toMatch(/^text-/);
    }
  });

  it('draws a network badge in grey, with the colour on the icon only', () => {
    render(<PlatformBadge provider="linkedin" />);
    const badge = screen.getByText('LinkedIn');
    expect(badge.className).not.toMatch(VALUE);
    expect(badge.querySelector('svg').getAttribute('class')).toContain(
      PLATFORM_META.linkedin.color
    );
  });

  it('shows a chosen account by an edge and a tick, and an unchosen one without', () => {
    const account = { id: 'a1', provider: 'linkedin', name: 'Example account' };
    const { rerender } = render(
      <AccountToggle account={account} selected={['a1']} onToggle={() => {}} />
    );
    const on = screen.getByRole('button', { name: /Example account/ });
    expect(on).toHaveClass(...ACCOUNT_ON.split(' '));
    expect(ACCOUNT_ON).toContain('border-muted-foreground');
    expect(on.className).not.toMatch(VALUE);
    // The network's mark and the tick.
    expect(on.querySelectorAll('svg')).toHaveLength(2);

    rerender(<AccountToggle account={account} selected={[]} onToggle={() => {}} />);
    const off = screen.getByRole('button', { name: /Example account/ });
    expect(off).toHaveClass('border-border');
    expect(off).not.toHaveClass('border-muted-foreground');
    expect(off.querySelectorAll('svg')).toHaveLength(1);
  });
});

describe('Search Insights: a chart tells its series apart without colour', () => {
  it('draws clicks as a solid line and impressions as a dashed one, and says so', () => {
    expect(LINE_LOOKS.clicks.strokeDasharray).toBeUndefined();
    expect(LINE_LOOKS.impressions.strokeDasharray).toBe('5 4');
    expect(LINE_LOOKS.clicks.name).toMatch(/solid/);
    expect(LINE_LOOKS.impressions.name).toMatch(/dashed/);
    // The legend draws each line the way the chart does, dashes included.
    expect(LINE_LOOKS.clicks.legendType).toBe('plainline');
    expect(LINE_LOOKS.impressions.legendType).toBe('plainline');
  });

  it('draws "indexed" solid and "not indexed" as an outline, and says so', () => {
    expect(BAR_LOOKS.indexed.stroke).toBeUndefined();
    expect(BAR_LOOKS.notIndexed.stroke).toMatch(/^hsl\(var\(--/);
    expect(BAR_LOOKS.indexed.name).toMatch(/solid/);
    expect(BAR_LOOKS.notIndexed.name).toMatch(/outline/);
    expect(BAR_LOOKS.indexed.fill).not.toBe(BAR_LOOKS.notIndexed.fill);
    // An outline has no fill: a pale fill with an edge is still a filled bar.
    expect(BAR_LOOKS.notIndexed.fill).toBe('transparent');
  });

  it('writes both names of the bar chart’s key in ink, each beside a sample of its bar', () => {
    // Left to the chart library, a name is written in its bar's fill: "Not
    // indexed" came out pale grey on a white card, about 1.1 to 1.
    render(<BarKey />);
    const key = screen.getByRole('list');
    expect(key).toHaveClass('text-foreground');
    const rows = within(key).getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      BAR_LOOKS.indexed.name,
      BAR_LOOKS.notIndexed.name,
    ]);
    for (const row of [key, ...key.querySelectorAll('*')]) {
      expect(row.getAttribute('style'), 'no colour set by hand').toBeNull();
      expect(row.className).not.toMatch(FADING);
    }
    const [solid, outline] = rows.map((row) => row.querySelector('span').className);
    expect(solid).toMatch(/bg-foreground/);
    expect(outline).toMatch(/border border-muted-foreground/);
    expect(outline).toMatch(/bg-transparent/);
    expect(outline).not.toMatch(/bg-muted(?!-)/);
  });

  it('takes every chart colour from a theme token', () => {
    const colours = [
      LINE_LOOKS.clicks.stroke,
      LINE_LOOKS.impressions.stroke,
      BAR_LOOKS.indexed.fill,
      // "Not indexed" has no fill to take from a token: it is an outline
      // (held above). Its edge is the colour that counts.
      BAR_LOOKS.notIndexed.stroke,
    ];
    for (const colour of colours) {
      expect(colour).toMatch(/^hsl\(var\(--[a-z-]+\)\)$/);
      expect(colour).not.toMatch(/--status-/);
    }
  });

  it('reads a figure’s tone from the three status colours', () => {
    expect(TONE_TEXT).toEqual({
      ok: toneClasses('ok').text,
      warn: toneClasses('warn').text,
      bad: toneClasses('bad').text,
      muted: 'text-muted-foreground',
    });
  });
});

describe('Forge Studio: a failed queue entry is drawn as failed', () => {
  // The table named Failed's tone "error", a name the badge does not know, so
  // a failed entry was drawn as the grey chip a queued one gets.
  const badge = (status) => {
    const { container, unmount } = render(<StatusBadge status={QUEUE_STATUS[status]} />);
    const drawn = {
      tone: container.firstChild.getAttribute('data-tone'),
      icon: container.querySelector('svg').getAttribute('class'),
    };
    unmount();
    return drawn;
  };

  it('gives each stage of the queue a tone the badge can draw', () => {
    expect(badge('queued').tone).toBe('neutral');
    expect(badge('forging').tone).toBe('warn');
    expect(badge('forged').tone).toBe('ok');
    expect(badge('failed').tone).toBe('bad');
  });

  it('never draws Failed the way it draws Queued', () => {
    expect(badge('failed').icon).not.toBe(badge('queued').icon);
  });
});

describe('Networking: each answer has an icon of its own', () => {
  it('uses three different icons for yes, refused and unknown', () => {
    expect(Object.keys(FAMILY_ICONS)).toEqual(['yes', 'refused', 'unknown']);
    const types = Object.values(FAMILY_ICONS).map((icon) => icon.type);
    expect(new Set(types).size).toBe(3);
    expect(FAMILY_ICONS.yes.props.className).toContain(toneClasses('ok').text);
    expect(FAMILY_ICONS.refused.props.className).toContain(toneClasses('bad').text);
    expect(FAMILY_ICONS.unknown.props.className).toContain(toneClasses('warn').text);
  });
});

describe('Images: an archived set is marked, not faded', () => {
  const promptSet = (over) => ({
    id: 'set-example',
    name: 'Example set',
    version: 2,
    archivedAt: null,
    images: [],
    tags: [],
    prompts: [],
    pages: [],
    ...over,
  });

  it('gives an archived set a dashed edge and the word, at full strength', () => {
    const set = promptSet({ archivedAt: '2026-11-01T00:00:00Z' });
    render(<PromptSetCard set={set} selected={false} onOpen={() => {}} />);
    const card = screen.getByRole('button', { name: /Example set/ });
    expect(card).toHaveClass('border-dashed');
    expect(within(card).getByText('Archived')).toBeInTheDocument();
    expect(faded(card)).toEqual([]);
  });

  it('draws a set in use on the card surface, with a solid edge', () => {
    const set = promptSet();
    render(<PromptSetCard set={set} selected={false} onOpen={() => {}} />);
    const card = screen.getByRole('button', { name: /Example set/ });
    expect(card).toHaveClass('bg-card');
    expect(card).not.toHaveClass('border-dashed');
  });
});

describe('Second Brain: the kinds carry words; the map’s colours are the owner’s setting', () => {
  it('writes no colour beside a kind of note or a kind of link', () => {
    for (const info of [...Object.values(NODE_TYPES), ...Object.values(EDGE_TYPES)]) {
      expect(Object.keys(info)).toEqual(['label']);
      expect(info.label).toMatch(/\S/);
    }
  });
});
