/**
 * The owner's calendar alerts on the shared Calendar: an "Alert" chip on the
 * due day, its own actions in the preview, no scheduling or publishing, and
 * a grid that reads again when the alerts panel changes an alert.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';

import SharedCalendar from './SharedCalendar';
import CalendarItemChip from './CalendarItemChip';
import { KINDS, findConflicts, isReschedulable, itemStatus, kindMeta } from './calendarModel';
import { sameSlotItems } from './ScheduleDialog';

const getJSON = vi.fn();
const postJSON = vi.fn();
const sendJSON = vi.fn();
const toast = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: (...args) => postJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));

const TODAY = new Date(2026, 9, 26, 12); // 26 October 2026, local noon

const starter = {
  id: 'alert:example-program-application',
  kind: 'alert',
  title: 'Submit the Example Program application',
  start: '2026-10-30T00:00:00.000Z',
  end: null,
  allDay: true,
  status: 'open',
  href: '/admin/calendar#alerts',
  sourceId: 'example-program-application',
  sourceCollection: 'admin_config',
  meta: {
    note: 'Text is ready to paste in the Doc vault note: Example Program application',
    link: 'https://www.example.com/program/application/',
    dueTime: null,
    snoozedUntil: null,
  },
};
const content = {
  id: 'content:c1',
  kind: 'content',
  title: 'Landing zones',
  start: new Date(2026, 9, 28, 9).toISOString(),
  allDay: false,
  status: 'scheduled',
  href: '/admin/review-queue/c1?source=content',
  sourceId: 'c1',
  sourceCollection: 'content',
  meta: { provider: 'Azure', publishTarget: 'blog' },
};

function Where() {
  const { pathname, hash } = useLocation();
  return <p data-testid="where">{pathname + hash}</p>;
}

function renderCalendar(props = {}) {
  return render(
    <MemoryRouter initialEntries={['/admin/calendar']}>
      <Routes>
        <Route
          path="*"
          element={
            <>
              <SharedCalendar today={TODAY} {...props} />
              <Where />
            </>
          }
        />
      </Routes>
    </MemoryRouter>
  );
}

const calendarCalls = () =>
  getJSON.mock.calls.map(([route]) => route).filter((route) => route.startsWith('cms/calendar?'));
/** The kinds, the status and the channel are behind this button. */
const openMore = () => fireEvent.click(screen.getByRole('button', { name: 'More filters' }));
const chip = () =>
  screen.findByRole('button', { name: /Alert: Submit the Example Program.*All day/ });

beforeEach(() => {
  getJSON.mockReset();
  postJSON.mockReset();
  sendJSON.mockReset();
  toast.mockReset();
  getJSON.mockResolvedValue({ ok: true, items: [starter, content], warnings: [] });
  sendJSON.mockResolvedValue({ ok: true, alert: starter });
});

describe('the alert kind', () => {
  it('has its own word and bell icon, beside the others', () => {
    expect(KINDS).toContain('alert');
    expect(kindMeta('alert')).toMatchObject({ label: 'Alert' });
    expect(kindMeta('alert').Icon).not.toBe(kindMeta('content').Icon);
  });

  it('reads open, snoozed and done as statuses', () => {
    expect(itemStatus({ status: 'open' })).toMatchObject({ label: 'Open' });
    expect(itemStatus({ status: 'snoozed' })).toMatchObject({ label: 'Snoozed' });
    expect(itemStatus({ status: 'done' })).toMatchObject({ label: 'Done', tone: 'ok' });
  });

  it('is never rescheduled by a drag, and never collides with a publish', () => {
    expect(isReschedulable({ ...starter })).toBe(false);
    expect(isReschedulable({ ...starter, status: 'scheduled' })).toBe(false);
    const timedAlert = { ...starter, allDay: false, start: content.start };
    expect(findConflicts([content, timedAlert]).size).toBe(0);
  });

  it('is not counted as sharing a slot when content is scheduled at its time', () => {
    const when = new Date(content.start);
    const timedAlert = { ...starter, allDay: false, start: content.start };
    expect(sameSlotItems([timedAlert], when, null)).toEqual([]);
    expect(
      sameSlotItems([timedAlert, content], when, 'someone-else').map((entry) => entry.kind)
    ).toEqual(['content']);
  });

  it('offers the alert statuses on the full calendar and not on an embed that cannot show alerts', async () => {
    const full = renderCalendar();
    await chip();
    openMore();
    const statusOptions = () =>
      [...screen.getByLabelText(/Status/i).querySelectorAll('option')].map(
        (option) => option.value
      );
    expect(statusOptions()).toEqual(expect.arrayContaining(['open', 'snoozed', 'done']));
    full.unmount();

    getJSON.mockResolvedValue({ ok: true, items: [content], warnings: [] });
    renderCalendar({ kinds: ['newsletter', 'content'] });
    await screen.findByRole('button', { name: /Content: Landing zones/ });
    openMore();
    expect(statusOptions()).not.toContain('open');
    expect(statusOptions()).toContain('scheduled');
  });

  it('draws as a button that cannot be dragged', () => {
    render(<CalendarItemChip item={starter} onSelect={() => {}} />);
    const button = screen.getByRole('button', { name: /Alert: Submit the Example/ });
    expect(button).toHaveAttribute('draggable', 'false');
    expect(button).toHaveAttribute('data-kind', 'alert');
  });
});

