/**
 * The AI writer on /admin/drafts (ADR 0053): a draft from a web link, a better
 * version that changes nothing until it is used, and references the owner
 * ticks. The drafts, notes and pages are made up.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DraftsPage from './DraftsPage';

const getJSON = vi.fn();
const postJSON = vi.fn();
const sendJSON = vi.fn();
const runJob = vi.fn();
const brain = { enabled: false };

vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));
vi.mock('@/hooks/useBrainAccess', () => ({ useBrainAccess: () => brain }));
const toast = vi.fn();
vi.mock('@/components/ui/use-toast', () => ({
  useToast: () => ({ toast: (...args) => toast(...args) }),
}));
vi.mock('@/lib/jobs', () => ({ runJob: (...args) => runJob(...args) }));
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: (...args) => postJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
}));

const ACTIONS = { edit: true, save: true, sendToReview: true, backToDrafts: false, delete: true };
const LINK = 'https://example.com/widgets';
const view = ({ body = 'My words.', title = 'My draft', ...rest } = {}) => ({
  id: 'd1',
  title,
  subtitle: '',
  stage: 'draft',
  contentStatus: 'drafting',
  etag: '"e1"',
  actions: ACTIONS,
  fields: { title, subtitle: '', tags: [], body },
  draftWriter: null,
  ...rest,
});

/** What the server holds; the reads answer whatever it is at that moment. */
let stored;
function serve(...drafts) {
  stored = new Map(drafts.map((draft) => [draft.id, draft]));
  getJSON.mockImplementation(async (route) => {
    if (route === 'cms/drafts') return { ok: true, drafts: [...stored.values()] };
    if (route.startsWith('cms/brain/items')) {
      return { items: [{ id: 'n1', title: 'Lab note', excerpt: 'widgets' }], after: null };
    }
    if (route.startsWith('cms/brain/')) return { items: [] };
    return { ok: true, draft: stored.get(route.split('/').at(-1)) };
  });
  postJSON.mockImplementation(async (route) => {
    if (route === 'cms/drafts') {
      const made = view({ body: '', title: 'Article from example.com' });
      stored.set(made.id, made);
      return { ok: true, draft: made };
    }
    return { ok: true, draft: { ...stored.get('d1'), etag: '"e2"' } };
  });
}

const show = () =>
  render(
    <MemoryRouter initialEntries={['/admin/drafts']}>
      <DraftsPage />
    </MemoryRouter>
  );
async function openDraft(name = /My draft/) {
  show();
  const list = await screen.findByRole('list', { name: 'Drafts' });
  fireEvent.click(await within(list).findByRole('button', { name }));
  await screen.findByLabelText('Title');
}
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label, value) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
  brain.enabled = false;
});

