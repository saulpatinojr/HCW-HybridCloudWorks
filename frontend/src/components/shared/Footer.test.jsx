/** Public footer links; private ambassador programmes do not belong here. */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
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

  it('holds the legal pages and Admin, and repeats no menu', () => {
    render(
      <MemoryRouter>
        <Footer />
      </MemoryRouter>
    );
    const own = screen
      .getAllByRole('link')
      .filter((link) => link.getAttribute('target') !== '_blank');
    expect(own.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Privacy Policy', '/privacy-policy'],
      ['Terms', '/terms-of-service'],
      ['Admin', '/admin'],
    ]);
    expect(screen.getByText(/^© \d{4} Hybrid Cloud Works$/)).toBeInTheDocument();
  });
});