describe('on the grid', () => {
  it('shows an alert on its due day beside the scheduled content, with the word Alert', async () => {
    renderCalendar();
    expect(await chip()).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Content: Landing zones, 9:00 AM/ })
    ).toBeInTheDocument();
    expect(
      new URLSearchParams(calendarCalls()[0].slice('cms/calendar?'.length)).get('kinds')
    ).toBeNull();
  });

  it('can be shown alone or hidden with the Kinds filter', async () => {
    renderCalendar();
    await chip();
    openMore();
    const kinds = screen.getByRole('group', { name: 'Kinds' });
    fireEvent.click(within(kinds).getByRole('button', { name: 'Alert' }));
    expect(
      screen.queryByRole('button', { name: /Content: Landing zones/ })
    ).not.toBeInTheDocument();
    expect(await chip()).toBeInTheDocument();
  });

  it('can be filtered by its own statuses', async () => {
    getJSON.mockResolvedValue({
      ok: true,
      items: [
        starter,
        { ...starter, id: 'alert:d2', sourceId: 'd2', title: 'Finished thing', status: 'done' },
      ],
      warnings: [],
    });
    renderCalendar();
    await chip();
    openMore();
    fireEvent.change(screen.getByLabelText(/Status/i), { target: { value: 'done' } });
    expect(
      screen.queryByRole('button', { name: /Alert: Submit the Example/ })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Alert: Finished thing/ })).toBeInTheDocument();
  });

  it('names the source when the alerts could not be read, and still shows the rest', async () => {
    getJSON.mockResolvedValue({
      ok: true,
      items: [content],
      warnings: ['alert: could not be read (Error)'],
    });
    renderCalendar();
    expect(await screen.findByText(/alert: could not be read \(Error\)/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Content: Landing zones/ })).toBeInTheDocument();
  });
});