describe('a new draft from a web link', () => {
  async function openDialog() {
    show();
    fireEvent.click(await screen.findByRole('button', { name: /New draft/ }));
    return screen.findByRole('dialog', { name: 'New draft' });
  }

  it('saves a draft, asks the writer with the answers, locks it, then shows the article', async () => {
    serve();
    let finish;
    runJob.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    await openDialog();
    type('Web link', LINK);
    type('What happened when you tried it?', 'It broke.');
    press('Write the draft');

    await waitFor(() => expect(runJob).toHaveBeenCalled());
    expect(postJSON).toHaveBeenCalledWith('cms/drafts/d1/writer', {
      etag: '"e1"',
      action: 'request',
      request: {
        mode: 'write',
        url: LINK,
        answers: { happened: 'It broke.' },
        noteIds: [],
        replaceTitle: true,
      },
    });
    // The job's record is kept and listed, so it is given the id and nothing else.
    expect(runJob.mock.calls[0].slice(0, 2)).toEqual(['write-draft', { contentId: 'd1' }]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByText(/Reading the page and writing/)).toBeInTheDocument();
    expect(screen.getByLabelText('Body (markdown)')).toBeDisabled();

    stored.set('d1', view({ title: 'Ten widgets', body: 'Written.', etag: '"e3"' }));
    finish({ status: 'succeeded' });
    await waitFor(() => expect(screen.getByLabelText('Body (markdown)')).toHaveValue('Written.'));
    await waitFor(() => expect(screen.getByLabelText('Body (markdown)')).toBeEnabled());
    expect(screen.getByLabelText('Title')).toHaveValue('Ten widgets');
  });

  it('refuses something that is not a link before anything is saved', async () => {
    serve();
    const dialog = await openDialog();
    type('Web link', 'widgets');
    press('Write the draft');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('not a web link');
    expect(postJSON).not.toHaveBeenCalled();
  });

  it('offers notes only to the account that owns them', async () => {
    serve();
    await openDialog();
    expect(screen.queryByText(/Second Brain notes/)).not.toBeInTheDocument();
    expect(getJSON).not.toHaveBeenCalledWith(expect.stringContaining('cms/brain'));
  });

  it('sends the ids of the ticked notes', async () => {
    brain.enabled = true;
    serve();
    runJob.mockResolvedValue({ status: 'succeeded' });
    await openDialog();
    fireEvent.click(await screen.findByLabelText('Lab note'));
    type('Web link', LINK);
    press('Write the draft');
    await waitFor(() => expect(runJob).toHaveBeenCalled());
    expect(postJSON.mock.calls.at(-1)[1].request.noteIds).toEqual(['n1']);
  });

  it('keeps the draft and the link to try again when the page cannot be read', async () => {
    serve();
    runJob.mockImplementation(async () => {
      const failed = { status: 'failed', error: 'The site refused.', url: LINK };
      stored.set('d1', view({ body: '', title: 'Article from example.com', draftWriter: failed }));
      return { status: 'failed', error: 'The site refused.' };
    });
    await openDialog();
    type('Web link', LINK);
    press('Write the draft');
    expect(await screen.findByText('The site refused.')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Write from a link' }));
    expect(screen.getByLabelText('Web link')).toHaveValue(LINK);
    press('Write the draft');
    await waitFor(() => expect(runJob).toHaveBeenCalledTimes(2));
    expect(postJSON.mock.calls.at(-1)[1].request.replaceTitle).toBe(true);
  });
});

describe('improving a draft', () => {
  const suggestion = {
    title: 'Better',
    subtitle: '',
    tags: [],
    body: 'New words.',
    issues: ['Short.'],
  };

  it('waits for a save, then asks', async () => {
    serve(view());
    runJob.mockResolvedValue({ status: 'succeeded' });
    await openDraft();
    press('Improve this draft');
    type('Body (markdown)', 'Unsaved.');
    expect(screen.getByRole('button', { name: 'Suggest a better version' })).toBeDisabled();
    type('Body (markdown)', 'My words.');
    press('Suggest a better version');
    await waitFor(() => expect(runJob).toHaveBeenCalled());
    expect(postJSON.mock.calls.at(-1)[1].request).toEqual({
      mode: 'improve',
      answers: {},
      noteIds: [],
    });
  });

  it('shows both versions and changes the draft only on "Use this version"', async () => {
    serve(view({ draftWriter: { status: 'complete', suggestion } }));
    await openDraft();
    expect(screen.getByLabelText('Body (markdown)')).toHaveValue('My words.');
    press('Compare versions');
    const dialog = await screen.findByRole('dialog', { name: 'Compare versions' });
    expect(within(dialog).getByRole('region', { name: 'Your draft now' })).toHaveTextContent(
      'My words.'
    );
    expect(within(dialog).getByRole('region', { name: 'Suggested version' })).toHaveTextContent(
      'New words.'
    );
    expect(dialog).toHaveTextContent('Short.');
    expect(postJSON).not.toHaveBeenCalled();

    const accepted = view({
      title: 'Better',
      body: 'New words.',
      draftWriter: { status: 'complete', previous: { title: 'My draft' } },
    });
    postJSON.mockResolvedValue({ ok: true, draft: accepted });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use this version' }));
    await waitFor(() => expect(screen.getByLabelText('Body (markdown)')).toHaveValue('New words.'));
    expect(postJSON).toHaveBeenCalledWith('cms/drafts/d1/writer', {
      etag: '"e1"',
      action: 'accept',
    });

    postJSON.mockResolvedValue({ ok: true, draft: view() });
    press('Go back to the earlier version');
    await waitFor(() => expect(screen.getByLabelText('Body (markdown)')).toHaveValue('My words.'));
    expect(postJSON.mock.calls.at(-1)[1].action).toBe('restore');
  });

  it('says so in the card when the server does not have the writer yet', async () => {
    serve(view());
    postJSON.mockRejectedValue(Object.assign(new Error('Not Found'), { status: 404 }));
    await openDraft();
    press('Improve this draft');
    press('Suggest a better version');
    expect(await screen.findByText(/It needs an update first/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Body (markdown)')).toBeEnabled());
  });

  it('leaves another draft on screen alone when a run ends', async () => {
    serve(view(), view({ id: 'd2', title: 'Other', body: 'Other words.' }));
    let finish;
    runJob.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    await openDraft();
    press('Improve this draft');
    press('Suggest a better version');
    await waitFor(() => expect(runJob).toHaveBeenCalled());
    const list = screen.getByRole('list', { name: 'Drafts' });
    fireEvent.click(within(list).getByRole('button', { name: /Other/ }));
    await waitFor(() =>
      expect(screen.getByLabelText('Body (markdown)')).toHaveValue('Other words.')
    );
    expect(screen.getByLabelText('Body (markdown)')).toBeEnabled();
    type('Body (markdown)', 'Typed here.');
    finish({ status: 'succeeded' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByLabelText('Body (markdown)')).toHaveValue('Typed here.');
  });
});

describe('references', () => {
  const references = [
    { url: 'https://example.com/a', title: 'Page A', origin: 'source', works: true },
    {
      url: 'https://example.com/b',
      title: '',
      origin: 'pasted',
      works: false,
      problem: 'The page answered 404.',
    },
  ];

  it('ticks nothing, and adds only what is ticked to the unsaved text', async () => {
    serve(view({ draftWriter: { status: 'complete', references, referencesNote: 'No search.' } }));
    await openDraft();
    const pages = screen.getByRole('list', { name: 'Pages to choose from' });
    for (const box of within(pages).getAllByRole('checkbox')) expect(box).not.toBeChecked();
    expect(pages).toHaveTextContent('The page answered 404.');
    expect(screen.getByText('No search.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /to article/ })).toBeDisabled();

    fireEvent.click(within(pages).getByLabelText('Page A'));
    press(/Add 1 to article/);
    const body = screen.getByLabelText('Body (markdown)').value;
    expect(body).toContain('## Further reading');
    expect(body).toContain('https://example.com/a');
    expect(body).not.toContain('https://example.com/b');
    expect(within(pages).getByLabelText('Page A')).toBeDisabled();
    expect(postJSON).not.toHaveBeenCalled();
    expect(sendJSON).not.toHaveBeenCalled();
  });

  it('sends the pasted links with the search', async () => {
    serve(view());
    runJob.mockResolvedValue({ status: 'succeeded' });
    await openDraft();
    type(/Your own links/, 'https://example.com/mine');
    press('Find references');
    await waitFor(() => expect(runJob).toHaveBeenCalled());
    expect(postJSON.mock.calls.at(-1)[1].request).toEqual({
      mode: 'references',
      links: ['https://example.com/mine'],
    });
  });
});

describe('nothing typed is lost', () => {
  const STORY = 'What happened when you tried it?';
  const suggestion = { title: 'Better', subtitle: '', tags: ['new-tag'], body: 'New words.' };
  const two = (first = {}) => [
    view(first),
    view({ id: 'd2', title: 'Other', body: 'Other words.' }),
  ];
  const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
  const body = () => screen.getByLabelText('Body (markdown)');
  const pick = (name) =>
    fireEvent.click(
      within(screen.getByRole('list', { name: 'Drafts' })).getByRole('button', { name })
    );
  const pressNew = async () => {
    fireEvent.click(await screen.findByRole('button', { name: /New draft/ }));
    return screen.findByRole('dialog', { name: 'New draft' });
  };

  it('keeps the answers when a request is refused', async () => {
    serve(view());
    await openDraft();
    press('Improve this draft');
    type(STORY, 'My long answer.');
    postJSON.mockRejectedValue(new Error('No network.'));
    press('Suggest a better version');
    expect(await screen.findByText('No network.')).toBeInTheDocument();
    expect(await screen.findByLabelText(STORY)).toHaveValue('My long answer.');
  });

  it('keeps the link, the answers and the made-up title when only the draft could be saved', async () => {
    serve();
    const usual = postJSON.getMockImplementation();
    postJSON.mockImplementation(async (route, sent) => {
      if (route.endsWith('/writer')) throw new Error('No network.');
      return usual(route, sent);
    });
    show();
    await pressNew();
    type('Web link', LINK);
    type(STORY, 'My long answer.');
    press('Write the draft');
    expect(await screen.findByText('No network.')).toBeInTheDocument();
    expect(await screen.findByLabelText('Web link')).toHaveValue(LINK);
    expect(screen.getByLabelText(STORY)).toHaveValue('My long answer.');
    // Another link, and the title is still the page's own to replace.
    type('Web link', 'https://example.org/other');
    press('Write the draft');
    await waitFor(() => expect(postJSON).toHaveBeenCalledTimes(3));
    expect(postJSON.mock.calls.at(-1)[1].request).toMatchObject({
      url: 'https://example.org/other',
      replaceTitle: true,
    });
  });

  it('holds New draft open while it saves, and keeps what was typed when it is closed before', async () => {
    serve();
    show();
    let dialog = await pressNew();
    type(STORY, 'Typed.');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    dialog = await pressNew();
    expect(screen.getByLabelText(STORY)).toHaveValue('Typed.');

    postJSON.mockImplementation(() => new Promise(() => {}));
    type('Web link', LINK);
    press('Write the draft');
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Start blank' })).toBeDisabled()
    );
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await settle();
    expect(screen.getByRole('dialog', { name: 'New draft' })).toBeInTheDocument();
  });

  it('keeps the answers of a draft while another is looked at, and asks before leaving the page', async () => {
    serve(...two());
    await openDraft();
    press('Improve this draft');
    type(STORY, 'Typed.');
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    pick(/Other/);
    await waitFor(() => expect(body()).toHaveValue('Other words.'));
    pick(/My draft/);
    await waitFor(() => expect(body()).toHaveValue('My words.'));
    expect(screen.getByLabelText(STORY)).toHaveValue('Typed.');
    press('Cancel');
    const after = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });

  it('does not put a slow answer over another draft that was opened meanwhile', async () => {
    serve(...two({ draftWriter: { status: 'complete', suggestion } }));
    await openDraft();
    press('Compare versions');
    const dialog = await screen.findByRole('dialog', { name: 'Compare versions' });
    expect(dialog).toHaveTextContent('Tags: new-tag');
    let answer;
    postJSON.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use this version' }));
    await waitFor(() => expect(answer).toBeDefined());
    pick(/Other/);
    await waitFor(() => expect(body()).toHaveValue('Other words.'));
    type('Body (markdown)', 'Typed in the other.');
    answer({ ok: true, draft: view({ body: 'New words.' }) });
    await settle();
    expect(body()).toHaveValue('Typed in the other.');
  });

  it('does not take the screen back when a run ends while another draft is opening', async () => {
    serve(...two());
    let finish;
    runJob.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    await openDraft();
    press('Improve this draft');
    press('Suggest a better version');
    await waitFor(() => expect(finish).toBeDefined());
    const usual = getJSON.getMockImplementation();
    let load;
    getJSON.mockImplementation((route) =>
      route === 'cms/drafts/d2'
        ? new Promise((resolve) => (load = () => resolve({ ok: true, draft: stored.get('d2') })))
        : usual(route)
    );
    pick(/Other/);
    await waitFor(() => expect(load).toBeDefined());
    finish({ status: 'succeeded' });
    await settle();
    load();
    await waitFor(() => expect(body()).toHaveValue('Other words.'));
  });

  it('locks a draft whose run was started somewhere else, until Check again finds it done', async () => {
    serve(view({ draftWriter: { status: 'running' } }));
    await openDraft();
    expect(body()).toBeDisabled();
    stored.set('d1', view({ draftWriter: { status: 'complete', suggestion } }));
    press('Check again');
    expect(await screen.findByText(/A suggested version is ready/)).toBeInTheDocument();
    expect(body()).toBeEnabled();
  });

  it('drops the "taking longer" message once the run is seen to have finished', async () => {
    serve(view());
    runJob.mockImplementation(async () => {
      stored.set('d1', view({ draftWriter: { status: 'running' } }));
      throw Object.assign(new Error('x'), { code: 'JOB_WAIT_EXCEEDED' });
    });
    await openDraft();
    press('Improve this draft');
    press('Suggest a better version');
    await screen.findByRole('button', { name: 'Check again' });
    stored.set('d1', view({ draftWriter: { status: 'complete', suggestion } }));
    press('Check again');
    await screen.findByText(/A suggested version is ready/);
    expect(screen.queryByText(/taking longer than usual/)).not.toBeInTheDocument();
  });

  it('keeps the keyboard on the card, and announces the start and the end', async () => {
    serve(view());
    let finish;
    runJob.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    await openDraft();
    press('Improve this draft');
    const button = screen.getByRole('button', { name: 'Suggest a better version' });
    button.focus();
    fireEvent.click(button);
    const news = await screen.findByText('The writer has started.');
    expect(news).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByRole('group', { name: 'AI writer' })).toHaveFocus();
    await waitFor(() => expect(finish).toBeDefined());
    finish({ status: 'succeeded' });
    await waitFor(() => expect(news).toHaveTextContent('The writer has finished.'));
    expect(screen.getByRole('group', { name: 'AI writer' })).toHaveFocus();
  });

  it('asks for older notes again after a failure, and Enter in the search sends nothing', async () => {
    brain.enabled = true;
    serve();
    const usual = getJSON.getMockImplementation();
    let reads = 0;
    getJSON.mockImplementation(async (route) => {
      if (!route.startsWith('cms/brain/items')) return usual(route);
      reads += 1;
      if (reads === 1) return { items: [{ id: 'n1', title: 'Lab note' }], after: 7 };
      throw new Error('no');
    });
    show();
    await pressNew();
    fireEvent.click(await screen.findByRole('button', { name: 'Show older notes' }));
    expect(await screen.findByText('Your notes could not be read.')).toBeInTheDocument();
    press('Show older notes');
    await waitFor(() => expect(reads).toBe(3));
    expect(fireEvent.keyDown(screen.getByLabelText('Find a note'), { key: 'Enter' })).toBe(false);
  });

  it('lists no reference that is not a web page', async () => {
    const references = [
      { url: 'javascript:alert(1)', title: 'Bad', origin: 'source', works: true },
    ];
    serve(view({ draftWriter: { status: 'complete', references } }));
    await openDraft();
    expect(screen.queryByText('Bad')).not.toBeInTheDocument();
  });

  it.each([
    ['Use this version', view({ body: 'New words.' })],
    ['Discard the suggestion', view()],
  ])('holds the draft while "%s" is being saved, so no typing is dropped', async (name, draft) => {
    serve(view({ draftWriter: { status: 'complete', suggestion } }));
    await openDraft();
    press('Compare versions');
    let answer;
    postJSON.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    fireEvent.click(await screen.findByRole('button', { name }));
    await waitFor(() => expect(body()).toBeDisabled());
    answer({ ok: true, draft });
    await waitFor(() => expect(body()).toBeEnabled());
  });

  it('says which draft was refused when another is open, with no button that drops its typing', async () => {
    serve(...two({ draftWriter: { status: 'complete', suggestion } }));
    await openDraft();
    press('Compare versions');
    let refuse;
    postJSON.mockImplementation(() => new Promise((_resolve, reject) => (refuse = reject)));
    fireEvent.click(await screen.findByRole('button', { name: 'Use this version' }));
    await waitFor(() => expect(refuse).toBeDefined());
    pick(/Other/);
    await waitFor(() => expect(body()).toHaveValue('Other words.'));
    expect(body()).toBeEnabled();
    refuse(Object.assign(new Error('Changed elsewhere.'), { status: 412 }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: 'My draft: not changed',
        description: 'Changed elsewhere.',
      })
    );
    expect(screen.queryByRole('button', { name: 'Reload latest' })).not.toBeInTheDocument();
  });

  it('takes no typing in New draft while it saves', async () => {
    serve();
    show();
    await pressNew();
    type('Web link', LINK);
    postJSON.mockImplementation(() => new Promise(() => {}));
    press('Write the draft');
    await waitFor(() => expect(screen.getByLabelText(STORY)).toBeDisabled());
    expect(screen.getByLabelText('Web link')).toBeDisabled();
  });

  it('keeps pasted links when the search is refused, and drops them once it worked', async () => {
    serve(view());
    runJob.mockResolvedValue({ status: 'succeeded' });
    const usual = getJSON.getMockImplementation();
    getJSON.mockImplementation(async (...args) => {
      await settle();
      return usual(...args);
    });
    await openDraft();
    const links = () => screen.findByLabelText(/Your own links/);
    fireEvent.change(await links(), { target: { value: LINK } });
    const answers = postJSON.getMockImplementation();
    postJSON.mockRejectedValueOnce(new Error('No network.'));
    press('Find references');
    await screen.findByText('No network.');
    await settle();
    expect(await links()).toHaveValue(LINK);
    postJSON.mockImplementation(answers);
    press('Find references');
    await waitFor(async () => expect(await links()).toHaveValue(''));
  });

  it('names what would be lost when only words for the writer are unsent', async () => {
    serve(view());
    await openDraft();
    press('Improve this draft');
    type(STORY, 'Typed.');
    const link = document.createElement('a');
    link.href = '/admin/elsewhere';
    document.body.append(link);
    fireEvent.click(link);
    link.remove();
    expect(await screen.findByRole('dialog', { name: 'Leave this page?' })).toHaveTextContent(
      'What you typed for the AI writer has not been sent.'
    );
  });
});
