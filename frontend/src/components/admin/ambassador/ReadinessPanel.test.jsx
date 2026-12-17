/**
 * The readiness panel against two servers: the one that is live today, whose
 * answer has none of the newer fields, and the one that sends them. Against
 * today's the panel must be exactly as it was; the newer parts appear by
 * themselves once the server sends them. The program here is made up.
 */
import React from 'react';
import { describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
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
    '3 items entered by hand are not filed under a requirement of this program and count toward none yet.',
  unfiled: [
    { id: 'ev-1', title: 'Example Workshop', date: '2026-05-04', reason: 'none' },
    { id: 'ev-2', title: 'Example Meetup', date: '2026-06-10', reason: 'none' },
    { id: 'ev-3', title: 'Example Lab', date: '2026-02-01', reason: 'unknown' },
  ],
  unfiledMore: 0,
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
    // Every word the old panel showed, in order, and nothing more. Held as
    // text and roles, not markup, so a restyled badge does not break it.
    expect(container.textContent).toBe(
      [
        '67%',
        'Requirements open',
        '1 of 2 requirements met with no date bound.',
        'Met',
        'Talks',
        'Evidence 2 of 2',
        'Open',
        'Writing',
        'Evidence 1 of 3',
        'Evidence leaving the twelve-month window within sixty days: 1 item.',
      ].join('')
    );
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(container.querySelectorAll('p')).toHaveLength(2);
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

  it('lists the rows that count toward nothing, each a link to that row on the Evidence tab', () => {
    draw({ readiness: NEWER });
    const unfiled = within(screen.getByTestId('readiness-unfiled'));
    expect(unfiled.getByText(/To file one, open it, press Edit/)).toBeInTheDocument();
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

  it('says in its own sentence when a row is filed under a requirement it cannot count toward', () => {
    draw({ readiness: NEWER });
    const sentence = screen.getByText(
      /Filed under a requirement it cannot count toward in this program/
    );
    const group = within(sentence.parentElement);
    expect(group.getAllByRole('link').map((link) => link.textContent)).toEqual(['Example Lab']);
    // The other sentence is not drawn when no row names no requirement.
    const only = { ...NEWER, unfiled: [NEWER.unfiled[2]] };
    cleanup();
    draw({ readiness: only });
    expect(screen.queryByText(/To file one, open it/)).not.toBeInTheDocument();
  });

  it('says how many more rows are not listed, only when there are some', () => {
    draw({ readiness: NEWER });
    expect(screen.queryByTestId('readiness-unfiled-more')).not.toBeInTheDocument();
    cleanup();
    draw({ readiness: { ...NEWER, unfiledMore: 12 } });
    expect(screen.getByTestId('readiness-unfiled-more')).toHaveTextContent(
      '12 more are not listed here'
    );
  });

  it('still says how many are waiting when the server lists none of them', () => {
    draw({ readiness: { ...NEWER, unfiled: [], unfiledMore: 4 } });
    expect(screen.getByTestId('readiness-unfiled-more')).toHaveTextContent('4');
    cleanup();
    draw({ readiness: { ...NEWER, unfiled: [], unfiledMore: 4 }, compact: true });
    expect(screen.getByTestId('readiness-unfiled')).toHaveTextContent(
      '4 to file on the Evidence tab'
    );
    cleanup();
    draw({ readiness: { ...NEWER, unfiled: [], unfiledMore: 0 } });
    expect(screen.queryByTestId('readiness-unfiled')).not.toBeInTheDocument();
  });

  it('in its compact form shows the count and one link to the Evidence tab, not a link for each row', () => {
    draw({ readiness: { ...NEWER, unfiledMore: 12 }, compact: true });
    const links = within(screen.getByTestId('readiness-unfiled')).getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveTextContent('15 to file on the Evidence tab');
    expect(links[0]).toHaveAttribute('href', '/admin/ambassador?tab=evidence');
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