describe('opening an alert', () => {
  it("shows the alert's own actions and none of a content item's", async () => {
    renderCalendar();
    fireEvent.click(await chip());
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Alert')).toBeInTheDocument();
    expect(within(dialog).getByText('Open')).toBeInTheDocument(); // the status badge
    expect(
      within(dialog).getByText(/Text is ready to paste in the Doc vault note/)
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: /Mark “Submit the Example.*” done/ })
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('group', { name: /Snooze “Submit the Example/ })
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: /Edit “Submit the Example/ })
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: /Delete “Submit the Example/ })
    ).toBeInTheDocument();
    for (const forbidden of [
      /Reschedule/,
      /Unschedule/,
      /Schedule social/,
      /Retry on Publish/,
      /Edit \/ reschedule/,
      /Cancel post/,
    ]) {
      expect(within(dialog).queryByRole('button', { name: forbidden })).not.toBeInTheDocument();
      expect(within(dialog).queryByRole('link', { name: forbidden })).not.toBeInTheDocument();
    }
  });

  it("opens the alert's web link in a new tab, naming the site", async () => {
    renderCalendar();
    fireEvent.click(await chip());
    const dialog = await screen.findByRole('dialog');
    const link = within(dialog).getByRole('link', { name: /Open link \(example\.com\)/ });
    expect(link).toHaveAttribute('href', 'https://www.example.com/program/application/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('goes to a portal page through the router and closes', async () => {
    getJSON.mockResolvedValue({
      ok: true,
      items: [{ ...starter, meta: { ...starter.meta, link: '/admin/health' } }],
      warnings: [],
    });
    renderCalendar();
    fireEvent.click(await chip());
    fireEvent.click(await screen.findByRole('button', { name: /Open page: “Submit the Example/ }));
    expect(screen.getByTestId('where')).toHaveTextContent('/admin/health');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('marks it done through the alerts route, then reads the calendar again', async () => {
    const onChanged = vi.fn();
    renderCalendar({ onChanged });
    fireEvent.click(await chip());
    fireEvent.click(
      await screen.findByRole('button', { name: /Mark “Submit the Example.*” done/ })
    );
    await waitFor(() =>
      expect(sendJSON).toHaveBeenCalledWith(
        'cms/calendar-alerts/example-program-application',
        'PATCH',
        {
          done: true,
        }
      )
    );
    await waitFor(() => expect(calendarCalls()).toHaveLength(2));
    expect(onChanged).toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith({ title: 'Marked done' });
    expect(postJSON).not.toHaveBeenCalled();
  });

  it.each([
    [/for 1 day$/, 1],
    [/for 3 days$/, 3],
    [/until next week$/, 7],
  ])('snoozes through the alerts route (%s)', async (name, days) => {
    renderCalendar();
    fireEvent.click(await chip());
    const group = await screen.findByRole('group', { name: /Snooze “Submit the Example/ });
    fireEvent.click(within(group).getByRole('button', { name }));
    await waitFor(() =>
      expect(sendJSON).toHaveBeenCalledWith(
        'cms/calendar-alerts/example-program-application',
        'PATCH',
        {
          snoozeDays: days,
        }
      )
    );
    await waitFor(() => expect(calendarCalls()).toHaveLength(2));
  });

  it('reopens a finished alert, and offers it no snooze', async () => {
    getJSON.mockResolvedValue({ ok: true, items: [{ ...starter, status: 'done' }], warnings: [] });
    renderCalendar();
    fireEvent.click(await chip());
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('group', { name: /Snooze/ })).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: /Reopen “Submit the Example/ }));
    await waitFor(() =>
      expect(sendJSON).toHaveBeenCalledWith(
        'cms/calendar-alerts/example-program-application',
        'PATCH',
        {
          done: false,
        }
      )
    );
  });

  it('edits it in the same form and reads again', async () => {
    renderCalendar();
    fireEvent.click(await chip());
    fireEvent.click(await screen.findByRole('button', { name: /Edit “Submit the Example/ }));
    const form = screen.getByRole('form', { name: 'Edit alert' });
    expect(within(form).getByLabelText('Due date (UTC day)')).toHaveValue('2026-10-30');
    fireEvent.change(within(form).getByLabelText('Note (optional)'), {
      target: { value: 'Pasted.' },
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(sendJSON).toHaveBeenCalledWith(
        'cms/calendar-alerts/example-program-application',
        'PATCH',
        {
          title: 'Submit the Example Program application',
          dueDate: '2026-10-30',
          dueTime: null,
          link: 'https://www.example.com/program/application/',
          note: 'Pasted.',
        }
      )
    );
    await waitFor(() => expect(calendarCalls()).toHaveLength(2));
  });

  it('deletes it only after asking, then reads again', async () => {
    renderCalendar();
    fireEvent.click(await chip());
    fireEvent.click(await screen.findByRole('button', { name: /Delete “Submit the Example/ }));
    const confirm = (await screen.findAllByRole('dialog')).at(-1);
    expect(within(confirm).getByText('Delete this alert?')).toBeInTheDocument();
    expect(sendJSON).not.toHaveBeenCalled();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete alert' }));
    await waitFor(() =>
      expect(sendJSON).toHaveBeenCalledWith(
        'cms/calendar-alerts/example-program-application',
        'DELETE'
      )
    );
    await waitFor(() => expect(calendarCalls()).toHaveLength(2));
  });

  it('says why when the server refuses, and does not read again', async () => {
    sendJSON.mockRejectedValue(new Error('That alert no longer exists.'));
    renderCalendar();
    fireEvent.click(await chip());
    fireEvent.click(
      await screen.findByRole('button', { name: /Mark “Submit the Example.*” done/ })
    );
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(toast.mock.calls[0][0]).toMatchObject({
      title: 'That change was not saved',
      description: 'That alert no longer exists.',
      variant: 'destructive',
    });
    expect(calendarCalls()).toHaveLength(1);
  });
});

describe('when something outside the grid changes an alert', () => {
  it('reads the calendar again when the refresh token changes, and not otherwise', async () => {
    const view = renderCalendar({ refreshToken: 0 });
    await chip();
    expect(calendarCalls()).toHaveLength(1);

    view.rerender(
      <MemoryRouter initialEntries={['/admin/calendar']}>
        <Routes>
          <Route path="*" element={<SharedCalendar today={TODAY} refreshToken={0} />} />
        </Routes>
      </MemoryRouter>
    );
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(calendarCalls()).toHaveLength(1);

    view.rerender(
      <MemoryRouter initialEntries={['/admin/calendar']}>
        <Routes>
          <Route path="*" element={<SharedCalendar today={TODAY} refreshToken={1} />} />
        </Routes>
      </MemoryRouter>
    );
    await waitFor(() => expect(calendarCalls()).toHaveLength(2));
  });
});
