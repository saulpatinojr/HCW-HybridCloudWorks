/**
 * The Session Catalog side of the circle (#2228): `?session=` opens one
 * entry, and an open entry lists the events (and their talks on Speaking)
 * that give it. Made-up data only.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { AdminRoleProvider } from '@/hooks/useAdminRole';

const getJSON = vi.fn();
vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: vi.fn(),
  sendJSON: vi.fn(),
}));

const { default: SessionCatalogPage } = await import('../SessionCatalogPage');
const {
  default: GivenAtBox,
  GIVEN_AT_EMPTY,
  GIVEN_AT_SERVER_MISSING,
} = await import('./GivenAtBox');

const refusal = (status, code) => Object.assign(new Error(''), { status, code });

const ITEM = {
  catalogId: 'example-session',
  title: 'Example Session Title',
  status: 'primary',
  sessionFormat: 'session',
  durations: [45],
  level: 200,
  tracks: [],
  version: 1,
  updatedAt: '2026-12-01T09:00:00.000Z',
  changeLog: [],
  speaker: {},
  coSpeakers: [],
};

const EVENT = {
  id: 'attend_event_00000000-0000-4000-8000-000000000001',
  name: 'Example Cloud Summit',
  startDate: '2031-05-12',
  endDate: '',
  status: 'accepted',
  talks: [
    { id: 'event-1', sessionIds: ['example-session'], needsDetails: false },
    { id: 'event-2', sessionIds: ['other-session'], needsDetails: false },
  ],
};
const OTHER = {
  ...EVENT,
  id: 'attend_event_00000000-0000-4000-8000-000000000002',
  name: 'Example Meetup',
  talks: [],
};

const renderAt = (url, ui) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/admin/session-catalog" element={ui} />
      </Routes>
    </MemoryRouter>
  );

beforeEach(() => {
  getJSON.mockReset();
});

describe('Given at', () => {
  it('lists the events whose talks give the session, each linked, and their talks', async () => {
    getJSON.mockResolvedValue({ ok: true, events: [EVENT, OTHER], continuationToken: null });
    renderAt('/admin/session-catalog', <GivenAtBox sessionId="example-session" />);
    const box = screen.getByRole('region', { name: 'Given at' });
    expect(await within(box).findByRole('link', { name: 'Example Cloud Summit' })).toHaveAttribute(
      'href',
      `/admin/events?event=${EVENT.id}`
    );
    expect(within(box).queryByText('Example Meetup')).not.toBeInTheDocument();
    const talks = within(box).getAllByRole('link', { name: 'The talk on Speaking' });
    expect(talks).toHaveLength(1);
    expect(talks[0]).toHaveAttribute('href', '/admin/speaking?talk=event-1');
    expect(getJSON).toHaveBeenCalledWith('cms/attend-events');
  });

  it('says when no event gives it yet', async () => {
    getJSON.mockResolvedValue({ ok: true, events: [OTHER] });
    renderAt('/admin/session-catalog', <GivenAtBox sessionId="example-session" />);
    expect(await screen.findByText(GIVEN_AT_EMPTY)).toBeInTheDocument();
  });

  it('says so in one line when the server has no Events routes yet', async () => {
    getJSON.mockRejectedValue(refusal(404));
    renderAt('/admin/session-catalog', <GivenAtBox sessionId="example-session" />);
    expect(await screen.findByText(GIVEN_AT_SERVER_MISSING)).toBeInTheDocument();
  });
});

describe('?session= on the Session Catalog', () => {
  it('opens that entry, with where it is given underneath', async () => {
    getJSON.mockImplementation(async (route) => {
      if (route === 'cms/session-catalog') return { ok: true, items: [ITEM], total: 1 };
      if (route === 'cms/session-catalog/example-session') return { ok: true, item: ITEM };
      if (route === 'cms/attend-events') return { ok: true, events: [EVENT] };
      throw refusal(404, 'NOT_FOUND');
    });
    renderAt(
      '/admin/session-catalog?session=example-session',
      <AdminRoleProvider value="super_admin">
        <SessionCatalogPage />
      </AdminRoleProvider>
    );
    expect(
      await screen.findByRole('article', { name: 'Example Session Title' })
    ).toBeInTheDocument();
    expect(getJSON).toHaveBeenCalledWith('cms/session-catalog/example-session');
    const box = await screen.findByRole('region', { name: 'Given at' });
    expect(
      await within(box).findByRole('link', { name: 'Example Cloud Summit' })
    ).toBeInTheDocument();
  });
});
