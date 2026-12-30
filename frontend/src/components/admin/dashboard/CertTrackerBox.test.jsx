/**
 * The Cert tracker's Dashboard box (#2436, T3c): the owner sees it, an
 * editor does not and asks nothing, the portal checks line, and a server
 * without the route leaves the Dashboard as it was. Every value is made up.
 */
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CertTrackerBox, { boxModel } from './CertTrackerBox';

const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: (...args) => getJSON(...args) }));

const refusal = (status, code) => Object.assign(new Error('x'), { status, code });

const deadline = (over = {}) => ({
  recordId: 'cert_tracker_1',
  name: 'Example Cloud Associate',
  kind: 'bookingDeadline',
  label: 'Book by',
  date: '2026-03-05',
  daysLeft: 4,
  voucherId: 'v_1',
  ...over,
});

const ANSWER = {
  ok: true,
  today: '2026-03-01',
  deadlines: [
    deadline(),
    deadline({
      recordId: 'cert_tracker_2',
      name: 'Example Two',
      kind: 'examDate',
      label: 'Exam',
      date: '2026-03-20',
      daysLeft: 19,
    }),
    deadline({
      recordId: 'cert_tracker_3',
      name: 'Example Three',
      kind: 'eligibilityExpiry',
      label: 'Voucher expires',
      date: '2026-03-25',
      daysLeft: 24,
    }),
    deadline({
      recordId: 'cert_tracker_4',
      name: 'Example Four',
      kind: 'courseAccessExpiry',
      label: 'Course access ends',
      date: '2026-06-01',
      daysLeft: 92,
    }),
  ],
  total: 4,
  insideWarning: 2,
  portalChecksDue: 2,
};

const renderBox = (role) =>
  render(
    <MemoryRouter>
      <CertTrackerBox role={role} enabled />
    </MemoryRouter>
  );

beforeEach(() => {
  getJSON.mockReset();
});

describe('CertTrackerBox', () => {
  it('shows the owner the next three deadlines, each linking to its record', async () => {
    getJSON.mockResolvedValue(ANSWER);
    renderBox('super_admin');
    const first = await screen.findByRole('link', { name: /Book by · Example Cloud Associate/ });
    expect(first).toHaveAttribute('href', '/admin/cert-tracker?tracker=cert_tracker_1');
    expect(first).toHaveTextContent('Urgent:');
    expect(screen.getByRole('link', { name: /Voucher expires · Example Three/ })).toHaveTextContent(
      'Soon:'
    );
    expect(screen.queryByText(/Example Four/)).toBeNull();
    expect(screen.getByRole('link', { name: '1 more on the Cert tracker' })).toBeInTheDocument();
    expect(getJSON).toHaveBeenCalledWith('cms/cert-tracker/deadlines');
  });

  it('counts due portal checks on a line of their own, linking to that tab', async () => {
    getJSON.mockResolvedValue(ANSWER);
    renderBox('super_admin');
    const line = await screen.findByRole('link', { name: 'Portal checks due: 2' });
    expect(line).toHaveAttribute('href', '/admin/cert-tracker?tab=portal-checks');
  });

  it('is not drawn for an editor, which asks the server nothing', () => {
    const { container } = renderBox('editor');
    expect(container).toBeEmptyDOMElement();
    expect(getJSON).not.toHaveBeenCalled();
  });

  it('draws nothing when the server does not have the route yet', async () => {
    getJSON.mockRejectedValue(refusal(404, undefined));
    const { container } = renderBox('super_admin');
    await waitFor(() => expect(getJSON).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('draws nothing before the storage exists', async () => {
    getJSON.mockRejectedValue(refusal(503, 'NOT_PROVISIONED'));
    const { container } = renderBox('super_admin');
    await waitFor(() => expect(getJSON).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('says so in one quiet line when the read fails for another reason', async () => {
    getJSON.mockRejectedValue(refusal(500, 'INTERNAL'));
    renderBox('super_admin');
    expect(
      await screen.findByText('The Cert tracker deadlines could not be read.')
    ).toBeInTheDocument();
  });

  it('reads an answer of another shape as nothing to show', () => {
    expect(boxModel(null)).toBeNull();
    expect(boxModel({ success: true })).toBeNull();
    expect(boxModel({ deadlines: [], portalChecksDue: 0 })).toEqual({
      deadlines: [],
      more: 0,
      portalChecksDue: 0,
    });
  });
});
