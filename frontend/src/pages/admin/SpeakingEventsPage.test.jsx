/**
 * The Speaking Events Hub page (#573). What must hold: the header names the
 * hub and its provider, `?tab=` picks the tab and moved or unknown ids land
 * where their content went, a tab click writes the URL, rows land on Upcoming
 * or Past by date, Sources says what a sync would change, and one read's
 * failure is shown on the tabs that use it without blanking the others.
 *
 * The data rules, the read guard and the writes are tested beside them in
 * components/admin/speaking-events.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

import SpeakingEventsPage from './SpeakingEventsPage';

const getJSON = vi.fn();
const postJSON = vi.fn();
const fetchPublicSnapshotItems = vi.fn();
const setSearchParams = vi.fn();
const navigate = vi.fn();
let searchParams = '';

vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: (...args) => postJSON(...args),
  sendJSON: vi.fn(),
}));
vi.mock('@/lib/publicApi', () => ({
  fetchPublicSnapshotItems: (...args) => fetchPublicSnapshotItems(...args),
  // The Publishing tab reads the whole snapshot, fresh; the fixture answers
  // the same rows through both shapes.
  fetchPublicSnapshot: async (id) => {
    const items = await fetchPublicSnapshotItems(id);
    return { generatedAt: '2026-09-01T12:00:00Z', items, meta: { speakerId: 'speaker-42' } };
  },
}));
vi.mock('@/lib/adminSettings', () => ({
  getIntegrationSettings: async () => ({ sessionizeSpeakerId: 'speaker-42' }),
  readIntegrationSettings: async () => ({}),
  saveIntegrationSettings: vi.fn(),
  getSessionizeSpeakerId: async () => 'speaker-42',
  DEFAULT_SESSIONIZE_SPEAKER_ID: 'default-speaker',
}));
vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('react-router', () => ({
  useSearchParams: () => [new URLSearchParams(searchParams), setSearchParams],
  useLocation: () => ({ pathname: '/admin/speaking' }),
  useNavigate: () => navigate,
  Link: ({ to, children, ...rest }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

const today = new Date();
const isoDaysFromToday = (days) => {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + days);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const SESSIONIZE = {
  events: [
    { id: 101, name: 'Future Conf', eventStartDate: isoDaysFromToday(30) },
    { id: 102, name: 'Old Conf', eventStartDate: isoDaysFromToday(-30) },
  ],
};
const STORED = {
  items: [
    {
      id: 'event-102',
      eventId: 102,
      sessionizeId: 102,
      eventName: 'Old Conf',
      name: 'Old Conf',
      date: isoDaysFromToday(-30),
      presentationUrl: 'https://slides.example/old',
      display: true,
    },
    { id: 'manual-1', eventName: 'Local Meetup', date: isoDaysFromToday(10), display: false },
  ],
};

let sessionizeResponse;

afterEach(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  searchParams = '';
  setSearchParams.mockReset();
  navigate.mockReset();
  postJSON.mockReset().mockResolvedValue({ ok: true });
  getJSON.mockReset().mockImplementation(async (route) => {
    if (route === 'cms/speakerevents') return STORED;
    if (route.startsWith('cms/content?')) return { success: true, items: [] };
    if (route === 'cms/speaking-intake/senders') return { senders: [] };
    throw new Error(`unexpected route ${route}`);
  });
  fetchPublicSnapshotItems.mockReset().mockResolvedValue([{ id: 'event-102' }]);
  sessionizeResponse = async () => ({ ok: true, json: async () => SESSIONIZE });
  vi.stubGlobal(
    'fetch',
    vi.fn((...args) => sessionizeResponse(...args))
  );
});

const hubTabs = () => within(screen.getByRole('tablist', { name: 'Speaking' }));
const selectedTab = () => hubTabs().getByRole('tab', { selected: true }).textContent;
const panel = () => within(screen.getByRole('tabpanel'));

describe('the header and tabs', () => {
  it('names the hub in the header and Sessionize in its info card, and offers six tabs with Settings last', () => {
    render(<SpeakingEventsPage />);
    expect(screen.getByRole('heading', { level: 1, name: 'Speaking' })).toBeTruthy();
    // The page's sentence is one press away, in the card beside the title (#1951).
    fireEvent.click(screen.getByRole('button', { name: /Speaking$/ }));
    expect(screen.getByText('Sessionize', { selector: 'strong' })).toBeTruthy();
    expect(
      hubTabs()
        .getAllByRole('tab')
        .map((tab) => tab.textContent)
    ).toEqual(['Upcoming', 'Past', 'Sources', 'Publishing', 'Future Events', 'Settings']);
  });

  it.each([
    ['upcoming', 'Upcoming'],
    ['past', 'Past'],
    ['sources', 'Sources'],
    ['publishing', 'Publishing'],
    ['settings', 'Settings'],
  ])('deep-links ?tab=%s to the %s tab', (tab, label) => {
    searchParams = `tab=${tab}`;
    render(<SpeakingEventsPage />);
    expect(selectedTab()).toBe(label);
  });

  it.each([
    ['sessionize', 'Sources'],
    ['sync', 'Sources'],
    ['snapshot', 'Publishing'],
    ['speaker', 'Settings'],
    ['constructor', 'Upcoming'],
    ['no-such-tab', 'Upcoming'],
  ])('sends the moved or unknown tab id %s to %s', (tab, label) => {
    searchParams = `tab=${tab}`;
    render(<SpeakingEventsPage />);
    expect(selectedTab()).toBe(label);
  });

  it('writes the tab to the URL when one is clicked, and not for the active tab', () => {
    render(<SpeakingEventsPage />);
    fireEvent.click(hubTabs().getByRole('tab', { name: 'Sources' }));
    expect(setSearchParams).toHaveBeenCalledWith({ tab: 'sources' });
    setSearchParams.mockClear();
    fireEvent.click(hubTabs().getByRole('tab', { name: 'Upcoming' }));
    expect(setSearchParams).not.toHaveBeenCalled();
  });
});

describe('Upcoming and Past', () => {
  it('shows a loading state, then future Sessionize and manual rows on Upcoming', async () => {
    render(<SpeakingEventsPage />);
    expect(panel().getByText(/Loading upcoming sessions/)).toBeTruthy();
    expect(await panel().findByText('Future Conf')).toBeTruthy();
    expect(panel().getByText('Local Meetup')).toBeTruthy();
    expect(panel().queryByText('Old Conf')).toBeNull();
    expect(fetch).toHaveBeenCalledWith('https://sessionize.com/api/speaker/json/speaker-42');
  });

  it('gives every delete control its own accessible name, naming its row', async () => {
    searchParams = 'tab=past';
    render(<SpeakingEventsPage />);
    await panel().findByText('Old Conf');
    const names = panel()
      .getAllByRole('button', { name: /^Delete / })
      .map((button) => button.getAttribute('aria-label'));
    expect(names.length).toBeGreaterThan(0);
    expect(new Set(names).size).toBe(names.length);
    expect(names.some((name) => name.includes('Old Conf'))).toBe(true);
  });

  it('shows delivered sessions on Past with their slides link', async () => {
    searchParams = 'tab=past';
    render(<SpeakingEventsPage />);
    expect(await panel().findByText('Old Conf')).toBeTruthy();
    expect(panel().queryByText('Future Conf')).toBeNull();
    expect(panel().getByRole('link', { name: 'Slides' }).getAttribute('href')).toBe(
      'https://slides.example/old'
    );
  });

  it('opens the enrich form from a row', async () => {
    render(<SpeakingEventsPage />);
    fireEvent.click(await panel().findByRole('button', { name: /Enrich/ }));
    expect(panel().getByText('New Override')).toBeTruthy();
    expect(panel().getByText(/Sessionize #101/)).toBeTruthy();
  });

  it('titles a manual entry as one, not as an override of a Sessionize row', async () => {
    searchParams = 'tab=sources';
    render(<SpeakingEventsPage />);
    fireEvent.click(await panel().findByRole('button', { name: /Manual Entry/ }));
    expect(panel().getByText('New Manual Entry')).toBeTruthy();
    expect(panel().queryByText('New Override')).toBeNull();
  });
});

describe('a talk in the Pipeline (#1886)', () => {
  const PIECE = {
    id: 'piece-1',
    title: 'Example Talk recap',
    contentStatus: 'drafting',
    originRef: { page: 'speaking', id: 'event-102', part: null, label: 'Old Conf' },
  };

  it('opens the linked talk on the tab its date puts it on, with its pieces', async () => {
    searchParams = 'talk=event-102';
    getJSON.mockImplementation(async (route) => {
      if (route === 'cms/speakerevents') return STORED;
      if (route.startsWith('cms/content?')) return { success: true, items: [PIECE] };
      throw new Error(`unexpected route ${route}`);
    });
    render(<SpeakingEventsPage />);
    await waitFor(() =>
      expect(setSearchParams).toHaveBeenCalledWith({ tab: 'past', talk: 'event-102' })
    );
    const pipeline = await screen.findByTestId('record-pipeline');
    expect(await within(pipeline).findByText('Example Talk recap')).toBeTruthy();
    expect(getJSON).toHaveBeenCalledWith(
      'cms/content?originPage=speaking&originId=event-102&sort=updatedAt&limit=500'
    );
  });

  it('drops the talk parameter once the linked editor closes, and the link works again', async () => {
    searchParams = 'tab=past&talk=event-102';
    getJSON.mockImplementation(async (route) => {
      if (route === 'cms/speakerevents') return STORED;
      if (route.startsWith('cms/content?')) return { success: true, items: [] };
      throw new Error(`unexpected route ${route}`);
    });
    const { rerender } = render(<SpeakingEventsPage />);
    await screen.findByTestId('record-pipeline');
    expect(setSearchParams).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(setSearchParams).toHaveBeenCalled());
    const [update] = setSearchParams.mock.calls.at(-1);
    expect(update(new URLSearchParams('tab=past&talk=event-102')).toString()).toBe('tab=past');
    await waitFor(() => expect(screen.queryByTestId('record-pipeline')).toBeNull());

    // The same link opens the talk again once the parameter has been dropped.
    searchParams = 'tab=past';
    rerender(<SpeakingEventsPage />);
    searchParams = 'tab=past&talk=event-102';
    rerender(<SpeakingEventsPage />);
    expect(await screen.findByTestId('record-pipeline')).toBeTruthy();
  });

  it('starts a draft for a manual talk, with the talk as its origin', async () => {
    postJSON.mockResolvedValue({ ok: true, draft: { id: 'draft-1' } });
    render(<SpeakingEventsPage />);
    fireEvent.click(await panel().findByRole('button', { name: 'Edit' }));
    const pipeline = await screen.findByTestId('record-pipeline');
    fireEvent.click(
      within(pipeline).getByRole('button', { name: 'Draft a piece for Local Meetup' })
    );
    fireEvent.change(screen.getByLabelText('Working title'), {
      target: { value: 'What the meetup asked' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create draft' }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith('cms/drafts', {
        fields: { title: 'What the meetup asked', tags: [] },
        originRef: { page: 'speaking', id: 'manual-1' },
      })
    );
    expect(navigate).toHaveBeenCalledWith('/admin/drafts?draft=draft-1');
    // The talk's own form was not saved by the hand-off's submit.
    expect(postJSON).not.toHaveBeenCalledWith('upsertSpeakerEvent', expect.anything());
  });

  it('asks for a save first on a talk that has no stored record yet', async () => {
    render(<SpeakingEventsPage />);
    fireEvent.click(await panel().findByRole('button', { name: /Enrich/ }));
    expect(panel().getByText(/Save this talk first/)).toBeTruthy();
    expect(screen.queryByTestId('record-pipeline')).toBeNull();
  });
});

describe('a talk’s technologies', () => {
  /**
   * A store that keeps what the form saves, so the next read answers it. A
   * save is a merge, as on the server: a key the form leaves out keeps its
   * stored value.
   */
  function rememberSaves(items = STORED.items) {
    let stored = items;
    getJSON.mockImplementation(async (route) => {
      if (route === 'cms/speakerevents') return { items: stored };
      if (route.startsWith('cms/content?')) return { success: true, items: [] };
      throw new Error(`unexpected route ${route}`);
    });
    postJSON.mockImplementation(async (route, body) => {
      if (route === 'upsertSpeakerEvent') {
        stored = stored.map((item) => (item.id === body.docId ? { ...item, ...body.data } : item));
      }
      return { ok: true };
    });
  }

  const field = () => within(panel().getByRole('group', { name: 'Technologies' }));
  const ticked = () =>
    field()
      .getAllByRole('checkbox')
      .filter((box) => box.checked)
      .map((box) => box.closest('label').textContent);
  const savedData = () =>
    postJSON.mock.calls.filter(([route]) => route === 'upsertSpeakerEvent').at(-1)?.[1];

  it('saves the ones ticked on the form, and shows them ticked when the talk is opened again', async () => {
    rememberSaves();
    render(<SpeakingEventsPage />);
    fireEvent.click(await panel().findByRole('button', { name: 'Edit' }));
    // A talk saved before the field existed opens with none.
    expect(ticked()).toEqual([]);
    fireEvent.click(field().getByRole('checkbox', { name: 'Terraform' }));
    fireEvent.click(field().getByRole('checkbox', { name: 'Azure' }));
    expect(panel().getByText('Unsaved changes')).toBeTruthy();
    fireEvent.click(panel().getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(savedData()).toBeTruthy());
    expect(savedData()).toMatchObject({
      docId: 'manual-1',
      merge: true,
      data: { technologies: ['Azure', 'Terraform'] },
    });
    // The form closes once the save lands and the list has been read again.
    await waitFor(() => expect(panel().queryByRole('group', { name: 'Technologies' })).toBeNull());

    fireEvent.click(await panel().findByRole('button', { name: 'Edit' }));
    expect(ticked()).toEqual(['Azure', 'Terraform']);
  });

  // The form sends the list only when it was changed. A server that does not
  // know the field yet refuses a save that names it, and the browser's code
  // can be live before the server's.
  const sentKey = () => Object.hasOwn(savedData().data, 'technologies');
  /** The stored talks, with the manual one naming two technologies. */
  const withTechnologies = () =>
    STORED.items.map((item) =>
      item.id === 'manual-1' ? { ...item, technologies: ['Azure', 'Terraform'] } : item
    );

  it('saves an older talk with nothing ticked without naming the field at all', async () => {
    rememberSaves();
    render(<SpeakingEventsPage />);
    fireEvent.click(await panel().findByRole('button', { name: 'Edit' }));
    fireEvent.click(panel().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(savedData()).toBeTruthy());
    expect(sentKey()).toBe(false);
    // Its other fields are sent as they were: nothing is filled in for it.
    expect(savedData().data).toMatchObject({ eventName: 'Local Meetup', topic: null });
  });

  it('leaves the field out when a talk that names some is saved with another field changed', async () => {
    rememberSaves(withTechnologies());
    render(<SpeakingEventsPage />);
    fireEvent.click(await panel().findByRole('button', { name: 'Edit' }));
    expect(ticked()).toEqual(['Azure', 'Terraform']);
    fireEvent.change(panel().getByLabelText('Topic'), { target: { value: 'Example Topic' } });
    fireEvent.click(panel().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(savedData()).toBeTruthy());
    expect(sentKey()).toBe(false);
    expect(savedData().data.topic).toBe('Example Topic');
    // The stored list is untouched by the merge: it is still there on reopening.
    await waitFor(() => expect(panel().queryByRole('group', { name: 'Technologies' })).toBeNull());
    fireEvent.click(await panel().findByRole('button', { name: 'Edit' }));
    expect(ticked()).toEqual(['Azure', 'Terraform']);
  });

  it('marks the form unsaved when a box changes, and sends the new list when one is added', async () => {
    rememberSaves(withTechnologies());
    render(<SpeakingEventsPage />);
    fireEvent.click(await panel().findByRole('button', { name: 'Edit' }));
    expect(panel().queryByText('Unsaved changes')).toBeNull();
    fireEvent.click(field().getByRole('checkbox', { name: 'Docker' }));
    expect(panel().getByText('Unsaved changes')).toBeTruthy();
    // Unticking it again leaves the form as it was opened.
    fireEvent.click(field().getByRole('checkbox', { name: 'Docker' }));
    expect(panel().queryByText('Unsaved changes')).toBeNull();
    fireEvent.click(field().getByRole('checkbox', { name: 'Docker' }));
    fireEvent.click(panel().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(savedData()).toBeTruthy());
    expect(savedData().data.technologies).toEqual(['Azure', 'Terraform', 'Docker']);
  });

  it('sends an empty list when the last box is unticked, and the talk reopens with none', async () => {
    rememberSaves(withTechnologies());
    render(<SpeakingEventsPage />);
    fireEvent.click(await panel().findByRole('button', { name: 'Edit' }));
    fireEvent.click(field().getByRole('checkbox', { name: 'Azure' }));
    fireEvent.click(field().getByRole('checkbox', { name: 'Terraform' }));
    fireEvent.click(panel().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(savedData()).toBeTruthy());
    expect(savedData().data.technologies).toEqual([]);
    await waitFor(() => expect(panel().queryByRole('group', { name: 'Technologies' })).toBeNull());
    fireEvent.click(await panel().findByRole('button', { name: 'Edit' }));
    expect(ticked()).toEqual([]);
  });

  it('leaves the field out for a new talk with none ticked, and sends it for one with a box ticked', async () => {
    rememberSaves();
    searchParams = 'tab=sources';
    render(<SpeakingEventsPage />);
    fireEvent.click(await panel().findByRole('button', { name: /Manual Entry/ }));
    fireEvent.change(panel().getByLabelText('Event Name *'), { target: { value: 'Example Talk' } });
    fireEvent.click(panel().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(savedData()).toBeTruthy());
    expect(savedData().data.eventName).toBe('Example Talk');
    expect(sentKey()).toBe(false);

    await waitFor(() => expect(panel().queryByRole('group', { name: 'Technologies' })).toBeNull());
    postJSON.mockClear();
    fireEvent.click(await panel().findByRole('button', { name: /Manual Entry/ }));
    fireEvent.change(panel().getByLabelText('Event Name *'), {
      target: { value: 'Another Example Talk' },
    });
    fireEvent.click(field().getByRole('checkbox', { name: 'GitHub' }));
    fireEvent.click(panel().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(savedData()).toBeTruthy());
    expect(savedData().data).toMatchObject({
      eventName: 'Another Example Talk',
      technologies: ['Github'],
    });
  });

  it('shows the server’s own sentence when a save is refused, and keeps the form open', async () => {
    // What a server that does not know the field yet answers to a save that names it.
    rememberSaves();
    postJSON.mockRejectedValue(new Error('Unknown speaker event field(s): technologies'));
    render(<SpeakingEventsPage />);
    fireEvent.click(await panel().findByRole('button', { name: 'Edit' }));
    fireEvent.click(field().getByRole('checkbox', { name: 'Azure' }));
    fireEvent.click(panel().getByRole('button', { name: 'Save' }));
    const alert = await panel().findByRole('alert');
    expect(alert.textContent).toContain(
      'Save failed: Unknown speaker event field(s): technologies'
    );
    // Nothing typed or ticked is lost.
    expect(ticked()).toEqual(['Azure']);
  });
});

