/**
 * The session status pull-down of the talk form, drawn with its real editor
 * (useEventEditor) and the notices the tabs show (EditorNotices).
 *
 * What must hold: each session row offers "Same as the talk" and the talk
 * statuses; a session nobody touched is sent with no `status` key; a picked
 * status is sent; and the note that the server did not keep it appears only
 * when a status was sent and the stored talk came back without it. Every
 * event and session here is made up.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const postJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  postJSON: (...args) => postJSON(...args),
  getJSON: vi.fn(),
}));
// The pieces box under a stored talk is tested on SpeakingEventsPage.test.jsx.
vi.mock('./TalkPipeline', () => ({ default: () => null }));

const { default: EventForm } = await import('./EventForm');
const { default: useEventEditor } = await import('./useEventEditor');
const { EditorNotices } = await import('./TabParts');
const { SESSION_STATUS_NOT_KEPT } = await import('./sessionStatus');

/**
 * A stand-in for the page's stored talks. `keepsStatus` is the server: one
 * that stores a session's status, or today's, which drops the key.
 */
function makeStore({ keepsStatus }) {
  const store = { data: [], refresh: null, listeners: new Set() };
  store.refresh = vi.fn(async () => {
    const [, body] = postJSON.mock.calls.at(-1);
    const sessions = body.data.sessions.map((session) => {
      const { status, ...rest } = session;
      return keepsStatus && status ? { ...rest, status } : rest;
    });
    store.data = [{ _docId: body.docId, name: body.data.name, sessions }];
    store.listeners.forEach((listener) => listener());
    return true;
  });
  return store;
}

/** The talk form on a new manual entry, with the page's notices above it. */
function Harness({ store }) {
  const [, redraw] = React.useReducer((n) => n + 1, 0);
  React.useEffect(() => {
    store.listeners.add(redraw);
    return () => store.listeners.delete(redraw);
  }, [store]);
  const editor = useEventEditor(store);
  return (
    <>
      <EditorNotices editor={editor} />
      {editor.isOpen ? (
        <EventForm editor={editor} />
      ) : (
        <button type="button" onClick={editor.openManual}>
          Add a talk
        </button>
      )}
    </>
  );
}

/** Open the form, name the talk and add one session called "Example Session". */
function openWithSession(store) {
  render(<Harness store={store} />);
  fireEvent.click(screen.getByRole('button', { name: 'Add a talk' }));
  fireEvent.change(screen.getByLabelText(/Event name/), { target: { value: 'Example Conf' } });
  const sessions = screen.getByRole('group', { name: 'Sessions' });
  fireEvent.click(within(sessions).getByRole('button', { name: 'Add a session' }));
  fireEvent.change(screen.getByLabelText('Session title'), {
    target: { value: 'Example Session' },
  });
}

async function save() {
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add a talk' })).toBeVisible());
  return postJSON.mock.calls.at(-1)[1].data.sessions;
}

const note = () => screen.queryByText(SESSION_STATUS_NOT_KEPT);

beforeEach(() => {
  postJSON.mockReset().mockResolvedValue({ ok: true });
});

describe('the session status pull-down', () => {
  it('offers "Same as the talk" first, then the talk statuses, and starts on "Same as the talk"', () => {
    openWithSession(makeStore({ keepsStatus: false }));
    const select = screen.getByLabelText('Session status');
    expect(select.value).toBe('');
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent)
    ).toEqual(['Same as the talk', 'Idea', 'Proposed', 'Accepted', 'Declined', 'Delivered']);
  });

  it('sends a session nobody touched with no status key, and says nothing afterwards', async () => {
    openWithSession(makeStore({ keepsStatus: false }));
    const sessions = await save();
    expect(sessions).toEqual([
      { title: 'Example Session', abstract: '', slidesUrl: null, videoUrl: null },
    ]);
    expect(note()).not.toBeInTheDocument();
  });

  it('sends the status that was picked, and says so when the server did not keep it', async () => {
    openWithSession(makeStore({ keepsStatus: false }));
    fireEvent.change(screen.getByLabelText('Session status'), { target: { value: 'proposed' } });
    const sessions = await save();
    expect(sessions[0]).toMatchObject({ title: 'Example Session', status: 'proposed' });
    expect(note()).toBeInTheDocument();

    fireEvent.click(
      within(note().closest('[role="status"], [role="alert"], div')).getByRole('button', {
        name: 'Dismiss',
      })
    );
    expect(note()).not.toBeInTheDocument();
  });

  it('says nothing when the server kept the status', async () => {
    openWithSession(makeStore({ keepsStatus: true }));
    fireEvent.change(screen.getByLabelText('Session status'), { target: { value: 'declined' } });
    const sessions = await save();
    expect(sessions[0].status).toBe('declined');
    expect(note()).not.toBeInTheDocument();
  });

  it('decides once, after the save: a later change to the talk from elsewhere does not raise the note', async () => {
    const store = makeStore({ keepsStatus: true });
    openWithSession(store);
    fireEvent.change(screen.getByLabelText('Session status'), { target: { value: 'accepted' } });
    await save();
    expect(note()).not.toBeInTheDocument();
    // Someone else then stores the talk without the status.
    act(() => {
      store.data = store.data.map((doc) => ({ ...doc, sessions: [{ title: 'Example Session' }] }));
      store.listeners.forEach((listener) => listener());
    });
    expect(note()).not.toBeInTheDocument();
  });

  it('takes the note away when the next save starts', async () => {
    const store = makeStore({ keepsStatus: false });
    openWithSession(store);
    fireEvent.change(screen.getByLabelText('Session status'), { target: { value: 'proposed' } });
    await save();
    expect(note()).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add a talk' }));
    fireEvent.change(screen.getByLabelText(/Event name/), { target: { value: 'Second Conf' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(note()).not.toBeInTheDocument());
  });

  it('sends no status key once the pick is put back on "Same as the talk"', async () => {
    openWithSession(makeStore({ keepsStatus: false }));
    const select = screen.getByLabelText('Session status');
    fireEvent.change(select, { target: { value: 'proposed' } });
    fireEvent.change(select, { target: { value: '' } });
    const sessions = await save();
    expect(sessions[0]).not.toHaveProperty('status');
    expect(note()).not.toBeInTheDocument();
  });
});
