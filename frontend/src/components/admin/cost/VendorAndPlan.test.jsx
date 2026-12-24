/**
 * The start of a ledger row's second line on Cost → Services: the vendor,
 * linked to its service card when the name means exactly one, and the plan.
 */
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import VendorAndPlan from './VendorAndPlan';
import { SERVICES } from '@/components/admin/integrations/serviceRegistry';
import { serviceCardHref } from '@/lib/itemLinks';

const line = (props) =>
  render(
    <MemoryRouter>
      <p data-testid="line">
        <VendorAndPlan {...props} />
      </p>
    </MemoryRouter>
  );

describe("a ledger row's vendor and plan", () => {
  it('links a vendor that is a service card to that card, and says where the link goes', () => {
    const [card] = SERVICES;
    line({ vendor: card.name, plan: 'Example plan' });
    const link = screen.getByRole('link', { name: `${card.name}: open its card on Integrations` });
    expect(link.getAttribute('href')).toBe(serviceCardHref(card));
    expect(screen.getByTestId('line').textContent).toBe(`${card.name} · Example plan · `);
  });

  it('leaves a vendor that is no card as plain text', () => {
    line({ vendor: 'Example Vendor', plan: 'Example plan' });
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByTestId('line').textContent).toBe('Example Vendor · Example plan · ');
  });

  it('draws only what the row has', () => {
    const { unmount } = line({ vendor: '', plan: 'Example plan' });
    expect(screen.getByTestId('line').textContent).toBe('Example plan · ');
    unmount();
    line({ vendor: '', plan: '' });
    expect(screen.getByTestId('line').textContent).toBe('');
  });
});
