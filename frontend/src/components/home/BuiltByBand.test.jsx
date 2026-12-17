/** The homepage's "built by" band: its one sentence and its two links. */
import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import BuiltByBand from './BuiltByBand';
import { OWNER_NAME, OWNER_ROLE } from '@/pages/shared/about/aboutProfile';

describe('BuiltByBand', () => {
  it('names who builds the site with the role the About page shows, and links to About and Speaking', () => {
    render(
      <MemoryRouter>
        <BuiltByBand />
      </MemoryRouter>
    );
    const band = screen.getByRole('region', { name: 'Who builds this site' });
    expect(band).toHaveTextContent(
      `Hybrid Cloud Works is built and written by ${OWNER_NAME}, ${OWNER_ROLE}.`
    );
    expect(within(band).getByRole('link', { name: 'About me' })).toHaveAttribute('href', '/about');
    expect(within(band).getByRole('link', { name: 'Speaking' })).toHaveAttribute(
      'href',
      '/speaking'
    );
  });
});
