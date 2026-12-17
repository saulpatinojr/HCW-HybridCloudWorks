/**
 * The readiness panel against two servers: the one that is live today, whose
 * answer has none of the newer fields, and the one that sends them. Against
 * today's the panel must be exactly as it was; the newer parts appear by
 * themselves once the server sends them. The program here is made up.
 */
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ReadinessPanel } from './Parts';
import { ScoredPeriod } from './ReadinessExtras';

/** The answer as the live server gives it today, for a page that asked for no period. */
const TODAY = {
  programId: 'program-example',
  period: null,
  unit: 'items',
  gate: { gated: false, unlocked: true, parent: null },
  requirements: [
    { id: 'talks', label: 'Talks', minCount: 2, unit: 'items', weight: 2, count: 2, met: true },
    {
      id: 'writing',
      label: 'Writing',
      minCount: 3,
      unit: 'items',
      weight: 1,
      count: 1,
      met: false,
    },
  ],
  score: 67,
  explanation: '1 of 2 requirements met with no date bound.',
  missing: [{ id: 'writing', label: 'Writing', shortfall: 2 }],
  expiring: [{ id: 'ev-9', title: 'Example Talk', date: '2026-01-02' }],
};

/** The answer once the server sends every newer field, with the sentence it then writes. */
const NEWER = {
  ...TODAY,
  period: { start: '2025-12-18', end: '2026-12-17', default: true },
  requirements: [
    { ...TODAY.requirements[0], verifiedCount: 1, verifiedMet: false },
    { ...TODAY.requirements[1], verifiedCount: 1, verifiedMet: false },
  ],
  verifiedScore: 0,
  explanation:
    '1 of 2 requirements met in the twelve months from 2025-12-18 to 2026-12-17 (the default when no period is chosen). ' +
    '1 requirement is met only because of evidence that is not yet verified; counting verified evidence alone, the score is 0. ' +
    '2 items entered by hand are not filed under a requirement and count toward none yet.',
  unfiled: [
    { id: 'ev-1', title: 'Example Workshop', date: '2026-05-04' },
    { id: 'ev-2', title: 'Example Meetup', date: '2026-06-10' },
  ],
};

const NEW_PARTS = ['readiness-verified-score', 'readiness-unverified-note', 'readiness-unfiled'];

const draw = (props) =>
  render(
    <MemoryRouter>
      <ReadinessPanel {...props} />
    </MemoryRouter>
  );

describe('the readiness panel against the server that is live today', () => {
  it('draws exactly what it drew before the newer parts existed', () => {
    const { container } = draw({ readiness: TODAY });
    for (const part of NEW_PARTS) expect(screen.queryByTestId(part)).not.toBeInTheDocument();
    expect(container.innerHTML).toMatchInlineSnapshot(
      `"<div class="space-y-3" aria-label="Readiness"><div class="flex flex-wrap items-center gap-3"><span class="text-3xl font-bold tabular-nums">67%</span><span class="inline-flex items-center rounded-full border font-medium whitespace-nowrap transition-colors duration-300 motion-reduce:transition-none px-2 py-0.5 text-xs gap-1.5 border-warn-border bg-warn-soft text-warn " title="1 of 2 requirements met with no date bound." data-status="in-progress" data-tone="warn"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-triangle-exclamation-point lucide-alert-triangle lucide-triangle-alert h-3 w-3" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"></path><path d="M12 9v4"></path><path d="M12 17h.01"></path></svg>Requirements open</span></div><p class="text-xs text-muted-foreground">1 of 2 requirements met with no date bound.</p><ul class="space-y-1.5"><li class="flex flex-wrap items-center justify-between gap-2 text-sm"><span class="flex items-center gap-2"><span class="inline-flex items-center rounded-full border font-medium whitespace-nowrap transition-colors duration-300 motion-reduce:transition-none px-1.5 py-0 text-xs gap-1 border-ok-border bg-ok-soft text-ok " title="Evidence recorded for this requirement: 2 of the 2 it asks for (weight 2)" data-status="met" data-tone="ok"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-circle-check lucide-check-circle-2 h-2.5 w-2.5" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><path d="m16 9-5.5 5.5L8 12"></path></svg>Met</span>Talks</span><span class="text-xs text-muted-foreground tabular-nums">Evidence 2 of 2</span></li><li class="flex flex-wrap items-center justify-between gap-2 text-sm"><span class="flex items-center gap-2"><span class="inline-flex items-center rounded-full border font-medium whitespace-nowrap transition-colors duration-300 motion-reduce:transition-none px-1.5 py-0 text-xs gap-1 border-warn-border bg-warn-soft text-warn " title="Evidence recorded for this requirement: 1 of the 3 it asks for (weight 1)" data-status="open" data-tone="warn"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-triangle-exclamation-point lucide-alert-triangle lucide-triangle-alert h-2.5 w-2.5" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"></path><path d="M12 9v4"></path><path d="M12 17h.01"></path></svg>Open</span>Writing</span><span class="text-xs text-muted-foreground tabular-nums">Evidence 1 of 3</span></li></ul><p class="text-xs text-warn">Evidence leaving the twelve-month window within sixty days: 1 item.</p></div>"`
    );
  });

  it('adds nothing for a period the page asked for, which today’s server already sends back', () => {
    const asked = { ...TODAY, period: { start: '2026-10-01', end: '2026-12-31' }, expiring: [] };
    const before = draw({ readiness: { ...asked, period: null } });
    const html = before.container.innerHTML;
    before.unmount();
    const { container } = draw({ readiness: asked });
    expect(container.innerHTML).toBe(html);
  });

  it('adds nothing in its compact form either', () => {
    draw({ readiness: TODAY, compact: true });
    for (const part of NEW_PARTS) expect(screen.queryByTestId(part)).not.toBeInTheDocument();
  });
});

