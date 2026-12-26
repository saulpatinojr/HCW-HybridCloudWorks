/**
 * The certification window is not in the page's first draw. The About page is
 * pre-built as HTML without it; a window in the first draw would differ from
 * that HTML, which React logs as a hydration error before drawing again.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { MemoryRouter, useSearchParams } from 'react-router';
import CertificationModal from './CertificationModal';
import { readCertificationLink } from './certificationLinks';
import { normalizeCertification } from './certifications';
import { useInBrowser } from './useInBrowser';

const CERTS = [{ id: 'example', name: 'Example Certification', issuer: 'Example Issuer' }].map(
  normalizeCertification
);

/** The window wired the way AboutPage.jsx wires it. */
function Page() {
  const [searchParams] = useSearchParams();
  const inBrowser = useInBrowser();
  const link = inBrowser ? readCertificationLink(searchParams) : null;
  return (
    <main>
      <h1>About</h1>
      <CertificationModal link={link} certs={CERTS} loading={false} onClose={() => {}} />
    </main>
  );
}

const page = (
  <MemoryRouter initialEntries={['/about?certification=example']}>
    <Page />
  </MemoryRouter>
);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the certification window and the pre-built page', () => {
  it('is not in the HTML the page is built as, even when the address names a certification', () => {
    const html = renderToString(page);
    expect(html).toContain('About');
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain('Example Certification');
  });

  it('attaches to that HTML without a hydration error, then shows the window', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const recovered = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);
    container.innerHTML = renderToString(page);
    let root;
    await act(async () => {
      root = hydrateRoot(container, page, { onRecoverableError: recovered });
    });
    expect(recovered).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog').textContent).toContain('Example Certification');
    await act(async () => root.unmount());
    container.remove();
  });

  it('shows the window at once on a page drawn in the browser', () => {
    render(page);
    expect(screen.getByRole('dialog').textContent).toContain('Example Certification');
  });
});
