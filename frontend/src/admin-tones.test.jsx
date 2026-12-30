/**
 * The second colour pass (#1951): what a colour means on the pages used
 * every day. Each test here holds one decision from that pass, so a later
 * change that brings back "colour for its own sake" fails with the reason.
 *
 * The palette itself is held by admin-colour.test.js; this file is about
 * which state gets which tone, and what stands beside the colour.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { budgetTone } from '@/lib/cost';
import { lookOf } from '@/lib/calendarLook';
import { toneClasses } from '@/lib/status';
import CalendarItemChip, { FAILED_CHIP } from '@/components/admin/calendar/CalendarItemChip';
import CalendarToolbar, {
  KIND_CHOSEN,
  KIND_OFF,
  KIND_PLAIN,
  kindFilterLook,
} from '@/components/admin/calendar/CalendarToolbar';
import { ItemLine, MonthGrid, WeekView } from '@/components/admin/calendar/CalendarViews';
import { KINDS, dayKeyOf, kindMeta } from '@/components/admin/calendar/calendarModel';
import { SEVERITY_LOOK } from '@/components/admin/cost/AlertsTab';
import { BAR_CLASS, TEXT_CLASS } from '@/components/admin/cost/costShared';
import { STATE_PRESENTATION, StateDot } from '@/components/admin/integrations/StateDot';
import { STAGE_TONE, StageBadge } from '@/pages/admin/drafts/DraftList';
import { TYPE_BADGE } from '@/pages/admin/editor-list/editorItems';
import { GRADE_TONE, LEVEL_TONE } from '@/pages/admin/health/CodeQualityTab';
import { PublishingOpsCard } from '@/pages/admin/health/signals';
import { getDecayBadge } from '@/pages/admin/queue/itemHelpers';

vi.mock('@/components/admin/shared/useTaxonomy', () => ({
  useTaxonomy: () => ({ taxonomy: { kinds: [], ideaOrigins: [] } }),
}));

const STATUS_CLASS = /(?:text|bg|border|ring)-(?:ok|warn|bad)(?![\w])/;

/** A class that fades what it is on: `opacity-80`, or a text colour cut down (`text-bad/70`). */
const FADING = /(?<![\w:-])opacity-\d|text-[a-z-]+\/\d/;

/** `element` and everything inside it that carries a fading class. */
const faded = (element) =>
  [element, ...element.querySelectorAll('*')].filter((node) =>
    FADING.test(node.getAttribute('class') ?? '')
  );

const item = (over) => ({
  id: 'item-1',
  kind: 'content',
  title: 'Example piece',
  status: 'scheduled',
  start: '2026-12-01T15:00:00.000Z',
  allDay: false,
  ...over,
});

/*
 * The one place in the portal where a kind has a colour (the owner's calendar
 * design, approved 2026-12-28): on a month of many things the colour says
 * what sort each is and the shape whether it takes the owner's time. It is
 * never the only sign: the word is in every item's name.
 */
describe('the calendar: a colour for the sort of thing, a shape for your time', () => {
  it('names every kind by its own word, and gives each a look from the calendar’s own set', () => {
    expect(new Set(KINDS.map((kind) => kindMeta(kind).Icon)).size).toBe(KINDS.length);
    expect(new Set(KINDS.map((kind) => kindMeta(kind).label)).size).toBe(KINDS.length);
    for (const kind of KINDS) {
      const { unmount } = render(<CalendarItemChip item={item({ kind })} />);
      const chip = screen.getByRole('button');
      expect(chip, kind).toHaveAccessibleName(
        new RegExp(`^${kindMeta(kind).label}: Example piece`)
      );
      expect(chip.className, kind).toMatch(/cal-k-(talk|meet|exam|out|trip|note|site) cal-s-\w+/);
      expect(chip.className, kind).not.toMatch(STATUS_CLASS);
      unmount();
    }
  });

  it.each([
    ['speaking', 'approved', 'cal-k-talk cal-s-busy'],
    ['speaking', 'pending', 'cal-k-talk cal-s-hold'],
    ['speaking', 'declined', 'cal-k-site cal-s-quiet'],
    ['opportunity', 'pending', 'cal-k-talk cal-s-hold'],
    ['booking', 'booked', 'cal-k-meet cal-s-busy'],
    ['exam', 'booked', 'cal-k-exam cal-s-busy'],
    ['voucher', 'deadline', 'cal-k-out cal-s-flag'],
    ['certification', 'deadline', 'cal-k-out cal-s-flag'],
    ['attend', 'interested', 'cal-k-trip cal-s-hold'],
    ['attend', 'attending', 'cal-k-trip cal-s-busy'],
    ['alert', 'open', 'cal-k-note cal-s-flag'],
    ['content', 'scheduled', 'cal-k-site cal-s-quiet'],
    ['a kind added later', 'scheduled', 'cal-k-site cal-s-quiet'],
  ])('draws %s, %s as %s', (kind, status, look) => {
    expect(lookOf({ kind, status })).toBe(look);
  });

  it('prints the kind’s word on a line of the list', () => {
    render(<ItemLine item={item({ kind: 'newsletter' })} />);
    expect(screen.getByText('Newsletter')).toBeInTheDocument();
  });
});

