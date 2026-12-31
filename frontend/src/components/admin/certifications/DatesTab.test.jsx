/**
 * The Dates tab. What must hold: a certification's exam and voucher stand
 * beside it; a voucher says where its code is; a save sends what
 * the form holds and reads the list again; a link from the Calendar opens its
 * own row; and an older server leaves the certifications on the page and says
 * what waits.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { runAxe } from '@/test-utils/axe';
import { AdminRoleProvider } from '@/hooks/useAdminRole';
import DatesTab from './DatesTab';
import { SERVER_WAITS } from '@/components/admin/cert-plans/usePlans';

const getJSON = vi.fn();
const postJSON = vi.fn();
const sendJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: (...args) => postJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

const NOW = Date.parse('2027-02-09T18:00:00.000Z');
const CERTS = {
  loaded: true,
  items: [
    { _docId: 'net', name: 'Network Engineer', expDate: '2027-03-20', display: true },
    { _docId: 'gcp', name: 'Cloud Architect', expDate: '2027-02-20', display: true },
  ],
};
const EXAM = {
  id: 'cert_exam_1',
  name: 'Network Engineer',
  certificationId: 'net',
  date: '2027-02-11',
  startTime: '09:00',
  endTime: '11:00',
  timeZone: 'America/Chicago',
  place: 'Online',
  voucherId: 'cert_voucher_1',
  status: 'booked',
  notes: '',
  etag: '"1"',
};
const VOUCHER = {
  id: 'cert_voucher_1',
  name: 'Conference voucher',
  certificationId: '',
  covers: 'The full price',
  expiresOn: '2027-02-28',
  used: false,
  notes: '',
  codeAt: 'Work mail, the Vouchers folder',
  etag: '"2"',
};

beforeEach(() => {
  getJSON.mockReset().mockImplementation(async () => ({ exams: [EXAM], vouchers: [VOUCHER] }));
  postJSON.mockReset().mockResolvedValue({ item: {} });
  sendJSON.mockReset().mockResolvedValue({ item: {} });
});

const renderTab = ({ at = '/', role = 'super_admin' } = {}) =>
  render(
    <AdminRoleProvider value={role}>
      <MemoryRouter initialEntries={[at]}>
        <DatesTab certs={CERTS} nowMs={NOW} actions={{ onEdit: vi.fn() }} />
      </MemoryRouter>
    </AdminRoleProvider>
  );
const card = (name) => within(screen.getByRole('region', { name }));

it('says an exam was moved to the Cert tracker, and opens it there', async () => {
  const id = 'cert_tracker_00000000-0000-4000-8000-000000000001';
  getJSON.mockResolvedValue({ exams: [{ ...EXAM, trackerId: id }], vouchers: [] });
  renderTab();
  fireEvent.click(await screen.findByRole('button', { name: /Network Engineer.*Exam on/ }));
  expect(card('Exam').getByText(/The Cert tracker keeps this exam now/)).toBeInTheDocument();
  expect(card('Exam').getByRole('link', { name: 'Open it on the Cert tracker' })).toHaveAttribute(
    'href',
    `/admin/cert-tracker?tracker=${id}`
  );
});

it('shows the picked certification’s exam, voucher and last day, and axe finds nothing', async () => {
  const { container } = renderTab();
  fireEvent.click(
    await screen.findByRole('button', { name: /Network Engineer.*Exam on February 11/ })
  );
  expect(card('Exam').getByText('9:00 AM to 11:00 AM Central')).toBeInTheDocument();
  expect(card('Exam').getByText('Conference voucher')).toBeInTheDocument();
  expect(card('Voucher').getByText('Good until February 28, 2027')).toBeInTheDocument();
  expect(card('Certification').getByText('Runs out March 20, 2027')).toBeInTheDocument();
  expect(await runAxe(container)).toHaveNoViolations();
});

it('opens the row a Calendar link names, and says where a voucher’s code is', async () => {
  renderTab({ at: `/?plan=${VOUCHER.id}` });
  expect(await screen.findByText('Work mail, the Vouchers folder')).toBeInTheDocument();
  expect(getJSON.mock.calls.map(([route]) => route)).toEqual(['cms/cert-plans']);
});

it('adds the exam of the certification that is open, and reads the dates again', async () => {
  renderTab();
  await screen.findByRole('region', { name: 'Exam' });
  fireEvent.click(screen.getByRole('button', { name: /Cloud Architect/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Add the exam date' }));
  const form = within(await screen.findByRole('dialog'));
  expect(form.getByLabelText('Exam')).toHaveValue('Cloud Architect');
  fireEvent.click(form.getByRole('button', { name: 'Save' }));
  expect(form.getByRole('alert')).toHaveTextContent('Pick the day of the exam.');
  expect(postJSON).not.toHaveBeenCalled();
  fireEvent.change(form.getByLabelText('Date'), { target: { value: '2027-02-18' } });
  fireEvent.change(form.getByLabelText('Starts'), { target: { value: '13:00' } });
  fireEvent.click(form.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(postJSON).toHaveBeenCalledWith('cms/cert-plans/exams', {
    fields: expect.objectContaining({
      certificationId: 'gcp',
      name: 'Cloud Architect',
      date: '2027-02-18',
      startTime: '13:00',
      timeZone: 'America/Chicago',
    }),
  });
  await waitFor(() => expect(getJSON).toHaveBeenCalledTimes(2));
});

it('changes a voucher at the version it was opened at, and says a refusal in the form', async () => {
  sendJSON.mockRejectedValueOnce(new Error('Someone changed this first.'));
  renderTab({ at: `/?plan=${VOUCHER.id}` });
  const change = await waitFor(() => card('Voucher').getByRole('button', { name: 'Change' }));
  fireEvent.click(change);
  const form = within(await screen.findByRole('dialog'));
  expect(form.getByLabelText('Where its code is')).toHaveValue(VOUCHER.codeAt);
  fireEvent.click(form.getByLabelText('I’ve used it'));
  fireEvent.click(form.getByRole('button', { name: 'Save' }));
  expect(await form.findByRole('alert')).toHaveTextContent('Someone changed this first.');
  const [[route, method, body]] = sendJSON.mock.calls;
  expect([route, method, body.etag]).toEqual([
    'cms/cert-plans/vouchers/cert_voucher_1',
    'PUT',
    '"2"',
  ]);
  expect(body.fields).toMatchObject({ used: true, name: 'Conference voucher' });
});

describe('with less than everything', () => {
  it('keeps the certifications, and says what waits, on a server from before this page', async () => {
    getJSON.mockRejectedValue(Object.assign(new Error('Not found'), { status: 404 }));
    renderTab();
    expect(await screen.findByText(SERVER_WAITS)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cloud Architect/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add/ })).not.toBeInTheDocument();
  });

  it('asks for no exam or voucher for another role', async () => {
    renderTab({ role: 'editor' });
    expect(await screen.findByRole('button', { name: /Cloud Architect/ })).toBeInTheDocument();
    expect(getJSON).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Voucher' })).not.toBeInTheDocument();
  });
});
