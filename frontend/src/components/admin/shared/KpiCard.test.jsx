import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import KpiCard, { share } from './KpiCard';

const renderCard = (props) =>
  render(
    <MemoryRouter>
      <KpiCard label="To Review" value={3} total={12} {...props} />
    </MemoryRouter>
  );

describe('share', () => {
  it('is the part over the whole, held between 0 and 1', () => {
    expect(share(3, 12)).toBe(0.25);
    expect(share(20, 12)).toBe(1);
    expect(share(-1, 12)).toBe(0);
  });

  it('is 0 when there is no whole, or a value is not a number', () => {
    for (const [value, total] of [
      [3, 0],
      [3, -4],
      [3, undefined],
      [undefined, 12],
      ['x', 12],
      [3, Infinity],
    ]) {
      expect(share(value, total)).toBe(0);
    }
  });
});

describe('KpiCard', () => {
  it('says the figure in words, and the ring is decoration', () => {
    renderCard({ to: '/admin/review-queue' });
    const card = screen.getByRole('link', { name: 'To Review: 3 of 12 pieces' });
    expect(card).toHaveAttribute('href', '/admin/review-queue');
    const ring = within(card).getByTestId('kpi-ring');
    expect(ring).toHaveAttribute('aria-hidden', 'true');
    expect(ring).toHaveAttribute('data-fraction', '0.25');
  });

  it('is plain text, not a link, without a destination', () => {
    renderCard();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'To Review: 3 of 12 pieces' })).toBeInTheDocument();
  });

  it('draws an empty ring, not a broken one, when the whole is zero', () => {
    renderCard({ value: 0, total: 0 });
    expect(screen.getByTestId('kpi-ring')).toHaveAttribute('data-fraction', '0.00');
  });

  it('keeps the label to one line with the whole of it in a title', () => {
    renderCard({ label: 'A label far too long to fit' });
    const label = screen.getByText('A label far too long to fit');
    expect(label.className).toContain('truncate');
    expect(label).toHaveAttribute('title', 'A label far too long to fit');
  });

  it('sets the digits of the figure to one width and fills its grid cell', () => {
    renderCard();
    const card = screen.getByTestId('kpi-card');
    expect(card.className).toMatch(/(^|\s)h-full(\s|$)/);
    expect(within(card).getByText('3').className).toContain('tabular-nums');
  });
});
