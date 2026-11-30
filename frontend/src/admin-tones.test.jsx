/**
 * The second colour pass (#1951): what a colour means on the pages used
 * every day. Each test here holds one decision from that pass, so a later
 * change that brings back "colour for its own sake" fails with the reason.
 *
 * The palette itself is held by admin-colour.test.js; this file is about
 * which state gets which tone, and what stands beside the colour.
 */
import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { toneClasses } from '@/lib/status';
import CalendarItemChip from '@/components/admin/calendar/CalendarItemChip';
import { KINDS, KIND_CHIP, KIND_META, kindMeta } from '@/components/admin/calendar/calendarModel';
import { BAR_CLASS, TEXT_CLASS } from '@/components/admin/cost/costShared';
import { STATE_PRESENTATION, StateDot } from '@/components/admin/integrations/StateDot';
import { STAGE_TONE, StageBadge } from '@/pages/admin/drafts/DraftList';
import { TYPE_BADGE } from '@/pages/admin/editor-list/editorItems';
import { PublishingOpsCard } from '@/pages/admin/health/signals';
import { getDecayBadge } from '@/pages/admin/queue/itemHelpers';

vi.mock('@/components/admin/shared/useTaxonomy', () => ({
  useTaxonomy: () => ({ taxonomy: { kinds: [], ideaOrigins: [] } }),
}));

const STATUS_CLASS = /(?:text|bg|border|ring)-(?:ok|warn|bad)(?![\w])/;

describe('the calendar: a kind is a label, not a colour', () => {
  const item = (over) => ({
    id: 'item-1',
    kind: 'content',
    title: 'Example piece',
    status: 'scheduled',
    start: '2026-12-01T15:00:00.000Z',
    allDay: false,
    ...over,
  });

  it('draws every kind in the same grey, each with its own icon and word', () => {
    expect(KINDS.length).toBeGreaterThanOrEqual(9);
    for (const kind of KINDS) {
      expect(KIND_META[kind], kind).not.toHaveProperty('chip');
      expect(KIND_META[kind], kind).not.toHaveProperty('dot');
    }
    // No two kinds share an icon or a word: those are what tell them apart.
    expect(new Set(KINDS.map((kind) => kindMeta(kind).Icon)).size).toBe(KINDS.length);
    expect(new Set(KINDS.map((kind) => kindMeta(kind).label)).size).toBe(KINDS.length);
    expect(KIND_CHIP).not.toMatch(STATUS_CLASS);

    const looks = new Set();
    for (const kind of KINDS) {
      const { unmount } = render(<CalendarItemChip item={item({ kind })} />);
      const chip = screen.getByRole('button');
      expect(chip, kind).toHaveAccessibleName(
        new RegExp(`^${kindMeta(kind).label}: Example piece`)
      );
      expect(chip.querySelector('svg'), kind).toBeInTheDocument();
      // Content that can be moved also has a grab cursor; that is not a look.
      looks.add(chip.className.replace('cursor-grab', '').trim());
      unmount();
    }
    expect(looks.size).toBe(1);
  });

  it('colours only a failed item, with a dashed edge, a mark and the word in its name', () => {
    render(<CalendarItemChip item={item({ status: 'failed' })} />);
    const chip = screen.getByRole('button', { name: /, failed/ });
    expect(chip).toHaveClass('border-dashed', ...toneClasses('bad').box.split(' '));
    // The kind's icon and the warning mark.
    expect(chip.querySelectorAll('svg')).toHaveLength(2);
  });

  it('marks two items in one slot with a warning mark, and leaves the chip grey', () => {
    render(<CalendarItemChip item={item()} conflict />);
    const chip = screen.getByRole('button', { name: /shares a slot with another item/ });
    expect(chip).toHaveClass(...KIND_CHIP.split(' '));
    expect(chip.querySelectorAll('svg')[1]).toHaveClass(toneClasses('warn').text);
  });

  it('prints the kind’s word on the chip where the list view asks for it', () => {
    const { rerender } = render(<CalendarItemChip item={item({ kind: 'newsletter' })} />);
    expect(screen.queryByText('Newsletter')).not.toBeInTheDocument();
    rerender(<CalendarItemChip item={item({ kind: 'newsletter' })} showKind />);
    expect(screen.getByText('Newsletter')).toBeInTheDocument();
  });
});

describe('Drafts: a stage takes its tone from what it is waiting for', () => {
  it('reads In Review as waiting, Live as done, and the rest as grey', () => {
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
        <PublishingOpsCard publishingOps={{ due: 0, published: 0, skipped: 0, failed: 0 }} />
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
        <PublishingOpsCard publishingOps={{ due: 6, published: 3, skipped: 2, failed: 1 }} />
      </MemoryRouter>
    );
    expect(figure('Published')).toHaveClass(toneClasses('ok').text);
    expect(figure('Skipped')).toHaveClass(toneClasses('warn').text);
    expect(figure('Failed')).toHaveClass(toneClasses('bad').text);
    // "Due" is a plain figure whatever its size.
    expect(figure('Due').className).not.toMatch(STATUS_CLASS);
  });
});

describe('the Review Queue: a countdown is a warning, with a clock and words', () => {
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
    expect(chip.textContent).toMatch(/^soft-delete in /);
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

  it('draws a state it does not know as "Not set", in grey', () => {
    render(<StateDot state="something-else" />);
    expect(within(document.body).getByRole('img', { name: 'Not set' })).toHaveAttribute(
      'data-tone',
      'neutral'
    );
  });
});

describe('Cost: half the budget used is something to know, not a state', () => {
  it('draws the "info" band in grey, and the three states in their tones', () => {
    expect(BAR_CLASS.info).toBe(toneClasses('neutral').dot);
    expect(TEXT_CLASS.info).toBe(toneClasses('neutral').text);
    for (const tone of ['ok', 'warn', 'bad']) {
      expect(BAR_CLASS[tone], tone).toBe(toneClasses(tone).dot);
      expect(TEXT_CLASS[tone], tone).toBe(toneClasses(tone).text);
    }
    expect(BAR_CLASS.muted).toBe(toneClasses('neutral').dot);
  });
});
