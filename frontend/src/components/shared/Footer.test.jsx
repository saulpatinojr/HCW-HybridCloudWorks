/** Public footer links; private ambassador programmes do not belong here. */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

vi.mock('@/components/shared/PlacedNewsletterSignup', () => ({
  default: () => null,
}));

import Footer from '@/components/shared/Footer';

describe('Footer', () => {
  it('does not advertise a private ambassador membership', () => {
    render(
      <MemoryRouter>
        <Footer />
      </MemoryRouter>
    );
    expect(screen.queryByRole('link', { name: /ambassador/i })).toBeNull();
    expect(screen.getByRole('navigation', { name: 'Footer' })).toBeInTheDocument();
  });

  it('keeps the site links around it', () => {
    render(
      <MemoryRouter>
        <Footer />
      </MemoryRouter>
    );
    for (const name of [
      'About',
      'Speaking',
      'Certifications',
      'Contact',
      'Privacy Policy',
      'Terms',
      'Admin',
    ]) {
      expect(screen.getByRole('link', { name })).toBeInTheDocument();
    }
  });

  it('links all nine platforms, for the pages that show no other way to them', () => {
    render(
      <MemoryRouter>
        <Footer />
      </MemoryRouter>
    );
    const nav = within(screen.getByRole('navigation', { name: 'All platforms' }));
    expect(nav.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/azure',
      '/aws',
      '/gcp',
      '/vmware',
      '/github',
      '/finops',
      '/terraform',
      '/docker',
      '/ansible',
    ]);
  });

  it('links Speaking to the talks page and Tools to the tools page', () => {
    render(
      <MemoryRouter>
        <Footer />
      </MemoryRouter>
    );
    expect(screen.getByRole('link', { name: 'Speaking' })).toHaveAttribute('href', '/speaking');
    expect(screen.getByRole('link', { name: 'Tools' })).toHaveAttribute('href', '/tools');
  });
});
