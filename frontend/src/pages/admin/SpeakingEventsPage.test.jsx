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

import { navItemById } from '@/config/adminNav';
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
/** The talk form, which takes the whole page while it is open. */
const form = () => within(screen.getByRole('form'));
const formClosed = () => waitFor(() => expect(screen.queryByRole('form')).toBeNull());
const UNSAVED = 'You have changes that aren’t saved.';
const editMeetup = async () =>
  fireEvent.click(await panel().findByRole('button', { name: 'Edit Local Meetup' }));

describe('the header and tabs', () => {
  it('says what the page is for under its name, holds the rest in the card beside it, and offers six tabs with Settings last', () => {
    render(<SpeakingEventsPage />);
    expect(screen.getByRole('heading', { level: 1, name: 'Speaking' })).toBeTruthy();
    expect(screen.getByText(navItemById('speaking').description)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'How this works: Speaking' }));
    expect(screen.getByText(/^Update from Sessionize adds the talks listed there/)).toBeTruthy();
    expect(
      hubTabs()
        .getAllByRole('tab')
        .map((tab) => tab.textContent)
    ).toEqual(['Coming up', 'Past', 'Sources', 'Publishing', 'Events to apply to', 'Settings']);
  });

  it.each([
    ['upcoming', 'Coming up'],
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
    ['constructor', 'Coming up'],
    ['no-such-tab', 'Coming up'],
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
    fireEvent.click(hubTabs().getByRole('tab', { name: 'Coming up' }));
    expect(setSearchParams).not.toHaveBeenCalled();
  });
});

