/**
 * /admin/session-catalog (#2161): the list, opening an entry with its Copy
 * buttons and change log, making an entry, editing one (a new version), a
 * conflict from another tab, the state before the container exists, and the
 * role. Every value is a placeholder.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SessionCatalogPage from './SessionCatalogPage';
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

function makeItem(over = {}) {
  return {
    catalogId: 'placeholder-session',
    etag: '"e1"',
    status: 'primary',
    title: 'Placeholder Session Title',
    sessionFormat: 'session',
    durations: [45],
    level: 300,
    tracks: ['Architecture'],
    suggestedTrack: 'Architecture',
    solutionAreas: [],
    audienceCompanyTypes: [],
    audienceRoles: [],
    prerequisites: '',
    language: 'English',
    shortDescription: 'A placeholder short description.',
    shortDescription750: 'A placeholder 750 version.',
    shortDescriptionChars: 32,
    shortDescription750Chars: 26,
    abstract: 'A placeholder abstract.',
    learningObjectives: ['Objective one'],
    demoDescription: '',
    attendeeTakeaway: '',
    takeawayMaterials: '',
    committeeNote: '',
    technicalReferences: [],
    labRepoUrl: 'https://example.com/lab',
    gistUrls: [],
    slidesUrl: '',
    demoUrl: '',
    organizerNote: '',
    speaker: {
      name: 'Placeholder Speaker',
      displayEmail: 'speaker@example.com',
      titleCompany: 'Example Co',
      bio: '',
      headshotRef: '',
    },
    coSpeakers: [],
    titleRationale: 'Placeholder rationale',
    acceptanceScore: 70,
    reviewerNotes: 'Placeholder reviewer notes',
    bestProgramFit: 'Example Conference',
    programFitTags: [],
    version: 2,
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-02T09:00:00.000Z',
    changeLog: [
      { version: 1, at: '2026-12-01T09:00:00.000Z', by: 'admin-1', fields: ['created'] },
      { version: 2, at: '2026-12-02T09:00:00.000Z', by: 'admin-1', fields: ['title', 'level'] },
    ],
    ...over,
  };
}

const summary = (item) => ({
  catalogId: item.catalogId,
  title: item.title,
  status: item.status,
  sessionFormat: item.sessionFormat,
  level: item.level,
  durations: item.durations,
  tracks: item.tracks,
  version: item.version,
  updatedAt: item.updatedAt,
});

function renderPage({ role = null } = {}) {
  return render(
    <MemoryRouter initialEntries={['/admin/session-catalog']}>
      <Routes>
        <Route
          path="/admin/session-catalog"
          element={
            <AdminRoleProvider value={role}>
              <SessionCatalogPage />
            </AdminRoleProvider>
          }
        />
      </Routes>
    </MemoryRouter>
  );
}

let stored;
beforeEach(() => {
  vi.clearAllMocks();
  stored = makeItem();
  getJSON.mockImplementation(async (route) => {
    if (route === 'cms/session-catalog') return { ok: true, items: [summary(stored)], total: 1 };
    if (route === 'cms/session-catalog/placeholder-session') return { ok: true, item: stored };
    throw refusal(404, 'NOT_FOUND', 'No catalog entry has that id.');
  });
});

const openEntry = async () => {
  fireEvent.click(await screen.findByRole('button', { name: /Placeholder Session Title/ }));
  return screen.findByRole('article', { name: 'Placeholder Session Title' });
};

describe('SessionCatalogPage', () => {
  it('says it is private and lists the entries', async () => {
    renderPage();
    expect(screen.getByRole('note')).toHaveTextContent(
      /never|Nothing here is shown on the public site/i
    );
    const list = await screen.findByRole('list', { name: 'Catalog entries' });
    expect(within(list).getByText('Placeholder Session Title')).toBeInTheDocument();
    expect(getJSON).toHaveBeenCalledWith('cms/session-catalog');
  });

  it('opens an entry with Copy buttons, an Internal box and the change log', async () => {
    renderPage();
    const article = await openEntry();
    expect(
      within(article).getByRole('button', { name: 'Copy Full description' })
    ).toBeInTheDocument();
    expect(within(article).getByText('32 characters')).toBeInTheDocument();
    const internal = within(article).getByRole('region', { name: 'Internal fields' });
    expect(within(internal).getByText('Placeholder reviewer notes')).toBeInTheDocument();
    expect(within(article).getByText(/Version 2, .*: title, level/)).toBeInTheDocument();
  });

  it('copies a field to the clipboard', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderPage();
    const article = await openEntry();
    fireEvent.click(within(article).getByRole('button', { name: 'Copy Full description' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('A placeholder abstract.'));
  });

  it('makes a new entry, suggesting its id from the title', async () => {
    postJSON.mockImplementation(async (route, body) => ({
      ok: true,
      item: makeItem({ catalogId: body.catalogId, title: body.fields.title, version: 1 }),
    }));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /New entry/ }));
    const form = screen.getByRole('form', { name: 'New catalog entry' });
    fireEvent.change(within(form).getByLabelText('Title'), {
      target: { value: 'Another Placeholder Talk' },
    });
    expect(within(form).getByLabelText('Catalog id')).toHaveValue('another-placeholder-talk');
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(postJSON).toHaveBeenCalled());
    const [[route, body]] = postJSON.mock.calls;
    expect(route).toBe('cms/session-catalog');
    expect(body.catalogId).toBe('another-placeholder-talk');
    expect(body.fields.title).toBe('Another Placeholder Talk');
    expect(
      await screen.findByRole('article', { name: 'Another Placeholder Talk' })
    ).toBeInTheDocument();
  });

  it('saves an edit with the etag it opened, and shows the new version', async () => {
    sendJSON.mockImplementation(async (route, method, body) => ({
      ok: true,
      unchanged: false,
      item: makeItem({ title: body.fields.title, version: 3, etag: '"e2"' }),
    }));
    renderPage();
    const article = await openEntry();
    fireEvent.click(within(article).getByRole('button', { name: /Edit/ }));
    const form = screen.getByRole('form', { name: 'Edit catalog entry' });
    expect(within(form).getByLabelText('Catalog id')).toBeDisabled();
    fireEvent.change(within(form).getByLabelText('Title'), {
      target: { value: 'Placeholder Session Title, Revised' },
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sendJSON).toHaveBeenCalled());
    const [[route, method, body]] = sendJSON.mock.calls;
    expect(route).toBe('cms/session-catalog/placeholder-session');
    expect(method).toBe('PUT');
    expect(body.etag).toBe('"e1"');
    const saved = await screen.findByRole('article', {
      name: 'Placeholder Session Title, Revised',
    });
    expect(within(saved).getByText(/version 3/)).toBeInTheDocument();
  });

  it('keeps the form and offers a reload when another tab saved first', async () => {
    sendJSON.mockRejectedValue(
      refusal(
        412,
        'CONFLICT',
        'This entry was changed or deleted somewhere else since you opened it, so nothing was saved.'
      )
    );
    renderPage();
    const article = await openEntry();
    fireEvent.click(within(article).getByRole('button', { name: /Edit/ }));
    const form = screen.getByRole('form', { name: 'Edit catalog entry' });
    fireEvent.change(within(form).getByLabelText('Title'), {
      target: { value: 'Placeholder Late Save' },
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/changed or deleted somewhere else/)).toBeInTheDocument();
    expect(within(form).getByLabelText('Title')).toHaveValue('Placeholder Late Save');
    expect(screen.getByRole('button', { name: 'Reload latest' })).toBeInTheDocument();
  });

  it('says what to do before the container exists', async () => {
    getJSON.mockRejectedValue(refusal(503, 'NOT_PROVISIONED', 'not set up'));
    renderPage();
    expect(await screen.findByText('The Session Catalog has no storage yet')).toBeInTheDocument();
  });

  it('says the server is not updated yet when it has no catalog routes, and recovers once it has', async () => {
    // A server deployed before the catalog answers its routes with a plain
    // 404 and no code of the API's own.
    getJSON.mockRejectedValue(refusal(404, undefined, 'cms/session-catalog failed with HTTP 404.'));
    renderPage();
    expect(
      await screen.findByText('The server has not been updated for the Session Catalog yet')
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText(/HTTP 404/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /New entry/ })).toBeDisabled();
    expect(screen.getByRole('link', { name: /server deploy workflow/ })).toHaveAttribute(
      'href',
      'https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/deploy-functions.yml'
    );

    getJSON.mockResolvedValue({ ok: true, items: [summary(stored)], total: 1 });
    fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
    expect(await screen.findByText('Placeholder Session Title')).toBeInTheDocument();
    expect(
      screen.queryByText('The server has not been updated for the Session Catalog yet')
    ).not.toBeInTheDocument();
  });

  it("still shows the API's own 404 for an entry as what it says", async () => {
    getJSON.mockImplementation(async (route) => {
      if (route === 'cms/session-catalog') return { ok: true, items: [summary(stored)], total: 1 };
      throw refusal(404, 'NOT_FOUND', 'No catalog entry has that id.');
    });
    renderPage();
    fireEvent.click(await screen.findByText('Placeholder Session Title'));
    expect(await screen.findByText('No catalog entry has that id.')).toBeInTheDocument();
    expect(
      screen.queryByText('The server has not been updated for the Session Catalog yet')
    ).not.toBeInTheDocument();
  });

  it.each(['viewer', 'editor', 'publisher'])('asks a %s for nothing and says why', async (role) => {
    renderPage({ role });
    expect(await screen.findByText("The Session Catalog is the owner's alone")).toBeInTheDocument();
    expect(getJSON).not.toHaveBeenCalled();
  });
});