describe('the calendar: a failed item and a clash each have a mark of their own', () => {
  it('draws a failed item in the bad tone, with a dashed edge in the text’s own colour', () => {
    render(<CalendarItemChip item={item({ status: 'failed' })} />);
    const chip = screen.getByRole('button', { name: /, failed/ });
    expect(chip).toHaveClass(...FAILED_CHIP.split(' '));
    expect(chip).toHaveClass('border-dashed', 'border-bad', 'bg-bad-soft', 'text-bad');
    // The paler border colour is too close to the chip to be seen as an edge.
    expect(chip).not.toHaveClass('border-bad-border');
  });

  it('gives failed a crossed circle and a clash a triangle, never the same mark', () => {
    const { rerender } = render(<CalendarItemChip item={item({ status: 'failed' })} />);
    const failedMark = screen.getByRole('button').querySelector('[data-mark="failed"]');
    expect(failedMark).toHaveClass(toneClasses('bad').text);
    expect(screen.getByRole('button').querySelector('[data-mark="clash"]')).toBeNull();
    const failedShape = failedMark.innerHTML;

    rerender(<CalendarItemChip item={item()} conflict />);
    const chip = screen.getByRole('button', { name: /at the same time as another item/ });
    const clashMark = chip.querySelector('[data-mark="clash"]');
    expect(clashMark).toHaveClass(toneClasses('warn').text);
    expect(chip.querySelector('[data-mark="failed"]')).toBeNull();
    // A clash leaves the item's own look as it was.
    expect(chip).toHaveClass('cal-k-site', 'cal-s-quiet');
    // Two different shapes, not one shape in two colours.
    expect(clashMark.innerHTML).not.toBe(failedShape);
  });

  it('shows both marks on a failed item that also shares its slot', () => {
    render(<CalendarItemChip item={item({ status: 'failed' })} conflict />);
    const chip = screen.getByRole('button');
    expect(chip.querySelector('[data-mark="failed"]')).toBeInTheDocument();
    expect(chip.querySelector('[data-mark="clash"]')).toBeInTheDocument();
  });
});

