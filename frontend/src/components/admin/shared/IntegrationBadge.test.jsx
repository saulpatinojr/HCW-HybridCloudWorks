/**
 * IntegrationBadge: one pill per platform, from one registry, rendering
 * nothing for an id it does not know, so it can sit beside any service
 * (owner brief 2026-10-06, #918).
 */
import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import IntegrationBadge, { BRANDS, COMPOSITE_SERVICES, brandFor } from './IntegrationBadge';
import { SERVICES } from '@/components/admin/integrations/serviceRegistry';
import { organisationColour } from '@/lib/organisationLogos';

describe('the registry', () => {
  it('has a name, a colour and a site for every entry, and a dark colour wherever the brand is black', () => {
    for (const [id, brand] of Object.entries(BRANDS)) {
      expect(brand.name, id).toBeTruthy();
      expect(brand.color, id).toMatch(/^#[0-9A-F]{6}$/);
      expect(brand.site, id).toMatch(/^https:\/\//);
      if (brand.color === '#000000')
        expect(brand.onDark, `${id} needs a dark-mode colour`).toBeTruthy();
    }
  });

  it('knows every service on the Integrations page except the composites, which are named', () => {
    // Every service card asks for a badge by its id; a vendor with no entry
    // would get none silently. Only a service that is not one vendor may
    // have none, and COMPOSITE_SERVICES is that list.
    const composites = new Set(COMPOSITE_SERVICES);
    for (const service of SERVICES) {
      if (composites.has(service.id)) {
        expect(
          brandFor(service.id),
          `${service.id} is composite and must have no brand`
        ).toBeNull();
        continue;
      }
      expect(
        brandFor(service.id),
        `${service.id} (${service.name}) has no brand entry`
      ).not.toBeNull();
    }
  });

  it('looks an id up case-insensitively and answers null for the unknown', () => {
    expect(brandFor('Telegram')).toMatchObject({ id: 'telegram', name: 'Telegram' });
    expect(brandFor('nothing-here')).toBeNull();
    expect(brandFor(undefined)).toBeNull();
    expect(brandFor('constructor')).toBeNull();
  });
});

describe('the badge', () => {
  it('says "Powered by <Platform>" with the brand colour on the border, tint and medallion and the label in theme foreground', () => {
    render(<IntegrationBadge id="telegram" />);
    const pill = screen.getByText(/Powered by Telegram/);
    expect(pill.getAttribute('data-brand')).toBe('telegram');
    expect(pill.getAttribute('title')).toBe('Telegram · https://telegram.org');
    // The light theme's value is the brand's blue taken darker so its edge
    // can be seen; the dark theme keeps the brand's own.
    expect(pill.style.getPropertyValue('--brand')).toBe(organisationColour('telegram').light);
    expect(pill.style.getPropertyValue('--brand-dark')).toBe('#26A5E4');
    // Readable text is never set in the brand colour (WCAG AA at badge sizes).
    expect(pill.className).toContain('text-foreground');
    expect(pill.className).not.toMatch(/(^|\s)text-\(--brand\)/);
    // Telegram has a logo file, so the pill shows it in place of the letter.
    const mark = pill.querySelector('[data-testid="logo-mark"]');
    expect(mark.querySelector('img').getAttribute('src')).toBe('/icons/brands/telegram.svg');
  });

  it("takes the logo table's colour for a brand the table has, so pill and card edge match", () => {
    render(<IntegrationBadge id="gemini" />);
    const pill = screen.getByText(/Powered by Google Gemini/);
    expect(pill.style.getPropertyValue('--brand')).toBe(organisationColour('gemini').light);
    expect(pill.style.getPropertyValue('--brand-dark')).toBe(organisationColour('gemini').dark);
  });

  it('keeps the letter in the brand colour for a platform that has no logo file yet', () => {
    render(<IntegrationBadge id="perplexity" />);
    const pill = screen.getByText(/Powered by Perplexity/);
    expect(pill.querySelector('[data-testid="logo-mark"]')).toBeNull();
    expect(pill.querySelector('[aria-hidden="true"]').textContent).toBe('P');
  });

  it('takes another prefix where the relationship is more exact, and renders nothing for an unknown id', () => {
    const { container } = render(
      <>
        <IntegrationBadge id="telegram" prefix="Delivered by" />
        <IntegrationBadge id="not-a-service" />
      </>
    );
    expect(screen.getByText(/Delivered by Telegram/)).toBeTruthy();
    expect(container.querySelectorAll('[data-brand]')).toHaveLength(1);
  });

  it('uses the dark-mode colour for a black brand', () => {
    render(<IntegrationBadge id="openai" />);
    const pill = screen.getByText(/Powered by OpenAI/);
    expect(pill.style.getPropertyValue('--brand')).toBe(organisationColour('openai').light);
    expect(pill.style.getPropertyValue('--brand-dark')).toBe(organisationColour('openai').dark);
    expect(organisationColour('openai').dark).not.toBe(organisationColour('openai').light);
  });

  it('can be a link to the platform, opening in a new tab', () => {
    render(<IntegrationBadge id="cloudflare" link />);
    const a = screen.getByRole('link', { name: /Powered by Cloudflare/ });
    expect(a.getAttribute('href')).toBe('https://www.cloudflare.com');
    expect(a.getAttribute('rel')).toContain('noopener');
  });
});
