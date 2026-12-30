/**
 * The Portal checks tab (#2436, T3b): **Checked today** is disabled while
 * its request is out, and the row moves on once the answer comes.
 */
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import PortalChecks from './PortalChecks';

const TODAY = '2026-03-01';

const items = (checkDay = '2026-02-27') => [
  {
    id: 'cert_tracker_1',
    name: 'Example Cloud Associate',
    status: 'holding',
    vouchers: [
      {
        id: 'v_1',
        label: 'Example pre-approval',
        status: 'live',
        obtainedVia: 'portal-preapproval',
        source: {
          kind: 'vendor-portal',
          portal: 'Example portal',
          portalUrl: 'https://portal.example.com/',
        },
        portalCheckDate: checkDay,
        portalCheckedAt: null,
      },
    ],
  },
];

describe('PortalChecks', () => {
  it('says so when nothing needs a check', () => {
    render(
      <PortalChecks items={[]} today={TODAY} onChecked={vi.fn()} onOpen={vi.fn()} busy={false} />
    );
    expect(screen.getByText(/No live voucher needs a portal check/)).toBeInTheDocument();
  });

  it('marks a check that is due and links the portal', () => {
    render(
      <PortalChecks
        items={items()}
        today={TODAY}
        onChecked={vi.fn()}
        onOpen={vi.fn()}
        busy={false}
      />
    );
    expect(screen.getByText(/Check due 2026-02-27/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open the portal/ })).toHaveAttribute(
      'href',
      'https://portal.example.com/'
    );
  });

  it('disables Checked today while the request is out, then the row moves on', async () => {
    let finish;
    const onChecked = vi.fn(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const { rerender } = render(
      <PortalChecks
        items={items()}
        today={TODAY}
        onChecked={onChecked}
        onOpen={vi.fn()}
        busy={false}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Checked today/ }));
    expect(onChecked).toHaveBeenCalledWith('cert_tracker_1', 'v_1', null);
    expect(screen.getByRole('button', { name: /Saving/ })).toBeDisabled();
    // A second press while the first is out sends nothing more.
    fireEvent.click(screen.getByRole('button', { name: /Saving/ }));
    expect(onChecked).toHaveBeenCalledTimes(1);
    await act(async () => finish({ ok: true }));
    rerender(
      <PortalChecks
        items={items('2026-03-15')}
        today={TODAY}
        onChecked={onChecked}
        onOpen={vi.fn()}
        busy={false}
      />
    );
    await waitFor(() => expect(screen.getByText(/Next check 2026-03-15/)).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /Checked today/ })).toBeEnabled();
  });

  it('sends the day the owner picked', () => {
    const onChecked = vi.fn().mockResolvedValue({ ok: true });
    render(
      <PortalChecks
        items={items()}
        today={TODAY}
        onChecked={onChecked}
        onOpen={vi.fn()}
        busy={false}
      />
    );
    fireEvent.change(screen.getByLabelText(/Next check/), { target: { value: '2026-03-08' } });
    fireEvent.click(screen.getByRole('button', { name: /Checked today/ }));
    expect(onChecked).toHaveBeenCalledWith('cert_tracker_1', 'v_1', '2026-03-08');
  });

  it('opens the record from its name', () => {
    const onOpen = vi.fn();
    render(
      <PortalChecks
        items={items()}
        today={TODAY}
        onChecked={vi.fn()}
        onOpen={onOpen}
        busy={false}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Example Cloud Associate' }));
    // The record, at the voucher the row is about.
    expect(onOpen).toHaveBeenCalledWith('cert_tracker_1', 'v_1');
  });
});