describe('the calendar: nothing with a status colour is faded', () => {
  // Fading a chip, or the cell it sits in, lowers the contrast of its text.
  // A failed item's text went from 5.8 to 1 down to 3.6 to 1 that way.
  it('fades no part of a chip, whatever its state', () => {
    const states = ['scheduled', 'failed', 'published', 'sent', 'done'];
    const ways = [{}, { conflict: true }, { selected: true }, { named: false }];
    for (const status of states) {
      for (const props of ways) {
        const { unmount } = render(<CalendarItemChip item={item({ status })} {...props} />);
        const chip = screen.getByRole('button');
        expect(faded(chip), `${status} ${JSON.stringify(props)}`).toEqual([]);
        unmount();
      }
    }
  });

  it('leaves the time on a failed chip in the chip’s own colour', () => {
    render(<CalendarItemChip item={item({ status: 'failed' })} />);
    const time = screen.getByRole('button').querySelector('.cal-item-time');
    expect(time.className).not.toMatch(/text-muted-foreground|opacity/);
  });

  it('does not fade a day outside the month, or the failed item on it', () => {
    const cursor = new Date(2026, 10, 15); // November 2026
    const outside = new Date(2026, 11, 2, 9); // 2 December, drawn in November's grid
    const late = item({ id: 'late', status: 'failed', start: outside.toISOString() });
    const days = new Map([[dayKeyOf(outside), [late]]]);
    const { container } = render(
      <MonthGrid cursor={cursor} days={days} conflicts={new Set()} today={cursor} />
    );
    const cells = [...container.querySelectorAll('[data-outside-month]')];
    expect(cells.length).toBeGreaterThan(0);
    const cell = cells.find((one) => within(one).queryByRole('button', { name: /, failed/ }));
    expect(cell, 'the failed item is on a day outside the month').toBeTruthy();
    expect(faded(cell)).toEqual([]);
    // The day is still told apart: styles/calendar.css gives such a cell the quiet
    // background and its number the grey ink. A day inside the month has neither.
    expect(within(cell).getByText('2')).toHaveClass('cal-number');
    const inside = [...container.querySelectorAll('[role="cell"]')].find(
      (one) => !one.hasAttribute('data-outside-month')
    );
    expect(inside).not.toHaveAttribute('data-outside-month');
  });

  it('does not fade a failed item in the week view either', () => {
    const cursor = new Date(2026, 10, 30, 9);
    const failed = item({ id: 'week', status: 'failed', start: cursor.toISOString() });
    const days = new Map([[dayKeyOf(cursor), [failed]]]);
    const { container } = render(
      <WeekView cursor={cursor} days={days} conflicts={new Set(['week'])} today={cursor} />
    );
    const chip = within(container).getByRole('button', { name: /, failed/ });
    expect(faded(chip.closest('[role="cell"]'))).toEqual([]);
  });
});

describe('the calendar: the kind filter shows on and off by more than a shade', () => {
  it('gives a chosen kind a solid dark edge and a hidden kind a dashed pale one', () => {
    expect(kindFilterLook('social', ['social'])).toBe(KIND_CHOSEN);
    expect(kindFilterLook('audio', ['social'])).toBe(KIND_OFF);
    // With nothing chosen every kind is showing, in the plain chip.
    expect(kindFilterLook('audio', [])).toBe(KIND_PLAIN);

    const borderOf = (look) => look.split(' ').filter((name) => name.startsWith('border-'));
    expect(borderOf(KIND_CHOSEN)).toEqual(['border-muted-foreground']);
    expect(borderOf(KIND_OFF)).toEqual(['border-dashed', 'border-border']);
    // Not the same edge in two shades: one is solid and dark, one dashed.
    expect(borderOf(KIND_CHOSEN)).not.toEqual(borderOf(KIND_OFF));
    expect(`${KIND_CHOSEN} ${KIND_OFF}`).not.toMatch(/opacity-/);
  });

  it('puts a tick on a chosen kind, and none on a hidden one', () => {
    const nothing = () => {};
    render(
      <CalendarToolbar
        view="month"
        cursor={new Date(2026, 10, 15)}
        filters={{ kinds: ['social', 'audio'], status: '', channel: '' }}
        channels={[]}
        pending={false}
        onView={nothing}
        onStep={nothing}
        onToday={nothing}
        onFilters={nothing}
        onRefresh={nothing}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'More filters, 1 in use' }));
    const group = screen.getByRole('group', { name: 'Kinds' });
    const chip = (name) => within(group).getByRole('button', { name });
    for (const name of ['Social', 'Audio']) {
      expect(chip(name), name).toHaveAttribute('aria-pressed', 'true');
      expect(chip(name), name).toHaveClass(...KIND_CHOSEN.split(' '));
      expect(chip(name).querySelector('[data-mark="chosen"]'), name).toBeInTheDocument();
    }
    for (const name of ['Content', 'Newsletter', 'Renewal']) {
      expect(chip(name), name).toHaveAttribute('aria-pressed', 'false');
      expect(chip(name), name).toHaveClass(...KIND_OFF.split(' '));
      expect(chip(name).querySelector('[data-mark="chosen"]'), name).toBeNull();
    }
  });
});

