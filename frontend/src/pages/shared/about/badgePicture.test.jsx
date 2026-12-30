/**
 * A badge whose picture does not load: the site's own copy is drawn in its place, on the card, in
 * the badge window and in the list of prerequisites, and a certification with no working picture
 * looks like one that has none. Every certification here is made up.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import CertificationCard from './CertificationCard';
import CertificationModal from './CertificationModal';
import CertificationPrerequisites from './CertificationPrerequisites';

const ISSUER_PICTURE = 'https://images.example.com/badge.png';
const COPY = '/api/public/media/certifications/c1/images/badge-image.png';

const cert = (more = {}) => ({
  id: 'c1',
  name: 'Example Associate',
  issuer: 'Example Issuer',
  display: true,
  prerequisites: [],
  evidence: [],
  image_url: ISSUER_PICTURE,
  image_copy_url: COPY,
  ...more,
});

const card = (item) => (
  <MemoryRouter>
    <CertificationCard cert={item} onOpen={vi.fn()} />
  </MemoryRouter>
);
const badge = () => screen.getByRole('img', { name: 'Example Issuer badge' });
const noBadge = () => screen.queryByRole('img', { name: 'Example Issuer badge' });

afterEach(cleanup);

describe('the badge on a card', () => {
  it("draws the certification's own picture first, and the site's copy when that fails", () => {
    render(card(cert()));
    expect(badge().getAttribute('src')).toBe(ISSUER_PICTURE);
    fireEvent.error(badge());
    expect(badge().getAttribute('src')).toBe(COPY);
    expect(screen.getByRole('button', { name: 'View badge for Example Associate' })).toBeTruthy();
  });

  it('shows the no-picture icon, and nothing to open, when the copy fails too', () => {
    render(card(cert()));
    fireEvent.error(badge());
    fireEvent.error(badge());
    expect(noBadge()).toBeNull();
    expect(screen.getByText('image_not_supported')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /View badge/ })).toBeNull();
    expect(screen.queryByAltText('Image Failed')).toBeNull();
  });

  it('shows the no-picture icon when a badge with no copy fails', () => {
    render(card(cert({ image_copy_url: undefined })));
    fireEvent.error(badge());
    expect(noBadge()).toBeNull();
    expect(screen.getByText('image_not_supported')).toBeTruthy();
  });

  it('tries again when a newer list brings the copy, or another picture', () => {
    const { rerender } = render(card(cert({ image_copy_url: undefined })));
    fireEvent.error(badge());
    rerender(card(cert()));
    expect(badge().getAttribute('src')).toBe(COPY);
    rerender(card(cert({ image_url: 'https://images.example.com/new.png' })));
    expect(badge().getAttribute('src')).toBe('https://images.example.com/new.png');
  });
});

describe('the badge in the window', () => {
  const openBadge = (item) =>
    render(
      <MemoryRouter>
        <CertificationModal
          link={{ id: item.id, view: 'badge' }}
          certs={[item]}
          loading={false}
          onClose={vi.fn()}
        />
      </MemoryRouter>
    );
  const picture = () => screen.getByRole('img', { name: 'Example Associate badge' });

  it("draws the site's copy when the picture fails, then says there is no badge", () => {
    openBadge(cert());
    expect(picture().getAttribute('src')).toBe(ISSUER_PICTURE);
    fireEvent.error(picture());
    expect(picture().getAttribute('src')).toBe(COPY);
    fireEvent.error(picture());
    expect(screen.getByText('This certification has no badge image.')).toBeTruthy();
  });
});

describe('the badge in the list of prerequisites', () => {
  it("draws the site's copy when the picture fails, then the award icon", () => {
    const expert = cert({ id: 'c2', name: 'Example Expert', prerequisites: ['c1'] });
    const { container } = render(
      <MemoryRouter>
        <CertificationPrerequisites cert={expert} certs={[expert, cert()]} />
      </MemoryRouter>
    );
    const picture = () => container.querySelector('img');
    expect(picture().getAttribute('src')).toBe(ISSUER_PICTURE);
    fireEvent.error(picture());
    expect(picture().getAttribute('src')).toBe(COPY);
    fireEvent.error(picture());
    expect(picture()).toBeNull();
    expect(screen.getByText('workspace_premium')).toBeTruthy();
  });
});
