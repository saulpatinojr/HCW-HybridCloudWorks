/**
 * /admin/cert-tracker (#2436, T3): hidden below the owner's role, opens one
 * record from `?tracker=`, the tabs, making a record, a 409 from another tab
 * shows the reload sentence, a voucher-shaped refusal shows the server's
 * sentence, and the states before the server deploy and the Terraform
 * apply. Every value is made up.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CertTrackerPage from './CertTrackerPage';
import { AdminRoleProvider } from '@/hooks/useAdminRole';

const getJSON = vi.fn();
const postJSON = vi.fn();
const sendJSON = vi.fn();

vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: (...args) => postJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
}));

const refusal = (status, code, message) => Object.assign(new Error(message), { status, code });

const ID = 'cert_tracker_00000000-0000-4000-8000-000000000001';
const ID2 = 'cert_tracker_00000000-0000-4000-8000-000000000002';

const summary = (over = {}) => ({
  id: ID,
  etag: '"e1"',
  kind: 'earn',
  name: 'Example Cloud Associate',
  vendor: 'Example Vendor',
  examCode: 'EX-100',
  status: 'studying',
  vouchers: [],
  dates: { courseAccessExpiry: null, examDate: null },
  nearestDeadline: { kind: 'bookingDeadline', label: 'Book by', date: '2026-03-05', daysLeft: 4 },
  version: 2,
  updatedAt: '2026-02-01T00:00:00.000Z',
  ...over,
});

const item = (over = {}) => ({
  ...summary(),
  notionUrl: '',
  attempts: [],
  study: { targetDate: null, lastStudiedAt: null, domains: [], resources: [], sparks: [] },
  contentHooks: null,
  ambassadorProgramId: null,
  certificationId: null,
  previousId: null,
  transition: null,
  notes: '',
  changeLog: [{ version: 1, at: '2026-01-01T00:00:00.000Z', fields: ['created'] }],
  certification: null,
  ...over,
});

const LIST = {
  ok: true,
  today: '2026-03-01',
  items: [
    summary(),
    summary({
      id: ID2,
      name: 'Example Passed Cert',
      status: 'passed',
      nearestDeadline: null,
      certificationId: 'cert-example',
    }),
  ],
  continuationToken: null,
};

function Where() {
  const location = useLocation();
  return <output data-testid="where">{location.search}</output>;
}

function renderPage({ role = 'super_admin', at = '/admin/cert-tracker' } = {}) {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <AdminRoleProvider value={role}>
        <Routes>
          <Route
            path="/admin/cert-tracker"
            element={
              <>
                <CertTrackerPage />
                <Where />
              </>
            }
          />
        </Routes>
      </AdminRoleProvider>
    </MemoryRouter>
  );
}

beforeEach(() => {
  getJSON.mockReset();
  postJSON.mockReset();
  sendJSON.mockReset();
  getJSON.mockImplementation((route) => {
    if (route.startsWith('cms/cert-tracker?')) return Promise.resolve(LIST);
    if (route === `cms/cert-tracker/${ID}`) return Promise.resolve({ ok: true, item: item() });
    return Promise.reject(refusal(404, 'NOT_FOUND', 'Not found.'));
  });
});

describe('CertTrackerPage', () => {
  it('is hidden below the owner role and asks the server nothing', () => {
    renderPage({ role: 'publisher' });
    expect(screen.getByText("The Cert tracker is the owner's alone")).toBeInTheDocument();
    expect(getJSON).not.toHaveBeenCalled();
  });

  it('lists the Queue, nearest deadline first, with the deadline in words', async () => {
    renderPage();
    const queue = await screen.findByRole('list', { name: 'Queue' });
    expect(within(queue).getByText('Example Cloud Associate')).toBeInTheDocument();
    expect(within(queue).getByText(/Book by 2026-03-05 \(in 4 days\)/)).toBeInTheDocument();
    expect(within(queue).getByText(/Urgent:/)).toBeInTheDocument();
    // A passed record is not in the Queue.
    expect(within(queue).queryByText('Example Passed Cert')).toBeNull();
    expect(getJSON).toHaveBeenCalledWith('cms/cert-tracker?limit=200');
  });

  it('says when a voucher still marked live has expired', async () => {
    const lapsed = summary({
      nearestDeadline: null,
      vouchers: [{ id: 'v1', status: 'live', expires: '2026-02-20', source: { kind: 'other' } }],
    });
    getJSON.mockResolvedValue({ ...LIST, items: [lapsed] });
    renderPage();
    expect(await screen.findByText(/A voucher expired 2026-02-20/)).toBeInTheDocument();
  });

  it('opens one record from ?tracker=', async () => {
    renderPage({ at: `/admin/cert-tracker?tracker=${ID}` });
    expect(
      await screen.findByRole('article', { name: 'Example Cloud Associate' })
    ).toBeInTheDocument();
    expect(getJSON).toHaveBeenCalledWith(`cms/cert-tracker/${ID}`);
  });

  it('puts the opened record in the address, so a reload opens it again', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Example Cloud Associate/ }));
    await screen.findByRole('article', { name: 'Example Cloud Associate' });
    expect(screen.getByTestId('where').textContent).toContain(`tracker=${ID}`);
  });

  it('shows the Passed tab from ?tab=passed', async () => {
    renderPage({ at: '/admin/cert-tracker?tab=passed' });
    const passed = await screen.findByRole('list', { name: 'Passed' });
    expect(within(passed).getByText('Example Passed Cert')).toBeInTheDocument();
  });

  it('gives a passed row its renewal day, its entry on Certifications and its renewal record', async () => {
    const [, row] = LIST.items;
    const answer = (more) => ({
      ...LIST,
      items: [row, summary({ id: 'cert_tracker_next', kind: 'renewal', previousId: ID2 })].map(
        (one) => (one === row ? { ...row, ...more } : one)
      ),
    });
    getJSON.mockResolvedValue(answer({ renewalDate: '2027-02-10' }));
    const { unmount } = renderPage({ at: '/admin/cert-tracker?tab=passed' });
    const passed = await screen.findByRole('list', { name: 'Passed' });
    expect(within(passed).getByText('Renewal due 2027-02-10')).toBeInTheDocument();
    expect(within(passed).getByRole('link', { name: /^On Certifications/ })).toHaveAttribute(
      'href',
      '/admin/certifications?certification=cert-example'
    );
    expect(within(passed).getByRole('link', { name: /^Its renewal record/ })).toHaveAttribute(
      'href',
      '/admin/cert-tracker?tracker=cert_tracker_next'
    );
    unmount();

    // A server from before the row carried the day: the row says where renewals are kept.
    getJSON.mockResolvedValue(answer({}));
    renderPage({ at: '/admin/cert-tracker?tab=passed' });
    expect(
      await screen.findByText('Renewals are kept on the Certifications page.')
    ).toBeInTheDocument();
  });

  it('opens a record at the voucher its row on the Vouchers tab is about', async () => {
    const vouchers = [1, 2].map((n) => ({
      id: `v_${n}`,
      label: `Example ${n}`,
      status: 'live',
      obtainedVia: 'voucher',
      source: { kind: 'other', hint: 'Example hint' },
      expires: `2026-04-0${n}`,
    }));
    getJSON.mockImplementation((route) => {
      if (route.startsWith('cms/cert-tracker?'))
        return Promise.resolve({ ...LIST, items: [summary({ vouchers })] });
      if (route === `cms/cert-tracker/${ID}`)
        return Promise.resolve({ ok: true, item: item({ vouchers }) });
      return Promise.reject(refusal(404, 'NOT_FOUND', 'Not found.'));
    });
    renderPage({ at: '/admin/cert-tracker?tab=vouchers' });
    fireEvent.click(await screen.findByRole('button', { name: /Example 2/ }));
    const record = await screen.findByRole('article', { name: 'Example Cloud Associate' });
    const box = within(record)
      .getByText(/Voucher 2: Example 2/)
      .closest('li');
    await waitFor(() => expect(box).toHaveFocus());
  });

  it('marks a booked record as passed from the record, and reads the list again', async () => {
    const booked = item({ status: 'scheduled', dates: { examDate: '2026-02-28' } });
    getJSON.mockImplementation((route) => {
      if (route.startsWith('cms/cert-tracker?')) return Promise.resolve(LIST);
      if (route === `cms/cert-tracker/${ID}`) return Promise.resolve({ ok: true, item: booked });
      return Promise.reject(refusal(404, 'NOT_FOUND', 'Not found.'));
    });
    postJSON.mockResolvedValue({
      ok: true,
      item: { ...booked, status: 'passed', transition: { certificationAction: 'created' } },
    });
    renderPage({ at: `/admin/cert-tracker?tracker=${ID}` });
    fireEvent.click(await screen.findByRole('button', { name: 'Mark as passed' }));
    const dialog = await screen.findByRole('dialog', { name: /^Mark as passed/ });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark as passed' }));
    expect(await screen.findByRole('dialog', { name: /^Passed/ })).toBeInTheDocument();
    expect(postJSON).toHaveBeenCalledWith(
      `cms/cert-tracker/${ID}/pass`,
      expect.objectContaining({ etag: '"e1"', examDate: '2026-02-28' })
    );
    const reads = () =>
      getJSON.mock.calls.filter(([route]) => route.startsWith('cms/cert-tracker?'));
    await waitFor(() => expect(reads()).toHaveLength(2));
  });

  it('an older server without the pass route leaves the page usable', async () => {
    getJSON.mockImplementation((route) =>
      route === `cms/cert-tracker/${ID}`
        ? Promise.resolve({ ok: true, item: item({ status: 'scheduled' }) })
        : Promise.resolve(LIST)
    );
    postJSON.mockRejectedValue(refusal(404, undefined, 'Not Found'));
    renderPage({ at: `/admin/cert-tracker?tracker=${ID}` });
    fireEvent.click(await screen.findByRole('button', { name: 'Record a fail' }));
    const dialog = await screen.findByRole('dialog', { name: /^Record a fail/ });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record a fail' }));
    expect(await screen.findByText(/works after the next server deploy/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('The server for this Page is not deployed yet')).toBeNull();
    expect(screen.getByRole('article', { name: 'Example Cloud Associate' })).toBeInTheDocument();
  });

  it('makes a record and opens it', async () => {
    postJSON.mockResolvedValue({ ok: true, item: item({ id: ID2, name: 'Example New Cert' }) });
    renderPage();
    await screen.findByRole('list', { name: 'Queue' });
    fireEvent.click(screen.getByRole('button', { name: /New record/ }));
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Example New Cert' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith(
        'cms/cert-tracker',
        expect.objectContaining({
          fields: expect.objectContaining({ name: 'Example New Cert', status: 'holding' }),
        })
      )
    );
    expect(await screen.findByRole('article', { name: 'Example New Cert' })).toBeInTheDocument();
    // The router moves the address a moment after the record shows, so wait for it.
    await waitFor(() =>
      expect(screen.getByTestId('where').textContent).toContain(`tracker=${ID2}`)
    );
  });

  it("shows the server's sentence when it refuses a code-shaped hint, and keeps the form", async () => {
    sendJSON.mockRejectedValue(
      refusal(
        400,
        'INVALID',
        'Voucher 1 hint looks like a voucher code. Codes stay in the email or portal; write where to find it instead.'
      )
    );
    renderPage({ at: `/admin/cert-tracker?tracker=${ID}` });
    await screen.findByRole('article', { name: 'Example Cloud Associate' });
    fireEvent.click(screen.getByRole('button', { name: /Edit/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/looks like a voucher code/)).toBeInTheDocument();
    expect(screen.getByRole('form', { name: 'Edit record' })).toBeInTheDocument();
    expect(sendJSON).toHaveBeenCalledWith(
      `cms/cert-tracker/${ID}`,
      'PUT',
      expect.objectContaining({ etag: '"e1"' })
    );
  });

  it('shows the reload sentence on a 409 from another tab', async () => {
    sendJSON.mockRejectedValue(
      refusal(
        409,
        'CONFLICT',
        'This record was changed somewhere else since the page read it, so nothing was saved.'
      )
    );
    renderPage({ at: `/admin/cert-tracker?tracker=${ID}` });
    await screen.findByRole('article', { name: 'Example Cloud Associate' });
    fireEvent.click(screen.getByRole('button', { name: /Edit/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/changed somewhere else/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload latest' })).toBeInTheDocument();
  });

  it('says the server is not deployed yet when the route is missing', async () => {
    getJSON.mockRejectedValue(refusal(404, undefined, 'Not Found'));
    renderPage();
    expect(
      await screen.findByText('The server for this Page is not deployed yet')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /New record/ })).toBeDisabled();
  });

  it('says the storage is not there before the Terraform apply', async () => {
    getJSON.mockRejectedValue(refusal(503, 'NOT_PROVISIONED', 'Not set up yet.'));
    renderPage();
    expect(await screen.findByText('The Cert tracker has no storage yet')).toBeInTheDocument();
  });

  it('records a portal check from its tab', async () => {
    const withCheck = summary({
      vouchers: [
        {
          id: 'v_00000000-0000-4000-8000-000000000001',
          label: 'Example pre-approval',
          status: 'live',
          obtainedVia: 'portal-preapproval',
          source: {
            kind: 'vendor-portal',
            portal: 'Example portal',
            portalUrl: '',
            mailbox: '',
            folder: '',
            hint: '',
          },
          portalCheckDate: '2026-02-28',
          portalCheckedAt: null,
        },
      ],
    });
    getJSON.mockImplementation((route) =>
      route.startsWith('cms/cert-tracker?')
        ? Promise.resolve({ ...LIST, items: [withCheck] })
        : Promise.reject(refusal(404, 'NOT_FOUND', 'Not found.'))
    );
    postJSON.mockResolvedValue({ ok: true, portalChecksDue: 0, item: item() });
    renderPage({ at: '/admin/cert-tracker?tab=portal-checks' });
    fireEvent.click(await screen.findByRole('button', { name: /Checked today/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith(
        `cms/cert-tracker/${ID}/vouchers/v_00000000-0000-4000-8000-000000000001/checked`,
        {}
      )
    );
  });

  it('saves to the record the form was opened on, under the etag it was opened with (review fix)', async () => {
    const checked = item({ etag: '"e2"' });
    const withCheck = summary({
      vouchers: [
        {
          id: 'v_00000000-0000-4000-8000-000000000001',
          label: 'Example pre-approval',
          status: 'live',
          obtainedVia: 'portal-preapproval',
          source: {
            kind: 'vendor-portal',
            portal: 'Example portal',
            portalUrl: '',
            mailbox: '',
            folder: '',
            hint: '',
          },
          portalCheckDate: '2026-02-28',
          portalCheckedAt: null,
        },
      ],
    });
    getJSON.mockImplementation((route) => {
      if (route.startsWith('cms/cert-tracker?'))
        return Promise.resolve({ ...LIST, items: [withCheck] });
      if (route === `cms/cert-tracker/${ID}`)
        return Promise.resolve({ ok: true, item: item({ vouchers: withCheck.vouchers }) });
      return Promise.reject(refusal(404, 'NOT_FOUND', 'Not found.'));
    });
    postJSON.mockResolvedValue({ ok: true, portalChecksDue: 0, item: checked });
    sendJSON.mockRejectedValue(refusal(409, 'CONFLICT', 'This record was changed somewhere else.'));
    renderPage({ at: `/admin/cert-tracker?tab=portal-checks&tracker=${ID}` });
    await screen.findByRole('article', { name: 'Example Cloud Associate' });
    fireEvent.click(screen.getByRole('button', { name: /Edit/ }));
    // Checked today moves the etag on while the form is open.
    fireEvent.click(screen.getByRole('button', { name: /Checked today/ }));
    await waitFor(() => expect(postJSON).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(sendJSON).toHaveBeenCalledWith(
        `cms/cert-tracker/${ID}`,
        'PUT',
        expect.objectContaining({ etag: '"e1"' })
      )
    );
    expect(await screen.findByRole('button', { name: 'Reload latest' })).toBeInTheDocument();
  });
});