describe('Drafts: a stage takes its tone from what it is waiting for', () => {
  it('reads In review as waiting, Live as done, and the rest as grey', () => {
    expect(STAGE_TONE).toEqual({
      draft: 'neutral',
      new: 'neutral',
      in_review: 'warn',
      live: 'ok',
      past_review: 'neutral',
    });
  });

  it('draws the tone on the chip, beside the stage’s word', () => {
    const cases = [
      ['in_review', 'warn'],
      ['live', 'ok'],
      ['past_review', 'neutral'],
      ['something-new', 'neutral'],
    ];
    for (const [stage, tone] of cases) {
      const { container, unmount } = render(<StageBadge stage={stage} />);
      const chip = container.firstChild;
      expect(chip, stage).toHaveAttribute('data-tone', tone);
      expect(chip.textContent, stage).not.toBe('');
      if (tone === 'neutral') expect(chip.className, stage).not.toMatch(STATUS_CLASS);
      else expect(chip, stage).toHaveClass(...toneClasses(tone).box.split(' '));
      unmount();
    }
  });
});

describe('the editor list: a content type is a label', () => {
  it('draws every type’s chip in the same grey', () => {
    expect(new Set(Object.values(TYPE_BADGE)).size).toBe(1);
    expect(Object.values(TYPE_BADGE)[0]).not.toMatch(STATUS_CLASS);
  });
});

describe('Health: a count is coloured only when it is above zero', () => {
  const figure = (label) => screen.getByText(label).parentElement.querySelector('p.text-xl');

  it('leaves a zero in plain ink', () => {
    render(
      <MemoryRouter>
        <PublishingOpsCard
          judge={() => null}
          publishingOps={{ due: 0, published: 0, skipped: 0, failed: 0 }}
        />
      </MemoryRouter>
    );
    for (const label of ['Published', 'Skipped', 'Failed']) {
      expect(figure(label).textContent, label).toBe('0');
      expect(figure(label).className, label).not.toMatch(STATUS_CLASS);
    }
  });

  it('gives a real count its tone: published is good, skipped needs a look, failed is bad', () => {
    render(
      <MemoryRouter>
        <PublishingOpsCard
          judge={() => null}
          publishingOps={{ due: 6, published: 3, skipped: 2, failed: 1 }}
        />
      </MemoryRouter>
    );
    expect(figure('Published')).toHaveClass(toneClasses('ok').text);
    expect(figure('Skipped')).toHaveClass(toneClasses('warn').text);
    expect(figure('Failed')).toHaveClass(toneClasses('bad').text);
    // "Due" is a plain figure whatever its size.
    expect(figure('Due').className).not.toMatch(STATUS_CLASS);
  });
});

describe('Health: a code finding’s level and a grade each read as a tone', () => {
  const border = (tone) => toneClasses(tone).border;
  const text = (tone) => toneClasses(tone).text;

  it('reads high as bad and medium as a warning; low, note and fmt are grey', () => {
    expect(LEVEL_TONE).toEqual({
      high: `${border('bad')} ${text('bad')}`,
      medium: `${border('warn')} ${text('warn')}`,
      low: 'border-border text-muted-foreground',
      note: 'border-border text-muted-foreground',
      fmt: 'border-border text-muted-foreground',
    });
  });

  it('reads A and B as good, C as a warning, D and F as bad', () => {
    expect(GRADE_TONE).toEqual({
      A: text('ok'),
      B: text('ok'),
      C: text('warn'),
      D: text('bad'),
      F: text('bad'),
    });
  });
});

