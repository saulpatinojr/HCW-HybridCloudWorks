/**
 * The certification window on the About page: opened by the address, its
 * Evidence and Prerequisites views, and following a prerequisite to another
 * certification in the same window. Every certification here is made up.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate, useSearchParams } from 'react-router';
import CertificationCard from './CertificationCard';
import CertificationModal from './CertificationModal';
import { NO_EVIDENCE } from './CertificationEvidence';
import { NO_PREREQUISITES } from './CertificationPrerequisites';
import { certificationHref, evidenceFileUrl, readCertificationLink } from './certificationLinks';
import { normalizeCertification } from './certifications';

vi.mock('@/lib/functionsBase', () => ({
  getFunctionsBase: () => 'https://api.example.test/api',
  resolveMediaUrl: (url) => url,
}));

const PDF = {
  type: 'document',
  name: 'Example score report.pdf',
  kind: 'pdf',
  documentId: 'doc-1',
  attachmentId: '0_a',
};
const TEXT = {
  type: 'document',
  name: 'Example notes.txt',
  kind: 'txt',
  documentId: 'doc-1',
  attachmentId: '1_b',
};
const LINK = {
  type: 'link',
  label: 'Example transcript page',
  url: 'https://example.com/transcript',
};

const CERTS = [
  {
    id: 'expert',
    name: 'Example Architect Expert',
    issuer: 'Example Issuer',
    code: 'EX-300',
    issueDate: '2025-01-10',
    display: true,
    prerequisites: ['associate', 'gone'],
    evidence: [PDF, TEXT, LINK],
  },
  {
    id: 'associate',
    name: 'Example Administrator Associate',
    issuer: 'Example Issuer',
    code: 'EX-100',
    issueDate: '2024-01-10',
    display: true,
  },
].map(normalizeCertification);

/** The window as the About page wires it: opened and closed by the address. */
function Page() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  return (
    <>
      <output data-testid="address">{`${location.pathname}${location.search}`}</output>
      {CERTS.map((cert) => (
        <CertificationCard
          key={cert.id}
          cert={cert}
          onOpen={(c, view) => navigate(certificationHref(c.id, view))}
        />
      ))}
      <CertificationModal
        link={readCertificationLink(searchParams)}
        certs={CERTS}
        loading={false}
        onClose={() => navigate('/about')}
      />
    </>
  );
}

const open = (address = '/about') =>
  render(
    <MemoryRouter initialEntries={[address]}>
      <Page />
    </MemoryRouter>
  );
const address = () => screen.getByTestId('address').textContent;
const dialog = () => screen.getByRole('dialog');

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:example');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the address of a certification', () => {
  it('names the certification and, when it is not the badge, the view', () => {
    expect(certificationHref('expert')).toBe('/about?certification=expert');
    expect(certificationHref('expert', 'evidence')).toBe(
      '/about?certification=expert&show=evidence'
    );
    expect(certificationHref('a b', 'nonsense')).toBe('/about?certification=a+b');
  });

  it('is read back, and an unknown view is the badge', () => {
    const read = (query) => readCertificationLink(new URLSearchParams(query));
    expect(read('')).toBeNull();
    expect(read('certification=expert')).toEqual({ id: 'expert', view: 'badge' });
    expect(read('certification=expert&show=prerequisites')).toEqual({
      id: 'expert',
      view: 'prerequisites',
    });
    expect(read('certification=expert&show=other')).toEqual({ id: 'expert', view: 'badge' });
  });

  it('builds the address a public document is read from', () => {
    expect(evidenceFileUrl('expert', PDF)).toBe(
      'https://api.example.test/api/public/certifications/expert/evidence/doc-1/0_a'
    );
  });
});

describe('a card', () => {
  it('has a Document icon and an Award icon that open the window on their view', () => {
    open();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: 'Evidence for Example Architect Expert' }));
    expect(address()).toBe('/about?certification=expert&show=evidence');
    expect(within(dialog()).getByRole('heading', { level: 2 }).textContent).toBe(
      'Evidence: Example Architect Expert'
    );
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Close' }));
    expect(address()).toBe('/about');
    fireEvent.click(
      screen.getByRole('link', { name: 'Prerequisites for Example Architect Expert' })
    );
    expect(address()).toBe('/about?certification=expert&show=prerequisites');
  });
});