describe('the readiness panel once the server sends the newer fields', () => {
  it('says which period was scored once, in the server’s own sentence, with no second line of its own', () => {
    draw({ readiness: NEWER });
    expect(screen.getAllByText(/from 2025-12-18 to 2026-12-17/)).toHaveLength(1);
    expect(screen.queryByTestId('readiness-period')).not.toBeInTheDocument();
  });

  it('does not repeat the server’s sentence about unfiled rows above the list', () => {
    draw({ readiness: NEWER });
    expect(screen.getAllByText(/count toward none yet/)).toHaveLength(1);
  });

  it('shows the score on verified evidence beside the score, and says what it is', () => {
    draw({ readiness: NEWER });
    expect(screen.getByText('67%')).toBeInTheDocument();
    expect(screen.getByTestId('readiness-verified-score')).toHaveTextContent(
      '0% on verified evidence only'
    );
  });

  it('notes a requirement that is met only with evidence not verified yet, and not one that is open', () => {
    draw({ readiness: NEWER });
    const notes = screen.getAllByTestId('readiness-unverified-note');
    expect(notes).toHaveLength(1);
    expect(notes[0]).toHaveTextContent(
      'Met only with evidence that is not verified yet. Verified so far: 1 of 2.'
    );
    expect(notes[0].closest('li')).toHaveTextContent('Talks');
  });

  it('lists the hand-entered rows that name no requirement, each a link to that row on the Evidence tab', () => {
    draw({ readiness: NEWER });
    const unfiled = within(screen.getByTestId('readiness-unfiled'));
    expect(
      unfiled.getByText(/Entered by hand and not filed under a requirement/)
    ).toBeInTheDocument();
    expect(unfiled.getByRole('link', { name: 'Example Workshop' })).toHaveAttribute(
      'href',
      '/admin/ambassador?tab=evidence&evidence=ev-1'
    );
    expect(unfiled.getByRole('link', { name: 'Example Meetup' })).toHaveAttribute(
      'href',
      '/admin/ambassador?tab=evidence&evidence=ev-2'
    );
    expect(unfiled.getByText(/2026-05-04/)).toBeInTheDocument();
  });

  it('shows the newer parts in its compact form too', () => {
    draw({ readiness: NEWER, compact: true });
    for (const part of NEW_PARTS) expect(screen.getAllByTestId(part).length).toBeGreaterThan(0);
  });

  it('links the rows without a router around it as well', () => {
    render(<ReadinessPanel readiness={NEWER} />);
    expect(screen.getByRole('link', { name: 'Example Workshop' })).toHaveAttribute(
      'href',
      '/admin/ambassador?tab=evidence&evidence=ev-1'
    );
  });
});

describe('the readiness panel with only some of the newer fields', () => {
  it('draws each part that was sent and none that was not', () => {
    draw({ readiness: { ...TODAY, verifiedScore: 33 } });
    expect(screen.getByTestId('readiness-verified-score')).toHaveTextContent('33%');
    for (const part of NEW_PARTS.filter((name) => name !== 'readiness-verified-score')) {
      expect(screen.queryByTestId(part)).not.toBeInTheDocument();
    }
  });

  it('does not fail on fields of the wrong kind', () => {
    const odd = {
      ...TODAY,
      period: 'all',
      verifiedScore: 'half',
      unfiled: { id: 'ev-1' },
      requirements: [{ ...TODAY.requirements[0], verifiedMet: 'no', verifiedCount: null }],
    };
    draw({ readiness: odd });
    for (const part of NEW_PARTS) expect(screen.queryByTestId(part)).not.toBeInTheDocument();
    expect(screen.getByText('Talks')).toBeInTheDocument();
  });

  it('notes a requirement without the verified count when only the yes-or-no was sent', () => {
    const partial = {
      ...TODAY,
      requirements: [{ ...TODAY.requirements[0], verifiedMet: false }],
    };
    draw({ readiness: partial });
    expect(screen.getByTestId('readiness-unverified-note')).toHaveTextContent(
      'Met only with evidence that is not verified yet.'
    );
  });

  it('lists the unfiled rows of an answer with nothing else new, and skips a row with no id', () => {
    draw({
      readiness: { ...TODAY, unfiled: [{ id: 'ev-3', title: 'Example Lab' }, { title: 'No id' }] },
    });
    expect(within(screen.getByTestId('readiness-unfiled')).getAllByRole('link')).toHaveLength(1);
  });
});

describe('the period line of the Evidence tab’s guide', () => {
  it('names the dates the server chose, and says nothing for today’s answer or a period that was asked for', () => {
    const { rerender } = render(<ScoredPeriod readiness={NEWER} askedPeriod="" />);
    expect(screen.getByTestId('readiness-period')).toHaveTextContent(
      'Scored on the last twelve months, 2025-12-18 to 2026-12-17.'
    );
    rerender(<ScoredPeriod readiness={TODAY} askedPeriod="" />);
    expect(screen.queryByTestId('readiness-period')).not.toBeInTheDocument();
    rerender(
      <ScoredPeriod
        readiness={{ ...TODAY, period: { start: '2026-10-01', end: '2026-12-31' } }}
        askedPeriod="2026-10-01..2026-12-31"
      />
    );
    expect(screen.queryByTestId('readiness-period')).not.toBeInTheDocument();
  });
});