describe('Sources', () => {
  it('asks about two manual entries that look like one event, past ones too', async () => {
    searchParams = 'tab=sources';
    const twin = (id, eventName) => ({ id, eventName, date: isoDaysFromToday(-20) });
    const items = [...STORED.items, twin('a', 'Example Meetup'), twin('b', 'Example Meetup Night')];
    getJSON.mockImplementation(async () => ({ items }));
    render(<SpeakingEventsPage />);
    const asked = within(await panel().findByRole('region', { name: 'Possible duplicates' }));
    expect(asked.getAllByText('Are these the same event?')).toHaveLength(1);
  });

  it('names the entry in the question before a delete', async () => {
    searchParams = 'tab=sources';
    render(<SpeakingEventsPage />);
    fireEvent.click(
      await panel().findByRole('button', { name: 'Delete manual entry Local Meetup' })
    );
    expect(screen.getByText(/^“Local Meetup”, /)).toBeInTheDocument();
  });

  it('saves a manual entry’s status from its row, without opening the form', async () => {
    searchParams = 'tab=sources';
    render(<SpeakingEventsPage />);
    fireEvent.change(await panel().findByRole('combobox', { name: 'Status of Local Meetup' }), {
      target: { value: 'proposed' },
    });
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith(
        'upsertSpeakerEvent',
        expect.objectContaining({ docId: 'manual-1', data: { status: 'proposed' } })
      )
    );
    expect(panel().queryByText('Edit Event')).toBeNull();
  });

  it('says what a sync would create before it runs', async () => {
    searchParams = 'tab=sources';
    render(<SpeakingEventsPage />);
    expect(await panel().findByText(/A sync would create 1 record/)).toBeTruthy();
    expect(panel().getByText('Future Conf')).toBeTruthy();
    // Was "Manual Entries — Stored Only" (#1951: three words at most).
    expect(panel().getByRole('heading', { name: 'Manual entries (1)' })).toBeTruthy();
  });

  it('syncs the missing event and re-reads the store', async () => {
    searchParams = 'tab=sources';
    render(<SpeakingEventsPage />);
    await panel().findByText(/A sync would create/);
    fireEvent.click(panel().getByRole('button', { name: /Sync from Sessionize/ }));
    expect(await panel().findByText(/Sync complete/)).toBeTruthy();
    expect(postJSON).toHaveBeenCalledWith(
      'upsertSpeakerEvent',
      expect.objectContaining({ docId: 'event-101', merge: false })
    );
    expect(getJSON).toHaveBeenCalledTimes(2);
  });
});

