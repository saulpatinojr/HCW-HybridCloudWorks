/**
 * The About page since the menu became About, Speaking and Certifications
 * (2026-12-26): the profile and the Contact section, nothing of the talks or
 * the certification list, and the two older addresses that are sent on.
 */
import React from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';

vi.mock('react-helmet-async', () => ({
  Helmet: ({ children }) => <>{children}</>,
}));
vi.mock('@/lib/hardNavigate', () => ({ hardAssign: vi.fn(), hardReplace: vi.fn() }));

const { default: AboutPage } = await import('./AboutPage');

function Address() {
  const { pathname, search, hash } = useLocation();
  return <output data-testid="address">{`${pathname}${search}${hash}`}</output>;
}

const site = (address) => (
  <MemoryRouter initialEntries={[address]}>
    <Address />
    <Routes>
      <Route path="/about" element={<AboutPage />} />
      <Route path="/certifications" element={<p>the certifications page</p>} />
    </Routes>
  </MemoryRouter>
);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('AboutPage', () => {
  it('shows the profile and the Contact section, with one top heading', () => {
    render(site('/about'));
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    const contact = document.getElementById('contact');
    expect(contact).not.toBeNull();
    expect(contact).toContainElement(screen.getByLabelText('Your Message'));
    expect(screen.getByRole('button', { name: /Open in my email app/ })).toBeInTheDocument();
  });

  it('no longer carries the talks or the certification list', () => {
    render(site('/about'));
    expect(screen.queryByText('Speaking Engagements')).toBeNull();
    expect(screen.queryByText(/Certification Registry/i)).toBeNull();
  });

  it('starts the form on the speaking topic when the link asks for it', async () => {
    render(site('/about?topic=speaking#contact'));
    await waitFor(() =>
      expect(screen.getByLabelText('Inquiry Topic')).toHaveValue('Speaking Engagement')
    );
  });

  it('brings the Contact section into view when the address names it', async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    render(site('/about#contact'));
    await waitFor(() => expect(scrolled).toHaveBeenCalled());
    // Focus goes there too, so a keyboard or screen-reader user is at the
    // section and not left on the link they pressed.
    expect(document.getElementById('contact')).toHaveFocus();
    delete Element.prototype.scrollIntoView;
  });

  it('sends an old certification address on to the Certifications page, query and all', async () => {
    render(site('/about?certification=example&show=evidence'));
    await screen.findByText('the certifications page');
    expect(screen.getByTestId('address')).toHaveTextContent(
      '/certifications?certification=example&show=evidence'
    );
  });

  it('is built ahead of time as the About page even when the address names a certification', () => {
    // The build knows no query; the page must not draw something else first.
    const html = renderToString(site('/about?certification=example'));
    expect(html).toContain('id="contact"');
    expect(html).not.toContain('the certifications page');
  });
});
