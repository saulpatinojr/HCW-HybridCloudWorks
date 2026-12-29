/**
 * The Certifications Hub page (#572). What must hold: `?tab=` picks the tab
 * and the old view ids land where their content went; a tab click writes the
 * URL; the list failing is an error on the tabs that show it while Publishing
 * carries on, and the snapshot failing never touches the others; and every
 * behaviour the one-scroll page had — stats, search, issuer filter, show/hide,
 * feature, delete with confirmation, add — is still reachable.
 *
 * The helpers, hooks and editor are tested beside them in
 * components/admin/certifications.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';

import CertificationsPage from './CertificationsPage';

const getJSON = vi.fn();
const postJSON = vi.fn();
const sendJSON = vi.fn();
const fetchPublicSnapshot = vi.fn();
const setSearchParams = vi.fn();
const navigate = vi.fn();
let searchParams = '';

vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: (...args) => postJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
}));
vi.mock('@/lib/publicApi', () => ({
  fetchPublicSnapshot: (...args) => fetchPublicSnapshot(...args),
}));
vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('react-router', () => ({
  useSearchParams: () => [new URLSearchParams(searchParams), setSearchParams],
  // The header reads the route for its title (the registry's label).
  useLocation: () => ({ pathname: '/admin/certifications', search: '' }),
  // The editor's "In the pipeline" box links its pieces and opens a new draft.
  useNavigate: () => navigate,
  // A link to another admin page is drawn as a plain link here (shared/AdminLink.jsx).
  useInRouterContext: () => false,
  Link: ({ to, children, ...rest }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString();

const ITEMS = [
  {
    id: 'az',
    name: 'Azure Administrator',
    code: 'AZ-104',
    issuer: 'Microsoft',
    display: true,
    featured: true,
    certState: true,
    display_order: 1,
    expDate: inDays(30),
  },
  {
    id: 'saa',
    name: 'Solutions Architect',
    issuer: 'AWS',
    display: true,
    certState: true,
    display_order: 2,
  },
  {
    id: 'tf',
    name: 'Terraform Associate',
    issuer: 'HashiCorp',
    display: false,
    certState: false,
    display_order: 3,
    expDate: inDays(-5),
  },
];

const SNAPSHOT = {
  generatedAt: '2026-09-01T12:00:00Z',
  items: [{ id: 'az', name: 'Azure Administrator', code: 'AZ-104', issuer: 'Microsoft' }],
};

const hubTabs = () => within(screen.getByRole('tablist', { name: 'Certifications' }));
const selectedTab = () => hubTabs().getByRole('tab', { selected: true }).textContent;
const panel = () => within(screen.getByRole('tabpanel'));
const cardFor = (name) => screen.getByText(name).closest('[data-testid="cert-card"]');

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  searchParams = '';
  setSearchParams.mockReset();
  navigate.mockReset();
  getJSON.mockReset().mockImplementation(async (route) => {
    if (route === 'cms/certifications') return { items: ITEMS };
    if (route.startsWith('cms/content?')) return { success: true, items: [] };
    throw new Error(`unexpected route ${route}`);
  });
  postJSON.mockReset();
  sendJSON.mockReset().mockResolvedValue({ success: true });
  fetchPublicSnapshot.mockReset().mockResolvedValue(SNAPSHOT);
});

describe('the header and tabs', () => {
  it('names the hub and its provider, and opens Catalog by default', async () => {
    render(<CertificationsPage />);
    expect(screen.getByRole('heading', { level: 1, name: 'Certifications' })).toBeInTheDocument();
    expect(await screen.findByText('Database connected')).toBeInTheDocument();
    // Update Cert Catalog is in the header, beside the Powered-by pill, on
    // every tab — not inside a panel (owner request 2026-10-05).
    const button = screen.getByRole('button', { name: 'Update cert catalog' });
    expect(button).toBeInTheDocument();
    expect(screen.getByText('Powered by Cosmos DB').parentElement).toContainElement(button);
    expect(panel().queryByRole('button', { name: /Update cert catalog/ })).toBeNull();
    expect(
      hubTabs()
        .getAllByRole('tab')
        .map((t) => t.textContent)
    ).toEqual(['Catalog', 'Featured', 'Dates', 'Publishing', 'Settings']);
    expect(selectedTab()).toBe('Catalog');
  });

  it('writes the tab to the URL on click, and not for the tab already open', () => {
    const { rerender } = render(<CertificationsPage />);
    // Catalog is open: clicking it again writes nothing.
    fireEvent.click(hubTabs().getByRole('tab', { name: 'Catalog' }));
    expect(setSearchParams).not.toHaveBeenCalled();
    fireEvent.click(hubTabs().getByRole('tab', { name: 'Dates' }));
    expect(setSearchParams).toHaveBeenCalledWith({ tab: 'dates' });

    // Land the URL write, as the router would, so Dates is the open tab.
    searchParams = 'tab=dates';
    setSearchParams.mockReset();
    rerender(<CertificationsPage />);
    expect(selectedTab()).toBe('Dates');
    fireEvent.click(hubTabs().getByRole('tab', { name: 'Dates' }));
    expect(setSearchParams).not.toHaveBeenCalled();
    // And switching back to Catalog from there does write.
    fireEvent.click(hubTabs().getByRole('tab', { name: 'Catalog' }));
    expect(setSearchParams).toHaveBeenCalledWith({ tab: 'catalog' });
  });

  it.each([
    ['all', 'Catalog'],
    ['featured', 'Featured'],
    ['expiring', 'Dates'],
    ['hidden', 'Settings'],
    ['publish', 'Publishing'],
    ['constructor', 'Catalog'],
  ])('deep link ?tab=%s opens %s', (tab, label) => {
    searchParams = `tab=${tab}`;
    render(<CertificationsPage />);
    expect(selectedTab()).toBe(label);
  });
});

describe('Catalog', () => {
  it('shows the stats and filters by search and issuer', async () => {
    render(<CertificationsPage />);
    await screen.findByText('Azure Administrator');
    const stats = within(screen.getByRole('group', { name: 'Catalog stats' }));
    expect(stats.getByText('Total').nextSibling.textContent).toBe('3');
    expect(stats.getByText('Showing').nextSibling.textContent).toBe('2');
    expect(stats.getByText('Expiring 90d').nextSibling.textContent).toBe('1');

    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'az-104' } });
    expect(screen.getAllByTestId('cert-card')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Issuer'), { target: { value: 'AWS' } });
    expect(screen.getAllByTestId('cert-card')).toHaveLength(1);
    expect(screen.getByText('Solutions Architect')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'zzz' } });
    expect(screen.getByText('No certifications match these filters.')).toBeInTheDocument();
  });

  it('hides and features a cert through PATCH', async () => {
    render(<CertificationsPage />);
    await screen.findByText('Solutions Architect');
    const card = within(cardFor('Solutions Architect'));
    await act(async () => {
      fireEvent.click(card.getByTitle('Hide from Certifications page'));
    });
    expect(sendJSON).toHaveBeenCalledWith('cms/certifications/saa', 'PATCH', { display: false });
    expect(await card.findByText('Hidden')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(card.getByTitle('Feature'));
    });
    expect(sendJSON).toHaveBeenCalledWith('cms/certifications/saa', 'PATCH', { featured: true });
  });

  it('deletes only after confirmation', async () => {
    render(<CertificationsPage />);
    await screen.findByText('Solutions Architect');
    fireEvent.click(within(cardFor('Solutions Architect')).getByTitle('Delete'));
    const dialog = within(screen.getByRole('alertdialog'));
    expect(sendJSON).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: 'Delete' }));
    });
    expect(sendJSON).toHaveBeenCalledWith('cms/certifications/saa', 'DELETE');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.queryByText('Solutions Architect')).not.toBeInTheDocument();
  });

  it('keeps the confirmation open when the delete is refused, so it can be retried', async () => {
    sendJSON.mockRejectedValueOnce(new Error('refused'));
    render(<CertificationsPage />);
    await screen.findByText('Solutions Architect');
    fireEvent.click(within(cardFor('Solutions Architect')).getByTitle('Delete'));
    const dialog = within(screen.getByRole('alertdialog'));
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: 'Delete' }));
    });
    expect(sendJSON).toHaveBeenCalledWith('cms/certifications/saa', 'DELETE');
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(screen.getAllByText('Solutions Architect').length).toBeGreaterThan(0);
  });

  it('opens the editor for a new cert and for an existing one', async () => {
    render(<CertificationsPage />);
    await screen.findByText('Azure Administrator');
    fireEvent.click(screen.getByRole('button', { name: /Add cert/ }));
    expect(screen.getByRole('heading', { name: 'Add certification' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(within(cardFor('Azure Administrator')).getByRole('button', { name: /Edit/ }));
    expect(screen.getByRole('heading', { name: 'Edit certification' })).toBeInTheDocument();
    expect(screen.getByDisplayValue('AZ-104')).toBeInTheDocument();
  });

  it('names the Issuer box in the editor by its own label, with the Catalog filter behind it', async () => {
    // Fails if: the editor's Issuer box shares an id with the Catalog's Issuer
    // filter again. A label names the first thing on the page with its id,
    // so the editor's label named the filter behind the dialog and the box
    // in front had no name (#1958).
    render(<CertificationsPage />);
    await screen.findByText('Azure Administrator');
    fireEvent.click(within(cardFor('Azure Administrator')).getByRole('button', { name: /Edit/ }));
    const editor = within(screen.getByRole('dialog'));
    expect(editor.getByRole('textbox', { name: /^Issuer/ })).toHaveValue('Microsoft');

    const ids = [...document.querySelectorAll('[id]')].map((node) => node.id);
    const twice = ids.filter((id, index) => ids.indexOf(id) !== index);
    expect(twice).toEqual([]);
  });
});

describe('a certification in the Pipeline (#1886)', () => {
  const PIECE = {
    id: 'piece-1',
    title: 'Example Certification study notes',
    contentStatus: 'drafting',
    originRef: { page: 'certifications', id: 'saa', part: null, label: 'Solutions Architect' },
  };

  it('opens the linked certification in its editor, with its pieces', async () => {
    searchParams = 'certification=saa';
    getJSON.mockImplementation(async (route) => {
      if (route === 'cms/certifications') return { items: ITEMS };
      if (route.startsWith('cms/content?')) return { success: true, items: [PIECE] };
      throw new Error(`unexpected route ${route}`);
    });
    render(<CertificationsPage />);
    expect(await screen.findByRole('heading', { name: 'Edit certification' })).toBeInTheDocument();
    expect(screen.getByLabelText('Name *')).toHaveValue('Solutions Architect');
    const pipeline = screen.getByTestId('record-pipeline');
    expect(await within(pipeline).findByText(PIECE.title)).toBeInTheDocument();
    expect(getJSON).toHaveBeenCalledWith(
      'cms/content?originPage=certifications&originId=saa&sort=updatedAt&limit=500'
    );
  });

  it('drops the parameter when the linked editor closes, and opens nothing for an unknown id', async () => {
    searchParams = 'certification=saa';
    const { unmount, rerender } = render(<CertificationsPage />);
    await screen.findByRole('heading', { name: 'Edit certification' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    const [update] = setSearchParams.mock.calls.at(-1);
    expect(update(new URLSearchParams('tab=catalog&certification=saa')).toString()).toBe(
      'tab=catalog'
    );
    // The same link works again once the parameter has been dropped.
    searchParams = '';
    rerender(<CertificationsPage />);
    searchParams = 'certification=saa';
    rerender(<CertificationsPage />);
    expect(await screen.findByRole('heading', { name: 'Edit certification' })).toBeTruthy();
    unmount();

    searchParams = 'certification=no-such-cert';
    render(<CertificationsPage />);
    await screen.findByText('Solutions Architect');
    expect(screen.queryByRole('heading', { name: 'Edit certification' })).toBeNull();
  });

  it('starts a draft from the editor, with the certification as its origin', async () => {
    postJSON.mockResolvedValue({ ok: true, draft: { id: 'draft-1' } });
    render(<CertificationsPage />);
    await screen.findByText('Solutions Architect');
    fireEvent.click(within(cardFor('Solutions Architect')).getByRole('button', { name: /Edit/ }));
    const pipeline = screen.getByTestId('record-pipeline');
    fireEvent.click(
      within(pipeline).getByRole('button', { name: 'Draft a piece for Solutions Architect' })
    );
    fireEvent.change(screen.getByLabelText('Working title'), {
      target: { value: 'Example Certification study notes' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create draft' }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith('cms/drafts', {
        fields: { title: 'Example Certification study notes', tags: [] },
        originRef: { page: 'certifications', id: 'saa' },
      })
    );
    expect(navigate).toHaveBeenCalledWith('/admin/drafts?draft=draft-1');
    // The hand-off's own submit did not save the certification.
    expect(sendJSON).not.toHaveBeenCalled();
  });

  it('shows no pipeline box while adding a new certification', async () => {
    render(<CertificationsPage />);
    await screen.findByText('Solutions Architect');
    fireEvent.click(screen.getByRole('button', { name: /Add cert/ }));
    expect(screen.getByRole('heading', { name: 'Add certification' })).toBeInTheDocument();
    expect(screen.queryByTestId('record-pipeline')).toBeNull();
  });
});

describe('the duty tabs', () => {
  it('Featured lists only featured certs', async () => {
    searchParams = 'tab=featured';
    render(<CertificationsPage />);
    await screen.findByText('Azure Administrator');
    expect(panel().getAllByTestId('cert-card')).toHaveLength(1);
  });

  it('Dates lists what has run out and what will, and opens an old Renewals link', async () => {
    searchParams = 'tab=renewals';
    render(<CertificationsPage />);
    // The page's own list has landed; exams and vouchers are not served by this fixture's server.
    expect(await panel().findByRole('button', { name: /Ran out/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(
      panel().getByRole('button', { name: /Runs out .*, no exam booked/ })
    ).toBeInTheDocument();
    expect(panel().getByText('Marked inactive')).toBeInTheDocument();
  });

  it('Settings shows image rules, verification sources and the hidden list', async () => {
    searchParams = 'tab=settings';
    render(<CertificationsPage />);
    // Was "Hidden from the About page" (#1951: three words at most).
    expect(
      await panel().findByRole('heading', { name: 'Hidden from About (1)' })
    ).toBeInTheDocument();
    expect(panel().getByText('Image rules')).toBeInTheDocument();
    expect(panel().getByText('No verify URL (3)')).toBeInTheDocument();
    expect(panel().getByText('Terraform Associate')).toBeInTheDocument();
  });

  it('Publishing shows the last publish and what changed since, and re-reads after a publish', async () => {
    searchParams = 'tab=publishing';
    postJSON.mockResolvedValue({ certifications: 2, speakerevents: 0, generatedAt: 'now' });
    const { rerender } = render(<CertificationsPage />);
    expect(await panel().findByText('Not yet public (1)')).toBeInTheDocument();
    // A certification that is in the collection opens its editor from its name.
    expect(panel().getByRole('link', { name: 'Solutions Architect · AWS' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/admin\/certifications\?tab=publishing&certification=.+/)
    );
    expect(fetchPublicSnapshot).toHaveBeenCalledWith('certifications', { fresh: false });

    // The button is the header's, not the tab's; the tab still re-reads.
    expect(
      panel().queryByRole('button', { name: /Publish snapshot|Update Cert Catalog/ })
    ).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Update cert catalog' }));
    });
    expect(postJSON).toHaveBeenCalledWith('publishSnapshot', {});
    await waitFor(() =>
      expect(fetchPublicSnapshot).toHaveBeenLastCalledWith('certifications', { fresh: true })
    );
    expect(fetchPublicSnapshot).toHaveBeenCalledTimes(2);

    // Leave and come back (the URL write landed, as the router would): one
    // read, fresh — not a cached read plus a refresh.
    fetchPublicSnapshot.mockClear();
    searchParams = 'tab=catalog';
    rerender(<CertificationsPage />);
    expect(selectedTab()).toBe('Catalog');
    searchParams = 'tab=publishing';
    rerender(<CertificationsPage />);
    await waitFor(() => expect(fetchPublicSnapshot).toHaveBeenCalledTimes(1));
    expect(fetchPublicSnapshot).toHaveBeenLastCalledWith('certifications', { fresh: true });
  });
});

describe('each tab fails on its own', () => {
  it('a refused list is an error on Catalog with Try again, and the tab bar stays', async () => {
    getJSON.mockRejectedValueOnce(new Error('list refused'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<CertificationsPage />);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('list refused');
    expect(screen.getByRole('tablist', { name: 'Certifications' })).toBeInTheDocument();
    expect(screen.getByText('Database not connected')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(within(alert).getByRole('button', { name: /Try again/ }));
    });
    expect(await screen.findByText('Azure Administrator')).toBeInTheDocument();
    expect(fetchPublicSnapshot).not.toHaveBeenCalled();
  });

  it('a refused list leaves Publishing showing the snapshot', async () => {
    searchParams = 'tab=publishing';
    getJSON.mockRejectedValue(new Error('list refused'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<CertificationsPage />);
    expect(
      await panel().findByText('Certifications on the Certifications page')
    ).toBeInTheDocument();
    expect(panel().getByText('1')).toBeInTheDocument();
    expect((await panel().findByRole('alert')).textContent).toContain('list refused');
  });

  it('a refused snapshot is an error on Publishing only', async () => {
    searchParams = 'tab=publishing';
    fetchPublicSnapshot.mockRejectedValue(new Error('snapshot refused'));
    const { unmount } = render(<CertificationsPage />);
    expect((await panel().findByRole('alert')).textContent).toContain('snapshot refused');
    // The changes card names the failure and can retry, instead of a generic line.
    expect(
      panel().getByText(/Can.t compare until the public page is read: snapshot refused/)
    ).toBeInTheDocument();
    expect(panel().queryByText('The public page has not been read yet.')).not.toBeInTheDocument();
    fetchPublicSnapshot.mockResolvedValue(SNAPSHOT);
    const retries = panel().getAllByRole('button', { name: /Try again/ });
    expect(retries).toHaveLength(2);
    await act(async () => {
      fireEvent.click(retries[1]);
    });
    expect(
      await panel().findByText('Certifications on the Certifications page')
    ).toBeInTheDocument();
    unmount();

    searchParams = 'tab=catalog';
    render(<CertificationsPage />);
    expect(await screen.findByText('Azure Administrator')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