describe('the Review queue: a countdown is a warning, with a clock and words', () => {
  it('marks an item waiting to be removed', () => {
    const { container } = render(
      getDecayBadge({ softDeletedAt: new Date().toISOString(), contentStatus: 'rejected' })
    );
    const chip = container.firstChild;
    expect(chip).toHaveAttribute('data-tone', 'warn');
    expect(chip).toHaveClass(toneClasses('warn').text, toneClasses('warn').border);
    expect(chip.textContent).toMatch(/^purges in /);
    expect(chip.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('marks a rejected item waiting to be set aside', () => {
    const { container } = render(
      getDecayBadge({ contentStatus: 'rejected', rejectedAt: new Date().toISOString() })
    );
    const chip = container.firstChild;
    expect(chip).toHaveAttribute('data-tone', 'warn');
    expect(chip.textContent).toMatch(/^moves to the bin in /);
    expect(chip.querySelector('svg')).toBeInTheDocument();
  });
});

describe('Integrations: each light names its state and says it in words', () => {
  it('gives the four states a tone and a label', () => {
    expect(
      Object.fromEntries(
        Object.entries(STATE_PRESENTATION).map(([state, look]) => [state, look.tone])
      )
    ).toEqual({ live: 'ok', pending: 'warn', failing: 'bad', never: 'neutral' });
    for (const look of Object.values(STATE_PRESENTATION)) expect(look.label).toMatch(/\S/);
  });

  it('draws the dot in its tone, named for a screen reader', () => {
    for (const [state, look] of Object.entries(STATE_PRESENTATION)) {
      const { unmount } = render(<StateDot state={state} />);
      const dot = screen.getByRole('img', { name: look.label });
      expect(dot, state).toHaveAttribute('data-tone', look.tone);
      expect(dot, state).toHaveClass(toneClasses(look.tone).dot);
      unmount();
    }
  });

  it('draws a state it does not know as "Disabled (not set)", in grey', () => {
    render(<StateDot state="something-else" />);
    expect(within(document.body).getByRole('img', { name: 'Disabled (not set)' })).toHaveAttribute(
      'data-tone',
      'neutral'
    );
  });
});

describe('Cost: a budget is good until three quarters is spent', () => {
  it('reads under 75% as good, 75 to 90% as a warning, and above as bad', () => {
    const bands = [
      [0, 'ok'],
      [49.9, 'ok'],
      [50, 'ok'],
      [74.9, 'ok'],
      [75, 'warn'],
      [89.9, 'warn'],
      [90, 'bad'],
      [140, 'bad'],
    ];
    for (const [percent, tone] of bands) expect(budgetTone(percent), `${percent}%`).toBe(tone);
  });

  it('keeps grey for one thing only: no budget to measure against', () => {
    for (const nothing of [null, undefined, Number.NaN]) {
      expect(budgetTone(nothing), String(nothing)).toBe('muted');
    }
    expect(BAR_CLASS.muted).toBe(toneClasses('neutral').dot);
    expect(TEXT_CLASS.muted).toBe(toneClasses('neutral').text);
    // No band between good and a warning that is drawn in grey.
    expect(Object.keys(BAR_CLASS)).toEqual(['ok', 'warn', 'bad', 'muted']);
    expect(Object.keys(TEXT_CLASS)).toEqual(['ok', 'warn', 'bad', 'muted']);
  });

  it('draws the three states in their tones, on the bar and on the figure beside it', () => {
    for (const tone of ['ok', 'warn', 'bad']) {
      expect(BAR_CLASS[tone], tone).toBe(toneClasses(tone).dot);
      expect(TEXT_CLASS[tone], tone).toBe(toneClasses(tone).text);
    }
  });
});

describe('Cost: an information alert is grey, with its title in ink', () => {
  it('gives critical and warning their tones, and information none', () => {
    expect(SEVERITY_LOOK.critical.tone).toBe('bad');
    expect(SEVERITY_LOOK.critical.className).toBe(toneClasses('bad').box);
    expect(SEVERITY_LOOK.warning.tone).toBe('warn');
    expect(SEVERITY_LOOK.warning.className).toBe(toneClasses('warn').box);
    expect(SEVERITY_LOOK.info.tone).toBe('neutral');
    expect(SEVERITY_LOOK.info.className).not.toMatch(STATUS_CLASS);
  });

  it('keeps the information alert’s text in ink on the grey fill, not the secondary grey', () => {
    const classes = SEVERITY_LOOK.info.className.split(' ');
    expect(classes).toContain('text-foreground');
    expect(classes).toContain(toneClasses('neutral').bg);
    expect(classes).not.toContain('text-muted-foreground');
    // Each severity has its own icon, so the three are told apart without colour.
    const icons = Object.values(SEVERITY_LOOK).map((look) => look.Icon);
    expect(new Set(icons).size).toBe(icons.length);
  });
});

describe('cost alerts: the words in a warning or critical box are not faded', () => {
  // The box takes its tone's text colour, so anything faded inside it is
  // faded status text. The detail line was at 90% strength until the review
  // of #1982. Read from the file, because the fade was on a child of the
  // toned box, where a test of the box's own classes would not see it.
  it('has no fade class in the alerts tab, apart from a disabled control', () => {
    const file = path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      'components',
      'admin',
      'cost',
      'AlertsTab.jsx'
    );
    const fades = fs.readFileSync(file, 'utf8').match(/(?<![\w:-])opacity-\d+/g) ?? [];
    expect(fades).toEqual([]);
  });
});
