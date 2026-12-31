/**
 * The Renewals tab. What must hold: it shows what runs out; the owner's older
 * exams and vouchers are listed, read only, until the Cert tracker has them,
 * and never hidden by a server that cannot move them yet; and nobody else is
 * shown them.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { runAxe } from '@/test-utils/axe';
import { AdminRoleProvider } from '@/hooks/useAdminRole';
import RenewalsTab from './RenewalsTab';

const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: (...args) => getJSON(...args) }));

const NOW = Date.parse('2027-02-09T18:00:00.000Z');
const CERTS = {
  loaded: true,
  items: [
    { _docId: 'one', name: 'Example Network Engineer', expDate: '2027-03-20', display: true },
    { _docId: 'two', name: 'Example Architect', expDate: '2027-02-20', display: true },
  ],
};
const EXAM = {
  id: 'cert_exam_1',
  name: 'Example exam',
  date: '2027-02-11',
  startTime: '09:00',
  endTime: '11:00',
  timeZone: 'America/Chicago',
  place: 'Online',
  status: 'booked',
  trackerId: null,
};
const VOUCHER = {
  id: 'cert_voucher_1',
  name: 'Conference voucher',
  covers: 'The full price',
  expiresOn: '2027-02-28',
  used: false,
  codeAt: 'Work mail, the Vouchers folder',
};
const MOVED = 'cert_tracker_00000000-0000-4000-8000-000000000001';

beforeEach(() => {
  getJSON.mockReset().mockResolvedValue({ exams: [], vouchers: [] });
});

const renderTab = ({ at = '/', role = 'super_admin' } = {}) =>
  render(
    <AdminRoleProvider value={role}>
      <MemoryRouter initialEntries={[at]}>
        <RenewalsTab certs={CERTS} nowMs={NOW} actions={{ onEdit: vi.fn() }} />
      </MemoryRouter>
    </AdminRoleProvider>
  );
const NAME = 'Not in the Cert tracker yet';

it('shows what runs out, soonest first, and opens the one a link names', () => {
  renderTab({ at: '/?certification=one' });
  const rows = screen.getAllByRole('button', { name: /Runs out/ });
  expect(rows.map((row) => row.textContent)).toEqual([
    'Example ArchitectRuns out February 20, 2027',
    'Example Network EngineerRuns out March 20, 2027',
  ]);
  expect(rows[1]).toHaveAttribute('aria-pressed', 'true');
});

describe('the older exams and vouchers', () => {
  it('are listed with all they have, nothing to change, and the way to the tracker', async () => {
    getJSON.mockResolvedValue({ exams: [EXAM], vouchers: [{ ...VOUCHER, trackerId: null }] });
    const { container } = renderTab();
    const list = within(await screen.findByRole('region', { name: NAME }));
    expect(list.getByText('9:00 AM to 11:00 AM Central')).toBeInTheDocument();
    expect(list.getByText('Work mail, the Vouchers folder')).toBeInTheDocument();
    expect(list.queryByText(/next server deploy/)).not.toBeInTheDocument();
    expect(list.queryByRole('button')).not.toBeInTheDocument();
    expect(list.getByRole('link', { name: 'Open the Cert tracker' })).toHaveAttribute(
      'href',
      '/admin/cert-tracker'
    );
    expect(await runAxe(container)).toHaveNoViolations();
  });

  it('keeps showing every voucher on a server that cannot move one yet, and says so', async () => {
    getJSON.mockResolvedValue({ exams: [{ ...EXAM, trackerId: MOVED }], vouchers: [VOUCHER] });
    renderTab();
    const list = within(await screen.findByRole('region', { name: NAME }));
    expect(list.getByText('Conference voucher')).toBeInTheDocument();
    expect(list.queryByText('Example exam')).not.toBeInTheDocument();
    expect(list.getByText(/after the next server deploy/)).toBeInTheDocument();
  });

  it('are gone once the tracker has them all, and a failed read is said, not shown as none', async () => {
    getJSON.mockResolvedValueOnce({
      exams: [{ ...EXAM, trackerId: MOVED }],
      vouchers: [{ ...VOUCHER, trackerId: MOVED }],
    });
    const { unmount } = renderTab();
    await waitFor(() => expect(getJSON).toHaveBeenCalledWith('cms/cert-plans'));
    expect(screen.queryByRole('region', { name: NAME })).not.toBeInTheDocument();
    unmount();
    getJSON.mockRejectedValue(new Error('Try again.'));
    renderTab();
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be read: Try again.');
  });

  it('are not asked for by another role', () => {
    renderTab({ role: 'editor' });
    expect(getJSON).not.toHaveBeenCalled();
  });
});
