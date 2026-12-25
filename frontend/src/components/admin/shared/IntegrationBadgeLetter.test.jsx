/**
 * The badge's letter mark: what a platform shows until the logo list has a
 * file for it. Every platform has a file today, so this test takes one
 * platform's file away to reach the letter.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('@/lib/organisationLogos', async (importOriginal) => {
  const real = await importOriginal();
  const without = (read) => (name) => (name === 'perplexity' ? null : read(name));
  return {
    ...real,
    organisationLogo: without(real.organisationLogo),
    organisationColour: without(real.organisationColour),
  };
});

const { default: IntegrationBadge, BRANDS, markInk } = await import('./IntegrationBadge');

describe('the badge for a platform with no logo file', () => {
  it('keeps the letter, in the colour written for the platform', () => {
    render(<IntegrationBadge id="perplexity" />);
    const pill = screen.getByText(/Powered by Perplexity/);
    expect(pill.querySelector('[data-testid="logo-mark"]')).toBeNull();
    expect(pill.querySelector('[aria-hidden="true"]').textContent).toBe('P');
    expect(pill.style.getPropertyValue('--brand')).toBe(BRANDS.perplexity.color);
  });

  it('hands both letter colours to its mark, one for each theme', () => {
    const { container } = render(<IntegrationBadge id="perplexity" />);
    const pill = container.querySelector('[data-brand="perplexity"]');
    expect(pill.style.getPropertyValue('--brand-ink')).toBe(markInk(BRANDS.perplexity.color));
    expect(pill.style.getPropertyValue('--brand-ink-dark')).toBe(markInk(BRANDS.perplexity.color));
    const mark = pill.querySelector('[aria-hidden="true"]');
    expect(mark.className).toMatch(/text-\(color:--brand-ink\)/);
    expect(mark.className).toMatch(/dark:text-\(color:--brand-ink-dark\)/);
    expect(mark.className).not.toMatch(/text-(?:white|black)/);
  });

  it('still shows the logo of a platform whose file is there', () => {
    render(<IntegrationBadge id="telegram" />);
    const pill = screen.getByText(/Powered by Telegram/);
    expect(pill.querySelector('[data-testid="logo-mark"]')).not.toBeNull();
  });
});
