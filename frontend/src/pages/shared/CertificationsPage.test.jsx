/**
 * The Certifications page: its heading and intro, the list read as soon as
 * the page opens (it does not wait for a scroll), and the window opened and
 * closed by the address. Every certification here is made up.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { PrerenderDataContext } from '@/hooks/prerenderData';
import { CERTIFICATIONS_SNAPSHOT_KEY } from '@/lib/certificationsPage';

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

describe('CertificationsPage built with its list', () => {
  // The list as the content manifest carries it: no evidence, the day alone.
  const BUILT = {
    publishedAt: '2026-12-26',
    items: [
      { id: 'example', name: 'Example Certification', issuer: 'Example Issuer', display: true },
    ],
  };
  const LIVE_ROW = {
    ...ITEMS[0],
    evidence: [{ type: 'link', label: 'Example transcript page', url: 'https://example.com/t' }],
  };

  function page(address = '/certifications') {
    // As in `open` above: an observer that never reports anything.
    globalThis.IntersectionObserver = class {
      observe() {}
      disconnect() {}
    };
    return (
      <PrerenderDataContext.Provider value={{ [CERTIFICATIONS_SNAPSHOT_KEY]: BUILT }}>
        <MemoryRouter initialEntries={[address]}>
          <CertificationsPage />
        </MemoryRouter>
      </PrerenderDataContext.Provider>
    );
  }

  it('has the issuers in the HTML it is built as, and no loading mark', () => {
    live.read = vi.fn(() => new Promise(() => {}));
    const html = renderToString(page());
    expect(html).toContain('Example Issuer');
    expect(html).not.toContain('hourglass_bottom');
    expect(live.read).not.toHaveBeenCalled();
  });

  it('draws the list at once in the browser, before the live list has answered', () => {
    live.read = vi.fn(() => new Promise(() => {}));
    render(page());
    expect(screen.getByText('Example Issuer')).toBeInTheDocument();
    expect(screen.queryByText('hourglass_bottom')).toBeNull();
  });

  it('then takes the live list, which carries what the built one leaves out', async () => {
    let answer;
    live.read = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    render(page());
    fireEvent.click(screen.getByRole('button', { name: /Example Issuer/ }));
    expect(screen.queryByRole('link', { name: /Evidence for Example Certification/ })).toBeNull();
    await act(async () => {
      answer({ publishedAt: '2026-12-26T05:01:07.538Z', items: [LIVE_ROW] });
    });
    expect(
      await screen.findByRole('link', { name: /Evidence for Example Certification/ })
    ).toBeInTheDocument();
    // The group the visitor opened is still open.
    expect(screen.getByText('Example Certification')).toBeInTheDocument();
  });

  it('holds the certification window open as "opening" until the full list is read', async () => {
    let answer;
    live.read = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    // A certification added since the build: not in the built list.
    render(page('/certifications?certification=newer&show=evidence'));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).not.toHaveTextContent('Certification not found');
    await act(async () => {
      answer({
        publishedAt: '2026-12-26T05:01:07.538Z',
        items: [LIVE_ROW, { ...LIVE_ROW, id: 'newer', name: 'Example Newer Certification' }],
      });
    });
    await waitFor(() =>
      expect(screen.getByRole('dialog')).toHaveTextContent('Example Newer Certification')
    );
    expect(screen.getByRole('dialog')).toHaveTextContent('Example transcript page');
  });

  it('keeps showing the built list, with no error, when the live list cannot be read', async () => {
    live.read = vi.fn(async () => {
      throw new Error('offline');
    });
    render(page());
    await waitFor(() => expect(live.read).toHaveBeenCalled());
    expect(screen.getByText('Example Issuer')).toBeInTheDocument();
    expect(screen.queryByText(/Error Loading Certifications/)).toBeNull();
  });
});
