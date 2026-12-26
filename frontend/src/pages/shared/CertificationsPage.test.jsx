/**
 * The Certifications page: its heading and intro, the list read as soon as
 * the page opens (it does not wait for a scroll), and the window opened and
 * closed by the address. Every certification here is made up.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';

vi.mock('react-helmet-async', () => ({
  Helmet: ({ children }) => <>{children}</>,
}));
vi.mock('@/lib/functionsBase', () => ({
  getFunctionsBase: () => 'https://api.example.test/api',
  resolveMediaUrl: (url) => url,
}));

const ITEMS = [
  {
    id: 'example',
    name: 'Example Certification',
    issuer: 'Example Issuer',
    code: 'EX-100',
    issueDate: '2025-01-10',
    display: true,
  },
];
const live = vi.hoisted(() => ({ read: null }));
vi.mock('@/lib/publicApi', () => ({
  fetchPublicSnapshot: vi.fn((id) => live.read(id)),
}));

const { default: CertificationsPage } = await import('./CertificationsPage');

function Address() {
  const { pathname, search } = useLocation();
  return <output data-testid="address">{`${pathname}${search}`}</output>;
}

function open(address = '/certifications') {
  live.read = vi.fn(async () => ({ publishedAt: '2026-12-26T00:00:00.000Z', items: ITEMS }));
  // No scroll ever happens here: an observer that never reports the section
  // as in view shows the list is read without one.
  globalThis.IntersectionObserver = class {
    observe() {}
    disconnect() {}
  };
  return render(
    <MemoryRouter initialEntries={[address]}>
      <Address />
      <CertificationsPage />
    </MemoryRouter>
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete globalThis.IntersectionObserver;
});

describe('CertificationsPage', () => {
  it('shows its heading and intro', () => {
    open();
    expect(screen.getByRole('heading', { level: 1, name: 'Certifications' })).toBeInTheDocument();
    expect(screen.getByText(/grouped by who issued them/)).toBeInTheDocument();
  });

  it('reads the list as soon as the page opens, without a scroll', async () => {
    open();
    expect(await screen.findByText('Example Issuer')).toBeInTheDocument();
    expect(live.read).toHaveBeenCalledWith('certifications');
  });

  it('opens the window the address names, and closing it returns to the page', async () => {
    open('/certifications?certification=example');
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Example Certification');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByTestId('address')).toHaveTextContent(/^\/certifications$/);
  });
});
