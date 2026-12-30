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
const authedFetch = vi.fn();

vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: (...args) => postJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
  authedFetch: (...args) => authedFetch(...args),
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
    expect(await screen.findByText('The Session catalog has no storage yet')).toBeInTheDocument();
  });

  it('says the server is not updated yet when it has no catalog routes, and recovers once it has', async () => {
    // A server deployed before the catalog answers its routes with a plain
    // 404 and no code of the API's own.
    getJSON.mockRejectedValue(refusal(404, undefined, 'cms/session-catalog failed with HTTP 404.'));
    renderPage();
    expect(
      await screen.findByText('The server has not been updated for the Session catalog yet')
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
      screen.queryByText('The server has not been updated for the Session catalog yet')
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
      screen.queryByText('The server has not been updated for the Session catalog yet')
    ).not.toBeInTheDocument();
  });

  it.each(['viewer', 'editor', 'publisher'])('asks a %s for nothing and says why', async (role) => {
    renderPage({ role });
    expect(await screen.findByText("The Session catalog is the owner's alone")).toBeInTheDocument();
    expect(getJSON).not.toHaveBeenCalled();
  });
});

/** An entry's session profile (#2451) as the server answers it. */
const makeProfile = (over = {}) => ({
  yearCreated: 2026,
  sheetVersion: '1.0',
  basedOn: null,
  checklist: [{ key: 'demo-tested', label: 'Demo tested end to end', done: false }],
  tracker: [],
  sheet: null,
  ...over,
});
/** The catalog as the server would answer it: its list, and each entry by its id. */
function serve(entries, profileCounts = {}) {
  getJSON.mockImplementation(async (route) => {
    if (route === 'cms/session-catalog') {
      const items = entries.map((entry) => ({
        ...summary(entry),
        ...(entry.profile
          ? { profile: { yearCreated: entry.profile.yearCreated, tracker: profileCounts } }
          : {}),
      }));
      return { ok: true, items, total: items.length };
    }
    const found = entries.find((entry) => route === `cms/session-catalog/${entry.catalogId}`);
    if (found) return { ok: true, item: found };
    throw refusal(404, 'NOT_FOUND', 'No catalog entry has that id.');
  });
}
const profileBox = () => screen.findByRole('region', { name: 'Session profile' });