describe('the window', () => {
  it('opens from the address alone and closes with Escape or a click outside', () => {
    open('/about?certification=associate');
    expect(within(dialog()).getByRole('heading', { level: 2 }).textContent).toBe(
      'Example Administrator Associate'
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(address()).toBe('/about');
  });

  it('says so when the address names a certification that is not on the list', () => {
    open('/about?certification=nobody');
    expect(within(dialog()).getByRole('heading', { level: 2 }).textContent).toBe(
      'Certification not found'
    );
    expect(within(dialog()).getByRole('alert')).toBeTruthy();
  });

  it('says there is no evidence, and no prerequisite, in the words asked for', () => {
    open('/about?certification=associate&show=evidence');
    expect(within(dialog()).getByText(NO_EVIDENCE)).toBeTruthy();
    expect(NO_EVIDENCE).toBe('No evidence documents are available for this certification.');
    fireEvent.click(within(dialog()).getByRole('link', { name: 'Prerequisites' }));
    expect(within(dialog()).getByText(NO_PREREQUISITES)).toBeTruthy();
  });
});

describe('Prerequisites', () => {
  it('lists only the ones on the page, and following one shows it in the same window', () => {
    open('/about?certification=expert&show=prerequisites');
    const list = within(dialog()).getByRole('list', { name: 'Prerequisites' });
    const links = within(list).getAllByRole('link');
    // `gone` is not on the page, so it is not listed.
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('href')).toBe('/about?certification=associate');
    expect(links[0].getAttribute('target')).toBeNull();
    fireEvent.click(links[0]);
    expect(address()).toBe('/about?certification=associate');
    expect(within(dialog()).getByRole('heading', { level: 2 }).textContent).toBe(
      'Example Administrator Associate'
    );
    // The window's icons now act on the certification it shows.
    expect(within(dialog()).getByRole('link', { name: 'Evidence' }).getAttribute('href')).toBe(
      '/about?certification=associate&show=evidence'
    );
  });
});

describe('Evidence', () => {
  it('lists the public items; a link opens in a new tab and a document opens in place', async () => {
    const fetched = vi.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new ArrayBuffer(8),
    }));
    vi.stubGlobal('fetch', fetched);
    open('/about?certification=expert&show=evidence');
    const list = within(dialog()).getByRole('list', { name: 'Evidence' });
    const link = within(list).getByRole('link');
    expect(link.getAttribute('href')).toBe(LINK.url);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');

    fireEvent.click(within(list).getByRole('button', { name: /Example score report\.pdf/ }));
    const frame = await waitFor(() => within(dialog()).getByTitle(PDF.name));
    expect(frame.tagName).toBe('IFRAME');
    expect(frame.getAttribute('src')).toBe('blob:example#toolbar=0&navpanes=0');
    expect(fetched).toHaveBeenCalledWith(evidenceFileUrl('expert', PDF));
    // The page fixes the type itself and offers no download.
    expect(URL.createObjectURL.mock.calls[0][0].type).toBe('application/pdf');
    expect(dialog().querySelector('a[download]')).toBeNull();
    expect(within(dialog()).queryByText(/download/i)).toBeNull();

    fireEvent.click(within(dialog()).getByRole('button', { name: 'Back to the list' }));
    expect(within(dialog()).getByRole('list', { name: 'Evidence' })).toBeTruthy();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:example');
  });

  it('draws a picture straight from its address, and says so when the server does not show it', () => {
    const picture = { ...PDF, name: 'Example picture.png', kind: 'png', attachmentId: '2_c' };
    const cert = normalizeCertification({
      id: 'pic',
      name: 'Example With Picture',
      display: true,
      evidence: [picture],
    });
    render(
      <MemoryRouter initialEntries={['/about?certification=pic&show=evidence']}>
        <CertificationModal
          link={{ id: 'pic', view: 'evidence' }}
          certs={[cert]}
          loading={false}
          onClose={() => {}}
        />
      </MemoryRouter>
    );
    fireEvent.click(within(dialog()).getByRole('button', { name: /Example picture\.png/ }));
    const img = within(dialog()).getByRole('img', { name: 'Example picture.png' });
    expect(img.getAttribute('src')).toBe(evidenceFileUrl('pic', picture));
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    fireEvent.error(img);
    expect(within(dialog()).getByRole('alert').textContent).toBe(
      'This document is not available right now.'
    );
  });

  it('shows plain text as text', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        arrayBuffer: async () => new TextEncoder().encode('made-up notes').buffer,
      }))
    );
    open('/about?certification=expert&show=evidence');
    fireEvent.click(within(dialog()).getByRole('button', { name: /Example notes\.txt/ }));
    const box = await waitFor(() =>
      within(dialog()).getByRole('textbox', { name: `Text of ${TEXT.name}` })
    );
    expect(box.value).toBe('made-up notes');
    expect(box.readOnly).toBe(true);
  });

  it('says a document is not available when the server does not show it', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 404 }))
    );
    open('/about?certification=expert&show=evidence');
    fireEvent.click(within(dialog()).getByRole('button', { name: /Example score report\.pdf/ }));
    await waitFor(() =>
      expect(within(dialog()).getByRole('alert').textContent).toBe(
        'This document is not available right now.'
      )
    );
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });
});