describe('per-tab loading and error isolation', () => {
  it('shows a Sessionize failure with Try again on Upcoming, and recovers', async () => {
    sessionizeResponse = async () => ({ ok: false, status: 503 });
    render(<SpeakingEventsPage />);
    const alert = await panel().findByRole('alert');
    expect(alert.textContent).toContain('Failed to load Sessionize: Sessionize HTTP 503');

    sessionizeResponse = async () => ({ ok: true, json: async () => SESSIONIZE });
    fireEvent.click(within(alert).getByRole('button', { name: /Try again/ }));
    expect(await panel().findByText('Future Conf')).toBeTruthy();
    expect(panel().queryByRole('alert')).toBeNull();
  });

  it('keeps Publishing and Settings working when the stored overrides fail', async () => {
    // Only the stored event data fails; the Settings tab's email intake
    // sender list (#2163) is a separate read with its own error line.
    getJSON.mockImplementation(async (route) => {
      if (route === 'cms/speaking-intake/senders') return { senders: [] };
      throw new Error('store refused');
    });
    searchParams = 'tab=publishing';
    const { unmount } = render(<SpeakingEventsPage />);
    expect(await panel().findByText(/The public speaking page lists 1 event/)).toBeTruthy();
    expect((await panel().findByRole('alert')).textContent).toContain(
      'Failed to load stored event data: store refused'
    );
    expect(panel().getByRole('button', { name: /Publish snapshot/ })).toBeTruthy();
    unmount();

    searchParams = 'tab=settings';
    render(<SpeakingEventsPage />);
    expect(await panel().findByText('speaker-42')).toBeTruthy();
    // Only the list made from those reads says so; every other card works.
    for (const alert of await panel().findAllByRole('alert')) {
      expect(alert.textContent).toMatch(/could not be loaded|Failed to load stored event data/);
    }
    expect(panel().getByLabelText('Default view')).toBeEnabled();
    expect(panel().getByRole('button', { name: 'Save profile' })).toBeEnabled();
  });
});