describe('the session profile on the page (#2451)', () => {
  it('shows the year box and what came of the submissions in the list', async () => {
    serve([makeItem({ profile: makeProfile() })], {
      planned: 0,
      submitted: 1,
      approved: 2,
      not_approved: 0,
    });
    renderPage();
    const list = await screen.findByRole('list', { name: 'Catalog entries' });
    expect(within(list).getByText('2026')).toHaveAttribute('data-year-colour', 'green');
    expect(within(list).getByText(/2 approved, 1 waiting/)).toBeInTheDocument();
  });

  it('adds a profile with the etag it opened, and shows it', async () => {
    sendJSON.mockImplementation(async () => ({
      ok: true,
      unchanged: false,
      item: makeItem({ profile: makeProfile({ sheetVersion: '3.0' }), etag: '"e2"' }),
    }));
    renderPage();
    await openEntry();
    fireEvent.click(within(await profileBox()).getByRole('button', { name: 'Add a profile' }));
    const form = screen.getByRole('form', { name: 'Session profile' });
    fireEvent.change(within(form).getByLabelText('Sheet version'), { target: { value: '3.0' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save profile' }));
    expect(await screen.findByText('3.0')).toBeInTheDocument();
    const [[route, method, body]] = sendJSON.mock.calls;
    expect([route, method]).toEqual(['cms/session-catalog/placeholder-session/profile', 'PUT']);
    expect(body.etag).toBe('"e1"');
    expect(body.profile.sheetVersion).toBe('3.0');
    expect(screen.queryByRole('form', { name: 'Session profile' })).not.toBeInTheDocument();
  });

  it('stores a PDF under the etag, keeps what was typed, and saves under the new etag', async () => {
    const sheet = { name: 'Example Sheet.pdf', bytes: 9, addedAt: null };
    sendJSON.mockImplementation(async () => ({
      ok: true,
      item: makeItem({ profile: makeProfile({ sheet }), etag: '"e2"' }),
    }));
    renderPage();
    await openEntry();
    fireEvent.click(within(await profileBox()).getByRole('button', { name: 'Add a profile' }));
    fireEvent.change(screen.getByLabelText('Sheet version'), { target: { value: '4.0' } });
    fireEvent.change(screen.getByLabelText('Choose the sheet PDF'), {
      target: { files: [new File(['%PDF-1.7\n'], 'Example Sheet.pdf')] },
    });
    expect(await screen.findByText('Example Sheet.pdf')).toBeInTheDocument();
    expect(sendJSON).toHaveBeenCalledWith('cms/session-catalog/placeholder-session/sheet', 'PUT', {
      name: 'Example Sheet.pdf',
      contentBase64: btoa('%PDF-1.7\n'),
      etag: '"e1"',
    });
    expect(screen.getByLabelText('Sheet version')).toHaveValue('4.0');
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    await waitFor(() => expect(sendJSON).toHaveBeenCalledTimes(2));
    expect(sendJSON.mock.calls[1][2].etag).toBe('"e2"');
  });

  it.each([
    ['a file of another kind', 'Example.txt', 'words', /must be a PDF/],
    ['a file that is a PDF in name only', 'Example.pdf', 'words, not a PDF', /not one inside/],
  ])('refuses %s before it is sent', async (_, name, bytes, says) => {
    renderPage();
    await openEntry();
    fireEvent.click(within(await profileBox()).getByRole('button', { name: 'Add a profile' }));
    fireEvent.change(screen.getByLabelText('Choose the sheet PDF'), {
      target: { files: [new File([bytes], name)] },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(says);
    expect(sendJSON).not.toHaveBeenCalled();
  });

  it('says so, and keeps the page working, when the server has no profile routes yet', async () => {
    sendJSON.mockRejectedValue(refusal(404, undefined, 'failed with HTTP 404.'));
    renderPage();
    await openEntry();
    fireEvent.click(within(await profileBox()).getByRole('button', { name: 'Add a profile' }));
    fireEvent.change(screen.getByLabelText('Sheet version'), { target: { value: '1.0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/not available yet/);
    expect(screen.getByLabelText('Sheet version')).toHaveValue('1.0');
    expect(
      screen.queryByText('The server has not been updated for the Session catalog yet')
    ).not.toBeInTheDocument();
  });

  it('downloads the stored sheet through its own route', async () => {
    const sheet = { name: 'Example Sheet.pdf', bytes: 9, addedAt: null };
    serve([makeItem({ profile: makeProfile({ sheet }) })]);
    authedFetch.mockRejectedValue(
      refusal(404, 'SHEET_NOT_FOUND', 'This entry has no session sheet stored.')
    );
    renderPage();
    await openEntry();
    fireEvent.click(within(await profileBox()).getByRole('button', { name: 'Download sheet' }));
    expect(await screen.findByText('This entry has no session sheet stored.')).toBeInTheDocument();
    expect(authedFetch).toHaveBeenCalledWith('cms/session-catalog/placeholder-session/sheet', {
      method: 'GET',
    });
  });
});

describe('deleting an entry another session is based on (#2451)', () => {
  const later = (catalogId, title, basedOn) =>
    makeItem({ catalogId, title, profile: makeProfile({ basedOn }) });
  const link = { catalogId: 'placeholder-session', titleWhenLinked: 'Kept', linkedAt: null };
  const askToDelete = async () => {
    const article = await openEntry();
    fireEvent.click(within(article).getByRole('button', { name: 'Delete' }));
    return screen.findByRole('dialog', { name: 'Delete this entry?' });
  };

  it('lists the sessions based on it, suggests retiring, and still lets the owner delete', async () => {
    serve([
      makeItem(),
      later('example-later', 'Example Later Edition', link),
      later('example-other', 'Example Other', null),
    ]);
    sendJSON.mockResolvedValue({ ok: true });
    renderPage();
    const dialog = await askToDelete();
    expect(await within(dialog).findByText('Example Later Edition')).toBeInTheDocument();
    expect(within(dialog).queryByText('Example Other')).not.toBeInTheDocument();
    expect(within(dialog).getByText(/set the Catalog status to retired/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(sendJSON).toHaveBeenCalledWith('cms/session-catalog/placeholder-session', 'DELETE', {
        etag: '"e1"',
      })
    );
  });

  it('says when no session is based on it', async () => {
    renderPage();
    const dialog = await askToDelete();
    expect(
      await within(dialog).findByText('No other session is based on this one.')
    ).toBeInTheDocument();
  });

  it('says when it could not check, and still lets the owner delete', async () => {
    serve([makeItem(), later('example-later', 'Example Later Edition', link)]);
    const answered = getJSON.getMockImplementation();
    getJSON.mockImplementation(async (route) => {
      if (route.endsWith('/example-later')) throw refusal(500, 'INTERNAL', 'Not now.');
      return answered(route);
    });
    renderPage();
    const dialog = await askToDelete();
    expect(await within(dialog).findByText(/could not check/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Delete' })).toBeEnabled();
  });
});
