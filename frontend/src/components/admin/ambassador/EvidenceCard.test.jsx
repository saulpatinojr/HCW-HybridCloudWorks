/**
 * A link that names one evidence row (`?evidence=<id>`, the readiness
 * panel's links): the row's card is marked, the others are not, and a row
 * that is no longer in the list gets one plain line. The rows are made up.
 */
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { evidenceRowHref } from '@/lib/itemLinks';
import EvidenceCard from './EvidenceCard';
import LinkedRowGone from './LinkedRowGone';

const ROWS = [
  { id: 'ev-1', title: 'Example Workshop', date: '2026-05-04', sourceModule: 'manual' },
  { id: 'ev-2', title: 'Example Meetup', date: '2026-06-10', sourceModule: 'manual' },
];

const openAt = (href) => window.history.replaceState(null, '', href);

afterEach(() => openAt('/'));

function drawCards() {
  render(
    <>
      <LinkedRowGone rows={ROWS} />
      {ROWS.map((item) => (
        <EvidenceCard
          key={item.id}
          item={item}
          byId={new Map()}
          onEdit={() => {}}
          onVerify={() => {}}
          onDelete={() => {}}
        />
      ))}
    </>
  );
  return screen.getAllByTestId('evidence-card');
}

describe('an evidence card and the link that names it', () => {
  it('is marked when the address names its row, and only that card', () => {
    openAt(evidenceRowHref('ev-2'));
    const [first, second] = drawCards();
    expect(second).toHaveAttribute('data-linked', 'true');
    expect(second).toHaveAttribute('aria-current', 'true');
    expect(first).not.toHaveAttribute('data-linked');
    expect(screen.queryByTestId('evidence-gone')).not.toBeInTheDocument();
  });

  it('is not marked when the address names no row', () => {
    openAt('/admin/ambassador?tab=evidence');
    for (const card of drawCards()) expect(card).not.toHaveAttribute('data-linked');
    expect(screen.queryByTestId('evidence-gone')).not.toBeInTheDocument();
  });

  it('says so in one line when the row named is no longer in the list', () => {
    openAt(evidenceRowHref('ev-deleted'));
    for (const card of drawCards()) expect(card).not.toHaveAttribute('data-linked');
    expect(screen.getByTestId('evidence-gone')).toHaveTextContent(
      'That evidence row is no longer here.'
    );
  });
});