describe('Upcoming when Sessionize is down, search, and the delete dialog', () => {
  it('still lists every stored row beside the Sessionize error', async () => {
    sessionizeResponse = async () => ({ ok: false, status: 503 });
    render(<SpeakingEventsPage />);
    expect((await panel().findByRole('alert')).textContent).toContain('Sessionize HTTP 503');
    expect(await panel().findByText('Local Meetup')).toBeTruthy();
  });

  it('filters the list by search text and by status', async () => {
    render(<SpeakingEventsPage />);
    await panel().findByText('Future Conf');
    fireEvent.change(panel().getByLabelText('Search sessions'), { target: { value: 'local' } });
    expect(panel().queryByText('Future Conf')).toBeNull();
    expect(panel().getByText('Local Meetup')).toBeTruthy();
    fireEvent.change(panel().getByLabelText('Search sessions'), { target: { value: '' } });
    fireEvent.change(panel().getByLabelText('Status'), { target: { value: 'accepted' } });
    expect(panel().getByText('Future Conf')).toBeTruthy();
    expect(panel().queryByText('Local Meetup')).toBeNull();
    fireEvent.change(panel().getByLabelText('Status'), { target: { value: 'declined' } });
    expect(panel().getByText('No sessions match these filters.')).toBeTruthy();
  });

  it('leaves out an entry declined over 30 days ago, says so, and shows it by its status', async () => {
    const entry = (over) => ({ date: isoDaysFromToday(10), status: 'declined', ...over });
    getJSON.mockImplementation(async (route) => {
      if (route === 'cms/speakerevents')
        return {
          items: [
            entry({
              id: 'manual-2',
              eventName: 'Long Gone Conf',
              updatedAt: '2020-01-05T10:00:00Z',
            }),
            entry({
              id: 'manual-3',
              eventName: 'Just Declined Conf',
              updatedAt: isoDaysFromToday(0),
            }),
          ],
        };
      return { success: true, items: [], senders: [] };
    });
    render(<SpeakingEventsPage />);
    expect(await panel().findByText('Just Declined Conf')).toBeTruthy();
    expect(panel().queryByText('Long Gone Conf')).toBeNull();
    expect(panel().getByText(/1 declined or not going entry is not listed/)).toBeTruthy();
    fireEvent.change(panel().getByLabelText('Status'), { target: { value: 'declined' } });
    expect(panel().getByText('Long Gone Conf')).toBeTruthy();
  });

  it('asks before a delete, through a dialog rather than window.confirm', async () => {
    searchParams = 'tab=past';
    render(<SpeakingEventsPage />);
    await panel().findByText('Old Conf');
    fireEvent.click(panel().getByRole('button', { name: /^Delete stored override for Old Conf/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Delete this stored event?')).toBeTruthy();
    expect(postJSON).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith('deleteSpeakerEvent', { docId: 'event-102' })
    );
  });
});

describe('Publishing and Settings', () => {
  it('does not assert snapshot/store drift when the public snapshot returns no rows', async () => {
    fetchPublicSnapshotItems.mockResolvedValue([]);
    searchParams = 'tab=publishing';
    render(<SpeakingEventsPage />);
    expect(await panel().findByText(/Would publish 1 event; 1 stored row not shown/)).toBeTruthy();
    expect(
      await panel().findByText(/cannot confirm whether it differs from stored events/)
    ).toBeTruthy();
    expect(panel().queryByText(/The snapshot and the store differ/)).toBeNull();
    expect(fetchPublicSnapshotItems).toHaveBeenCalledWith('speakerevents');
  });

  it('shows drift when both reads land and the snapshot count differs', async () => {
    fetchPublicSnapshotItems.mockResolvedValue([{ id: 'one' }, { id: 'two' }]);
    searchParams = 'tab=publishing';
    render(<SpeakingEventsPage />);
    expect(await panel().findByText(/Would publish 1 event; 1 stored row not shown/)).toBeTruthy();
    expect(await panel().findByText(/The snapshot and the store differ/)).toBeTruthy();
    expect(fetchPublicSnapshotItems).toHaveBeenCalledWith('speakerevents');
  });

  it('shows the speaker ID read-only and links to its one editor on Integrations', async () => {
    searchParams = 'tab=settings';
    render(<SpeakingEventsPage />);
    expect(await panel().findByText('speaker-42')).toBeTruthy();
    // Shown, never editable here: no input carries the id.
    expect(panel().queryByDisplayValue('speaker-42')).toBeNull();
    expect(await panel().findByRole('form', { name: 'Speaker profile' })).toBeTruthy();
    expect(
      panel()
        .getByRole('link', { name: /Integrations page’s Sessionize card/ })
        .getAttribute('href')
    ).toBe('/admin/integrations?tab=services&group=content');
  });
});