describe('Coming up and Past', () => {
  it('shows a loading state, then future Sessionize and added rows on Coming up, soonest first', async () => {
    render(<SpeakingEventsPage />);
    expect(panel().getByText(/Loading your talks/)).toBeTruthy();
    expect(await panel().findByText('Future Conf')).toBeTruthy();
    expect(panel().getByText('Local Meetup')).toBeTruthy();
    expect(panel().queryByText('Old Conf')).toBeNull();
    // One list by date, wherever a talk came from.
    expect(
      within(panel().getByRole('list', { name: 'Talks coming up' }))
        .getAllByRole('heading')
        .map((heading) => heading.textContent)
    ).toEqual(['Local Meetup', 'Future Conf']);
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

  it('opens a Sessionize talk’s form in place of the page, and comes back to the same button', async () => {
    render(<SpeakingEventsPage />);
    const edit = await panel().findByRole('button', { name: 'Edit Future Conf' });
    edit.focus();
    fireEvent.click(edit);
    const heading = screen.getByRole('heading', { level: 1, name: 'Future Conf' });
    expect(heading).toHaveFocus();
    expect(screen.getByRole('form', { name: 'Add a talk' })).toBeTruthy();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(form().getByText(/The name and date come from Sessionize/)).toHaveTextContent('101');
    fireEvent.click(form().getByRole('button', { name: 'Cancel' }));
    await formClosed();
    expect(edit).toHaveFocus();
  });

  it('adds a talk by hand from the header, with its own name and date', async () => {
    render(<SpeakingEventsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Add a talk' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Add a talk' })).toBeTruthy();
    expect(form().getByLabelText('Event name')).toBeTruthy();
    expect(form().queryByText(/come from Sessionize/)).toBeNull();
  });

  it('shows the visitor’s card as it is typed, and says when a talk stays off the site', async () => {
    render(<SpeakingEventsPage />);
    await editMeetup();
    const preview = within(screen.getByTestId('talk-preview'));
    fireEvent.change(form().getByLabelText('What it’s about'), {
      target: { value: 'How a small team runs three clouds.' },
    });
    expect(preview.getByText('How a small team runs three clouds.')).toBeTruthy();
    const onPage = form().getByRole('switch', { name: 'On your Speaking page' });
    expect(onPage).not.toBeChecked();
    expect(onPage).toHaveAccessibleDescription('Only you can see this talk.');
    fireEvent.change(form().getByLabelText('Status'), { target: { value: 'accepted' } });
    fireEvent.click(onPage);
    expect(onPage).toHaveAccessibleDescription('Visitors can see this talk.');
  });

  it('says after a save that visitors get the change once it is published', async () => {
    render(<SpeakingEventsPage />);
    await editMeetup();
    fireEvent.change(form().getByLabelText('Status'), { target: { value: 'accepted' } });
    fireEvent.click(form().getByRole('switch', { name: 'On your Speaking page' }));
    fireEvent.click(form().getByRole('button', { name: 'Save' }));
    const saved = (await screen.findByText('Saved.')).closest('[role="status"]');
    expect(saved).toHaveTextContent('Publish to show the change on your Speaking page.');
    expect(within(saved).getByRole('button', { name: 'Publish' })).toBeTruthy();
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
    await editMeetup();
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
    fireEvent.click(await panel().findByRole('button', { name: 'Edit Future Conf' }));
    expect(screen.getByText(/Save this talk first/)).toBeTruthy();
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

  const field = () => within(form().getByRole('group', { name: 'Technologies' }));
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
    await editMeetup();
    // A talk saved before the field existed opens with none.
    expect(ticked()).toEqual([]);
    fireEvent.click(field().getByRole('checkbox', { name: 'Terraform' }));
    fireEvent.click(field().getByRole('checkbox', { name: 'Azure' }));
    expect(form().getByText(UNSAVED)).toBeTruthy();
    fireEvent.click(form().getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(savedData()).toBeTruthy());
    expect(savedData()).toMatchObject({
      docId: 'manual-1',
      merge: true,
      data: { technologies: ['Azure', 'Terraform'] },
    });
    // The form closes once the save lands and the list has been read again.
    await formClosed();

    await editMeetup();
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
    await editMeetup();
    fireEvent.click(form().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(savedData()).toBeTruthy());
    expect(sentKey()).toBe(false);
    // Its other fields are sent as they were: nothing is filled in for it.
    expect(savedData().data).toMatchObject({ eventName: 'Local Meetup', topic: null });
  });

  it('leaves the field out when a talk that names some is saved with another field changed', async () => {
    rememberSaves(withTechnologies());
    render(<SpeakingEventsPage />);
    await editMeetup();
    expect(ticked()).toEqual(['Azure', 'Terraform']);
    fireEvent.change(form().getByLabelText('Topic'), { target: { value: 'Example Topic' } });
    fireEvent.click(form().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(savedData()).toBeTruthy());
    expect(sentKey()).toBe(false);
    expect(savedData().data.topic).toBe('Example Topic');
    // The stored list is untouched by the merge: it is still there on reopening.
    await formClosed();
    await editMeetup();
    expect(ticked()).toEqual(['Azure', 'Terraform']);
  });

  it('marks the form unsaved when a box changes, and sends the new list when one is added', async () => {
    rememberSaves(withTechnologies());
    render(<SpeakingEventsPage />);
    await editMeetup();
    expect(form().queryByText(UNSAVED)).toBeNull();
    fireEvent.click(field().getByRole('checkbox', { name: 'Docker' }));
    expect(form().getByText(UNSAVED)).toBeTruthy();
    // Unticking it again leaves the form as it was opened.
    fireEvent.click(field().getByRole('checkbox', { name: 'Docker' }));
    expect(form().queryByText(UNSAVED)).toBeNull();
    fireEvent.click(field().getByRole('checkbox', { name: 'Docker' }));
    fireEvent.click(form().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(savedData()).toBeTruthy());
    expect(savedData().data.technologies).toEqual(['Azure', 'Terraform', 'Docker']);
  });

  it('sends an empty list when the last box is unticked, and the talk reopens with none', async () => {
    rememberSaves(withTechnologies());
    render(<SpeakingEventsPage />);
    await editMeetup();
    fireEvent.click(field().getByRole('checkbox', { name: 'Azure' }));
    fireEvent.click(field().getByRole('checkbox', { name: 'Terraform' }));
    fireEvent.click(form().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(savedData()).toBeTruthy());
    expect(savedData().data.technologies).toEqual([]);
    await formClosed();
    await editMeetup();
    expect(ticked()).toEqual([]);
  });

  it('leaves the field out for a new talk with none ticked, and sends it for one with a box ticked', async () => {
    rememberSaves();
    searchParams = 'tab=sources';
    render(<SpeakingEventsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Add a talk' }));
    fireEvent.change(form().getByLabelText('Event name'), { target: { value: 'Example Talk' } });
    fireEvent.click(form().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(savedData()).toBeTruthy());
    expect(savedData().data.eventName).toBe('Example Talk');
    expect(sentKey()).toBe(false);

    await formClosed();
    postJSON.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Add a talk' }));
    fireEvent.change(form().getByLabelText('Event name'), {
      target: { value: 'Another Example Talk' },
    });
    fireEvent.click(field().getByRole('checkbox', { name: 'GitHub' }));
    fireEvent.click(form().getByRole('button', { name: 'Save' }));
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
    await editMeetup();
    fireEvent.click(field().getByRole('checkbox', { name: 'Azure' }));
    fireEvent.click(form().getByRole('button', { name: 'Save' }));
    // The talk's Live pieces box is on the same form and has an alert of its
    // own when its list cannot be read, so the save's alert is found by its words.
    const savedAlert = () =>
      screen
        .getAllByRole('alert')
        .find((entry) => entry.textContent.includes('This was not saved'));
    await waitFor(() => expect(savedAlert()).toBeTruthy());
    const alert = savedAlert();
    expect(alert.textContent).toContain(
      'This was not saved: Unknown speaker event field(s): technologies'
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
    fireEvent.click(await panel().findByRole('button', { name: 'Delete Local Meetup' }));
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
    expect(screen.queryByRole('form')).toBeNull();
  });

  it('says what an update would add before it runs', async () => {
    searchParams = 'tab=sources';
    render(<SpeakingEventsPage />);
    expect(await panel().findByText(/An update would add 1 talk/)).toBeTruthy();
    expect(panel().getByText('Future Conf')).toBeTruthy();
    expect(panel().getByRole('heading', { name: 'Added by hand (1)' })).toBeTruthy();
  });

  it('updates from the header, adds the missing talk and reads the store again', async () => {
    searchParams = 'tab=sources';
    render(<SpeakingEventsPage />);
    await panel().findByText(/An update would add/);
    fireEvent.click(screen.getByRole('button', { name: 'Update from Sessionize' }));
    expect(await panel().findByText(/^Updated from Sessionize/)).toBeTruthy();
    expect(postJSON).toHaveBeenCalledWith(
      'upsertSpeakerEvent',
      expect.objectContaining({ docId: 'event-101', merge: false })
    );
    expect(getJSON).toHaveBeenCalledTimes(2);
  });
});

describe('per-tab loading and error isolation', () => {
  it('shows a Sessionize failure with Try again on Coming up, and recovers', async () => {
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
    expect(panel().getByRole('button', { name: 'Publish' })).toBeTruthy();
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

describe('Coming up when Sessionize is down, search, and the delete dialog', () => {
  it('still lists every stored row beside the Sessionize error', async () => {
    sessionizeResponse = async () => ({ ok: false, status: 503 });
    render(<SpeakingEventsPage />);
    expect((await panel().findByRole('alert')).textContent).toContain('Sessionize HTTP 503');
    expect(await panel().findByText('Local Meetup')).toBeTruthy();
  });

  it('filters the list by search text and by status', async () => {
    render(<SpeakingEventsPage />);
    await panel().findByText('Future Conf');
    fireEvent.change(panel().getByLabelText('Search your talks'), { target: { value: 'local' } });
    expect(panel().queryByText('Future Conf')).toBeNull();
    expect(panel().getByText('Local Meetup')).toBeTruthy();
    fireEvent.change(panel().getByLabelText('Search your talks'), { target: { value: '' } });
    const chips = within(panel().getByRole('group', { name: 'Status' }));
    // Only the statuses the talks here have, so no chip leads to an empty list.
    expect(chips.getAllByRole('button').map((chip) => chip.textContent)).toEqual([
      'All',
      'Idea',
      'Accepted',
    ]);
    fireEvent.click(chips.getByRole('button', { name: 'Accepted' }));
    expect(panel().getByText('Future Conf')).toBeTruthy();
    expect(panel().queryByText('Local Meetup')).toBeNull();
    fireEvent.change(panel().getByLabelText('Search your talks'), { target: { value: 'local' } });
    expect(panel().getByText('No talks match.')).toBeTruthy();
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
    expect(
      panel().getByText(/^One talk you were declined for or are not going to is not listed/)
    ).toBeTruthy();
    fireEvent.click(panel().getByRole('button', { name: 'Declined' }));
    expect(panel().getByText('Long Gone Conf')).toBeTruthy();
  });

  it('asks before a delete, through a dialog rather than window.confirm', async () => {
    searchParams = 'tab=past';
    render(<SpeakingEventsPage />);
    await panel().findByText('Old Conf');
    fireEvent.click(panel().getByRole('button', { name: /^Delete what you added to Old Conf/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Delete this talk?')).toBeTruthy();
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
    expect(await panel().findByText(/came back empty, so it can.t be compared/)).toBeTruthy();
    expect(panel().queryByText(/The public page is behind what is saved here/)).toBeNull();
    expect(fetchPublicSnapshotItems).toHaveBeenCalledWith('speakerevents');
  });

  it('shows drift when both reads land and the snapshot count differs', async () => {
    fetchPublicSnapshotItems.mockResolvedValue([{ id: 'one' }, { id: 'two' }]);
    searchParams = 'tab=publishing';
    render(<SpeakingEventsPage />);
    expect(await panel().findByText(/Would publish 1 event; 1 stored row not shown/)).toBeTruthy();
    expect(await panel().findByText(/The public page is behind what is saved here/)).toBeTruthy();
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
