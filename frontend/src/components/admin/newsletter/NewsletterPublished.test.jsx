/**
 * The Published tab as a filtered embed of the shared Calendar (ADR 0033 §2).
 * What must hold: it reads newsletter items only, opening one shows the
 * email in an empty sandbox with its metrics, a scheduled issue can be
 * canceled (after confirming) and rescheduled, a failed one retried, any one
 * duplicated, and Resend's refusal is shown in its own words.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

import NewsletterPublished from './NewsletterPublished';

const getJSON = vi.fn();
const postJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: (...args) => postJSON(...args),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('react-router', async () => {
  const React_ = await vi.importActual('react');
  return { Link: ({ to, children }) => React_.createElement('a', { href: to }, children) };
});

const TODAY = new Date(2026, 9, 3, 12);
const SCHEDULED = 'issue-2026-10-06';
const FAILED = 'issue-2026-09-29';

const items = [
  {
    id: `newsletter:${SCHEDULED}`,
    kind: 'newsletter',
    title: 'Identity',
    start: new Date(2026, 9, 6, 9).toISOString(),
    allDay: false,
    status: 'scheduled',
    href: '',
    sourceId: SCHEDULED,
    sourceCollection: 'newsletters',
    meta: {},
  },
  {
    id: `newsletter:${FAILED}`,
    kind: 'newsletter',
    title: 'Networking',
    start: new Date(2026, 9, 1, 9).toISOString(),
    allDay: false,
    status: 'failed',
    href: '',
    sourceId: FAILED,
    sourceCollection: 'newsletters',
    meta: {},
  },
];

const detailFor = (id, over = {}) => ({
  ok: true,
  issue: {
    id,
    status: id === FAILED ? 'failed' : 'scheduled',
    subject: id === FAILED ? 'Networking' : 'Identity',
    scheduledAt: '2026-10-06T14:00:00.000Z',
    lastError: id === FAILED ? 'Resend no longer has broadcast bc-1' : null,
    broadcastId: 'bc-1',
    etag: 'e1',
    ...over,
  },
  preview: { html: `<p>${id}</p>` },
});

beforeEach(() => {
  getJSON.mockReset();
  postJSON.mockReset();
  getJSON.mockImplementation(async (route) => {
    if (route.startsWith('cms/calendar?')) return { ok: true, items, warnings: [] };
    return detailFor(route.split('/').pop());
  });
});

const openIssue = async (title) => {
  render(<NewsletterPublished today={TODAY} />);
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(`Newsletter: ${title}`) }));
  return screen.findByTitle('Published newsletter');
};

describe('NewsletterPublished', () => {
  it('reads newsletter items only and opens an issue to its email in an empty sandbox', async () => {
    const frame = await openIssue('Identity');
    expect(frame.getAttribute('sandbox')).toBe('');
    expect(frame.getAttribute('srcdoc')).toBe(`<p>${SCHEDULED}</p>`);
    expect(getJSON.mock.calls.some(([route]) => /kinds=newsletter$/.test(route))).toBe(true);
    expect(screen.getByText('Metrics appear after it sends.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cancel send/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Reschedule/ })).toBeInTheDocument();
  });

  it('opens the issue a deep link names without a click', async () => {
    render(<NewsletterPublished today={TODAY} initialIssueId={SCHEDULED} />);
    expect(await screen.findByTitle('Published newsletter')).toBeInTheDocument();
  });

  it('cancels only after confirming, with the etag, and says where the issue went', async () => {
    postJSON.mockResolvedValue(
      detailFor(SCHEDULED, { status: 'draft', scheduledAt: null, broadcastId: null })
    );
    await openIssue('Identity');
    fireEvent.click(screen.getByRole('button', { name: /Cancel send/ }));
    expect(postJSON).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel the send' }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith(`cms/newsletters/${SCHEDULED}/cancel`, { etag: 'e1' })
    );
    expect(await screen.findByText(/The send is canceled/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Drafts' })).toHaveAttribute(
      'href',
      '/admin/newsletter-hub?tab=drafts'
    );
  });

  it("shows Resend's refusal word for word when a cancel is refused", async () => {
    postJSON.mockRejectedValue(
      Object.assign(
        new Error(
          'Resend did not cancel the broadcast: HTTP 403 restricted_api_key: Scheduled broadcasts cannot be deleted on this plan'
        ),
        { status: 502 }
      )
    );
    await openIssue('Identity');
    fireEvent.click(screen.getByRole('button', { name: /Cancel send/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel the send' }));
    expect(await screen.findByText(/cannot be deleted on this plan/)).toBeInTheDocument();
  });

  it('reschedules to the time picked, refusing the past first', async () => {
    postJSON.mockResolvedValue(detailFor(SCHEDULED, { scheduledAt: '2099-10-07T14:00:00.000Z' }));
    await openIssue('Identity');
    fireEvent.click(screen.getByRole('button', { name: /Reschedule/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Sends at/), {
      target: { value: '2020-01-01T09:00' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/at least a minute ahead/);
    expect(postJSON).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText(/Sends at/), {
      target: { value: '2099-10-07T09:00' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move' }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith(`cms/newsletters/${SCHEDULED}/reschedule`, {
        etag: 'e1',
        scheduledAt: new Date(2099, 9, 7, 9).toISOString(),
      })
    );
    expect(await screen.findByText(/Moved — it now sends/)).toBeInTheDocument();
  });

  // #2049: a refused move is read where the owner is looking, in the dialog.
  describe('a refused reschedule', () => {
    const refusedWith = (status, code, message) =>
      postJSON.mockRejectedValue(Object.assign(new Error(message), { status, code }));
    const moveTo = async (value) => {
      await openIssue('Identity');
      fireEvent.click(screen.getByRole('button', { name: /Reschedule/ }));
      const dialog = await screen.findByRole('dialog');
      fireEvent.change(within(dialog).getByLabelText(/Sends at/), { target: { value } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Move' }));
      return dialog;
    };
    const detailReads = () =>
      getJSON.mock.calls.filter(([route]) => route === `cms/newsletters/${SCHEDULED}`).length;

    it('shows the refusal inside the dialog as an alert and keeps the time picked', async () => {
      refusedWith(
        502,
        'CANCEL_REFUSED',
        'Resend did not release the current broadcast, so nothing moved: HTTP 403.'
      );
      const dialog = await moveTo('2099-10-07T09:00');
      expect(await within(dialog).findByRole('alert')).toHaveTextContent(
        'Resend did not release the current broadcast, so nothing moved: HTTP 403.'
      );
      expect(screen.getByRole('dialog')).toBe(dialog);
      expect(within(dialog).getByLabelText(/Sends at/)).toHaveValue('2099-10-07T09:00');
      // Not as a red line on the panel behind the dialog.
      expect(screen.getAllByText(/nothing moved/)).toHaveLength(1);
    });

    it('speaks of the move, not an approval, when sending is switched off', async () => {
      refusedWith(
        503,
        'NEWSLETTER_SENDING_DISABLED',
        'Sending is switched off. Set newsletter_sending_enabled to true in Terraform to allow approval.'
      );
      const dialog = await moveTo('2099-10-07T09:00');
      const alert = await within(dialog).findByRole('alert');
      expect(alert).toHaveTextContent(/the send was not moved/);
      expect(alert).toHaveTextContent(/still goes out at its current time unless you cancel it/);
      expect(alert).not.toHaveTextContent(/approv/i);
    });

    it('links Newsletter settings for a missing reply-to and does not reload the issue', async () => {
      refusedWith(
        409,
        'SETTINGS_INCOMPLETE',
        'Add the reply-to address in Newsletter settings before approving.'
      );
      const dialog = await moveTo('2099-10-07T09:00');
      const alert = await within(dialog).findByRole('alert');
      expect(alert).toHaveTextContent(/no reply-to address/);
      expect(alert).not.toHaveTextContent(/approv/i);
      expect(within(alert).getByRole('link', { name: 'Open Newsletter settings' })).toHaveAttribute(
        'href',
        '/admin/newsletter-hub?tab=settings'
      );
      expect(detailReads()).toBe(1);
      expect(screen.getByTitle('Published newsletter')).toBeInTheDocument();
    });

    it('says why the template cannot be used, links settings and does not reload', async () => {
      postJSON.mockRejectedValue(
        Object.assign(new Error('The template chosen in Newsletter settings cannot be used.'), {
          status: 409,
          code: 'TEMPLATE_UNUSABLE',
          templateProblem: { message: 'The template has no {{content}} slot.' },
        })
      );
      const dialog = await moveTo('2099-10-07T09:00');
      const alert = await within(dialog).findByRole('alert');
      expect(alert).toHaveTextContent(/send was not moved/);
      expect(alert).toHaveTextContent('The template has no {{content}} slot.');
      expect(within(alert).getByRole('link', { name: 'Open Newsletter settings' })).toHaveAttribute(
        'href',
        '/admin/newsletter-hub?tab=settings'
      );
      expect(detailReads()).toBe(1);
    });

    it('still reloads the issue when it changed elsewhere', async () => {
      refusedWith(
        409,
        'ISSUE_CHANGED',
        'This issue changed since you opened it. Reload it and try again.'
      );
      const dialog = await moveTo('2099-10-07T09:00');
      expect(await within(dialog).findByRole('alert')).toHaveTextContent(
        /changed since you opened it/
      );
      await waitFor(() => expect(detailReads()).toBe(2));
    });

    it('clears the refusal once the time is checked again', async () => {
      refusedWith(503, 'NEWSLETTER_SENDING_DISABLED', 'off');
      const dialog = await moveTo('2099-10-07T09:00');
      await within(dialog).findByText(/the send was not moved/);
      fireEvent.change(within(dialog).getByLabelText(/Sends at/), {
        target: { value: '2020-01-01T09:00' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Move' }));
      expect(await within(dialog).findByRole('alert')).toHaveTextContent(/at least a minute ahead/);
    });
  });

  it('with sending switched off, offers no Reschedule, says why, and says the send still stands', async () => {
    getJSON.mockImplementation(async (route) => {
      if (route.startsWith('cms/calendar?')) return { ok: true, items, warnings: [] };
      return { ...detailFor(route.split('/').pop()), sendingEnabled: false };
    });
    await openIssue('Identity');
    const reschedule = screen.getByRole('button', { name: /Reschedule/ });
    expect(reschedule).toBeDisabled();
    const reason = document.getElementById(reschedule.getAttribute('aria-describedby'));
    expect(reason).toHaveTextContent(/Sending is switched off/);
    expect(reason).toHaveTextContent(/still scheduled for .* unless you cancel it/);
    expect(screen.getByRole('button', { name: /Cancel send/ })).toBeEnabled();
  });

  it('with sending switched on, Reschedule is offered and nothing says it is off', async () => {
    getJSON.mockImplementation(async (route) => {
      if (route.startsWith('cms/calendar?')) return { ok: true, items, warnings: [] };
      return { ...detailFor(route.split('/').pop()), sendingEnabled: true };
    });
    await openIssue('Identity');
    expect(screen.getByRole('button', { name: /Reschedule/ })).toBeEnabled();
    expect(screen.queryByText(/Sending is switched off/)).not.toBeInTheDocument();
  });

  it('a failed issue shows its reason and retries as a draft; any issue duplicates', async () => {
    postJSON.mockImplementation(async (route) =>
      route.endsWith('/duplicate')
        ? { ok: true, issue: { id: 'issue-2026-10-03', status: 'draft' } }
        : detailFor(FAILED, { status: 'draft', lastError: 'Resend no longer has broadcast bc-1' })
    );
    await openIssue('Networking');
    expect(screen.getByRole('alert')).toHaveTextContent(/no longer has broadcast/);
    fireEvent.click(screen.getByRole('button', { name: /Retry as a draft/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith(`cms/newsletters/${FAILED}/retry`, { etag: 'e1' })
    );
    expect(await screen.findByText(/Back in Drafts as a draft/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Duplicate/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith(`cms/newsletters/${FAILED}/duplicate`, {})
    );
    expect(await screen.findByText(/Duplicated as issue-2026-10-03/)).toBeInTheDocument();
  });

  it('Check Resend now asks the server to reconcile every scheduled or sending issue', async () => {
    postJSON.mockResolvedValue({ ok: true, reconciled: 2, changed: [SCHEDULED], warnings: [] });
    render(<NewsletterPublished today={TODAY} />);
    fireEvent.click(await screen.findByRole('button', { name: /Check Resend now/ }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith('cms/newsletter-reconcile', {}));
    expect(
      await screen.findByText(/Checked 2 scheduled or sending issue\(s\); 1 changed/)
    ).toBeInTheDocument();
  });
});
