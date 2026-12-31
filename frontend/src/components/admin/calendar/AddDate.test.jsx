/** Adding a date: the owner's exams and vouchers go to the Cert tracker, a talk to its own page. */
import React from 'react';
import { expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { AdminRoleProvider } from '@/hooks/useAdminRole';
import AddDate, { NEW_TALK_HREF } from './AddDate';

const linksFor = (role) => {
  render(
    <AdminRoleProvider value={role}>
      <MemoryRouter>
        <AddDate />
      </MemoryRouter>
    </AdminRoleProvider>
  );
  return screen.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]);
};

it('sends the owner to the Cert tracker, or to the talk form', () => {
  expect(linksFor('super_admin')).toEqual([
    ['Add an exam or voucher', '/admin/cert-tracker'],
    ['Add a talk', NEW_TALK_HREF],
  ]);
});

it('offers another role the talk only', () => {
  expect(linksFor('editor')).toEqual([['Add a talk', NEW_TALK_HREF]]);
});
