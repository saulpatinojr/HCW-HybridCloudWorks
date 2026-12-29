/** Add a date: an exam or a voucher right here, a talk on its own page, and only the talk to others. */
import React from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { AdminRoleProvider } from '@/hooks/useAdminRole';
import AddDate, { NEW_TALK_HREF } from './AddDate';

const getJSON = vi.fn();
const postJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: (...args) => postJSON(...args),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

beforeEach(() => {
  postJSON.mockReset().mockResolvedValue({ item: {} });
  getJSON
    .mockReset()
    .mockImplementation(async (route) =>
      route === 'cms/certifications'
        ? { items: [{ id: 'c1', name: 'Example certification' }] }
        : { exams: [], vouchers: [] }
    );
});

const renderButton = (role = 'super_admin') => {
  const onSaved = vi.fn();
  render(
    <AdminRoleProvider value={role}>
      <MemoryRouter>
        <AddDate enabled onSaved={onSaved} />
      </MemoryRouter>
    </AdminRoleProvider>
  );
  return onSaved;
};

it('saves a voucher and says so', async () => {
  const onSaved = renderButton();
  fireEvent.click(screen.getByRole('button', { name: 'Add a date' }));
  const dialog = () => within(screen.getByRole('dialog'));
  expect(
    await dialog().findByRole('option', { name: 'Example certification' })
  ).toBeInTheDocument();
  expect(dialog().getByRole('link', { name: 'Talk' })).toHaveAttribute('href', NEW_TALK_HREF);
  fireEvent.click(dialog().getByRole('button', { name: 'Voucher' }));
  fireEvent.change(dialog().getByLabelText('Voucher'), { target: { value: 'Conference voucher' } });
  fireEvent.change(dialog().getByLabelText('Last day it’s good'), {
    target: { value: '2027-02-28' },
  });
  fireEvent.change(dialog().getByLabelText('Where its code is'), {
    target: { value: 'Work mail' },
  });
  fireEvent.click(dialog().getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(postJSON).toHaveBeenCalledWith('cms/cert-plans/vouchers', {
    fields: expect.objectContaining({
      name: 'Conference voucher',
      expiresOn: '2027-02-28',
      codeAt: 'Work mail',
      used: false,
    }),
  });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('goes to the talk form for another role, and on a server from before exams', async () => {
  renderButton('editor');
  expect(screen.getByRole('link', { name: 'Add a talk' })).toHaveAttribute('href', NEW_TALK_HREF);
  expect(getJSON).not.toHaveBeenCalled();
});

it('goes to the talk form while the server has no place for an exam', async () => {
  getJSON.mockRejectedValue(Object.assign(new Error('Not found'), { status: 404 }));
  renderButton();
  expect(await screen.findByRole('link', { name: 'Add a talk' })).toBeInTheDocument();
});
