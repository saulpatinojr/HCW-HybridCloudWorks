/**
 * "Attach from Pages" with the page's real data and writes (#1951): the
 * workspace is drawn from useAmbassadorData, and only the requests are
 * stand-ins. ApplicationWorkspace.picks.test.jsx covers the dialog's choices
 * with a stand-in for the whole page; this file covers what needs the real
 * thing. What must hold:
 *
 *   - the readiness above the checklist is read again after an attach;
 *   - "recorded before" is judged against the evidence list read after the
 *     import, not the one the page was drawn with, and against that read's
 *     own rows even when an older read of the list answers after it;
 *   - an attached row the checklist does not list is shown under "Also
 *     attached", ticked, and can be unticked;
 *   - while the attach is out the dialog cannot be closed or pressed twice;
 *   - each way an attach can stop short says what happened and what to do.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const api = { getJSON: vi.fn(), postJSON: vi.fn(), sendJSON: vi.fn() };
const loadRecords = vi.fn();
const toast = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => api.getJSON(...args),
  postJSON: (...args) => api.postJSON(...args),
  sendJSON: (...args) => api.sendJSON(...args),
}));
// The real module's list, limits and link rules, with only the request replaced.
vi.mock('@/lib/recordSources', async (importOriginal) => ({
  ...(await importOriginal()),
  loadRecords: (...args) => loadRecords(...args),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));
// Uploads are another test's subject; here they are quiet.
vi.mock('./useApplicationUpload', async (importOriginal) => ({
  ...(await importOriginal()),
  default: () => ({ uploading: false, upload: vi.fn(), removeFile: vi.fn(), download: vi.fn() }),
}));

const { default: ApplicationWorkspace } = await import('./ApplicationWorkspace');
const { default: useAmbassadorData } = await import('./useAmbassadorData');

const PROGRAM = {
  id: 'program-example',
  name: 'Example Program',
  provider: '',
  requirements: [
    {
      id: 'req-talks',
      label: 'Talks',
      description: '',
      evidenceTypes: ['speaking'],
      minCount: 1,
      weight: 1,
    },
  ],
  applicationQuestions: [],
};
const APPLICATION = {
  id: 'application-1',
  programId: 'program-example',
  title: 'Example application',
  status: 'preparing',
  createdAt: '2026-10-01T00:00:00.000Z',
  evidenceIds: ['evidence-1'],
  links: [],
  responses: [],
  files: [],
  history: [],
  notes: '',
};
const row = (id, title, sourceModule, sourceId, programIds = []) => ({
  id,
  title,
  date: '2026-07-01',
  sourceModule,
  sourceId,
  programIds,
});
// evidence-1 is attached. evidence-2 and evidence-other are recorded and not
// attached; evidence-other is filed under another program only.
const EVIDENCE = [
  row('evidence-1', 'Example Talk', 'speaking', 'event-1'),
  row('evidence-2', 'Second Example Talk', 'speaking', 'event-2'),
  row('evidence-other', 'Other Program Talk', 'speaking', 'event-4', ['program-other']),
];
const THIRD = row('evidence-3', 'Third Example Talk', 'speaking', 'event-3', ['program-example']);
const PIECE = row('evidence-piece', 'Example Piece', 'content', 'piece-1', ['program-example']);

const record = (id, title) => ({
  id,
  title,
  date: '2026-07-01',
  url: `https://example.com/${id}`,
  technology: '',
});
const RECORDS = {
  speaking: [
    record('event-1', 'Example Talk'),
    record('event-2', 'Second Example Talk'),
    record('event-3', 'Third Example Talk'),
    record('event-4', 'Other Program Talk'),
  ],
  content: [record('piece-1', 'Example Piece')],
  certifications: [],
};

const IMPORT_PATH = 'cms/ambassador/evidence/import';
const APPLICATION_PATH = 'cms/ambassador/applications/application-1';
const READINESS_PATH = 'cms/ambassador/readiness/program-example';
const EVIDENCE_PATH = 'cms/ambassador/evidence';

/** The stand-in server: what it holds, what each request does, and the order they came in. */
let server;

/** The readiness the server computes: the talks filed here, against the one requirement. */
function readiness() {
  const count = server.evidence.filter((item) => !item.programIds.includes('program-other')).length;
  return {
    score: 100,
    explanation: 'Example explanation.',
    requirements: [{ id: 'req-talks', label: 'Talks', met: true, count, minCount: 1, weight: 1 }],
  };
}

const LISTS = {
  'cms/ambassador/programs': () => server.programs,
  'cms/ambassador/applications': () => server.applications,
  'cms/ambassador/evidence': () => server.evidence,
};

async function read(path) {
  if (path.startsWith(READINESS_PATH)) {
    server.log.push('readiness');
    return { readiness: readiness() };
  }
  // A read the test is holding answers when the test says, with what it says.
  const waiting = server.heldReads[path]?.shift();
  return waiting ? waiting.promise : { items: LISTS[path]() };
}

/** A save of the application: the server keeps what it was sent. */
async function save(path, method, body) {
  server.applications = server.applications.map((item) => ({ ...item, ...body }));
  return { item: server.applications[0] };
}

/** An import that answers these rows as recorded just now, and these ids as recorded before. */
const importing =
  ({ created = [], existing = [], alsoListed = [] }) =>
  async () => {
    server.log.push('import');
    server.evidence = [...server.evidence, ...created, ...alsoListed];
    return { created, existing, missing: [] };
  };

/** A request whose answer the test gives when it chooses to. */
function held() {
  const request = {};
  request.promise = new Promise((resolve, reject) => {
    request.answer = resolve;
    request.refuse = reject;
  });
  return request;
}

beforeEach(() => {
  toast.mockReset();
  server = {
    programs: [PROGRAM],
    applications: [APPLICATION],
    evidence: EVIDENCE,
    log: [],
    heldReads: {},
    record: vi.fn(importing({})),
    save: vi.fn(save),
  };
  loadRecords.mockReset().mockImplementation(async (source) => ({
    rows: RECORDS[source],
    total: RECORDS[source].length,
    technologies: [],
  }));
  api.getJSON.mockReset().mockImplementation(read);
  api.postJSON.mockReset().mockImplementation((path, body) => server.record(path, body));
  api.sendJSON.mockReset().mockImplementation((...args) => server.save(...args));
});

/** The Applications tab's workspace, drawn from the page's own data hook once its lists are read. */
function Page() {
  const hub = useAmbassadorData(true, { toast });
  const application = hub.applications.data.find((item) => item.id === APPLICATION.id);
  const ready = hub.programs.loaded && hub.evidence.loaded && Boolean(application);
  if (!ready) return <p>Reading…</p>;
  return (
    <>
      <ApplicationWorkspace
        application={application}
        program={hub.programs.data[0]}
        evidence={hub.evidence.data}
        hub={hub}
        onClose={() => {}}
      />
      {/* What another part of the page does when it reads the evidence list again. */}
      <button type="button" onClick={() => hub.evidence.refresh()}>
        Read evidence again
      </button>
    </>
  );
}

const DIALOG = { name: 'Attach from Pages' };
const openDialog = () => screen.getByRole('dialog', DIALOG);
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
const attachButton = (dialog) => dialog.getByRole('button', { name: /^Attach/ });
const box = (dialog, title) => dialog.findByRole('checkbox', { name: new RegExp(`^${title}`) });
const alsoAttached = () => screen.queryByRole('group', { name: 'Also attached' });
const saves = () => api.sendJSON.mock.calls.map(([path, method, body]) => [path, method, body]);
const evidenceReads = () =>
  api.getJSON.mock.calls.filter(([path]) => path === EVIDENCE_PATH).length;

/** Draw the page, open the dialog and tick these records. Answers the dialog's queries. */
async function choose(titles, source = 'speaking') {
  render(<Page />);
  fireEvent.click(await screen.findByRole('button', DIALOG));
  const dialog = within(await screen.findByRole('dialog', DIALOG));
  if (source !== 'speaking') {
    fireEvent.change(dialog.getByRole('combobox', { name: 'From' }), { target: { value: source } });
  }
  for (const title of titles) fireEvent.click(await box(dialog, title));
  return dialog;
}

describe('the readiness above the checklist', () => {
  it('is read again after an attach that recorded a new row, so what it shows is not from before the attach', async () => {
    server.record.mockImplementation(importing({ created: [THIRD] }));
    const dialog = await choose(['Third Example Talk']);
    // Read once when the workspace was drawn: two talks filed here.
    expect(server.log).toEqual(['readiness']);
    expect(screen.getByText('Evidence 2 of 1')).toBeInTheDocument();

    fireEvent.click(attachButton(dialog));
    await closed();
    await waitFor(() => expect(server.log).toEqual(['readiness', 'import', 'readiness']));
    expect(await screen.findByText('Evidence 3 of 1')).toBeInTheDocument();
  });
});

describe('a row that was recorded before', () => {
  it('is attached when the list read after the import has it, though the page’s own list did not', async () => {
    // Recorded on another device a moment ago: not in the list this page
    // was drawn with, and in the one the import's own re-read finds.
    const elsewhere = row('evidence-new', 'Third Example Talk', 'speaking', 'event-3');
    server.record.mockImplementation(
      importing({ existing: ['evidence-new'], alsoListed: [elsewhere] })
    );
    const dialog = await choose(['Third Example Talk']);
    fireEvent.click(attachButton(dialog));
    await closed();

    expect(saves()).toEqual([
      [APPLICATION_PATH, 'PATCH', { evidenceIds: ['evidence-1', 'evidence-new'] }],
    ]);
    expect(toast).toHaveBeenCalledWith({ title: 'Attach finished', description: '1 attached' });
    expect(await screen.findByRole('checkbox', { name: /^Third Example Talk / })).toBeChecked();
  });

  it('is judged against the rows of the attach’s own re-read, though an older read of the list answers after it', async () => {
    const recorded = row('evidence-new', 'Third Example Talk', 'speaking', 'event-3');
    const importRequest = held();
    server.record.mockImplementation(() => importRequest.promise);
    const dialog = await choose(['Third Example Talk']);
    fireEvent.click(attachButton(dialog));
    await waitFor(() => expect(server.record).toHaveBeenCalledTimes(1));

    // Read A: another read of the evidence list starts, and stays out.
    const older = held();
    const own = held();
    server.heldReads[EVIDENCE_PATH] = [older, own];
    fireEvent.click(screen.getByRole('button', { name: 'Read evidence again', hidden: true }));
    await waitFor(() => expect(evidenceReads()).toBe(2));
    // Read B: the attach's own, started when its import answers.
    importRequest.answer({ created: [], existing: ['evidence-new'], missing: [] });
    await waitFor(() => expect(evidenceReads()).toBe(3));

    // B answers with the row, then A answers without it, with nothing in between.
    await act(async () => {
      own.answer({ items: [...EVIDENCE, recorded] });
      older.answer({ items: EVIDENCE });
    });
    await closed();

    expect(saves()).toEqual([
      [APPLICATION_PATH, 'PATCH', { evidenceIds: ['evidence-1', 'evidence-new'] }],
    ]);
    expect(toast).toHaveBeenCalledWith({ title: 'Attach finished', description: '1 attached' });
    // The page shows the newer read's rows as well: the older answer was dropped.
    expect(await screen.findByRole('checkbox', { name: /^Third Example Talk / })).toBeChecked();
  });

  it('is not attached when it is on neither list: its row has been removed', async () => {
    server.record.mockImplementation(importing({ existing: ['evidence-removed'] }));
    const dialog = await choose(['Third Example Talk']);
    fireEvent.click(attachButton(dialog));
    await closed();
    expect(saves()).toEqual([]);
    expect(toast).toHaveBeenCalledWith({
      title: 'Attach finished',
      description:
        '0 attached · 1 not attached: recorded before, then removed from the Evidence tab',
    });
  });
});

describe('a requirement and its tick boxes', () => {
  it('is a group named by the requirement, with nothing more to read when it has no description', async () => {
    render(<Page />);
    const group = await screen.findByRole('group', { name: /^Talks/ });
    expect(group).not.toHaveAttribute('aria-describedby');
    expect(within(group).getAllByRole('checkbox').length).toBeGreaterThan(0);
  });

  it('reads the requirement’s description with the group', async () => {
    const [requirement] = PROGRAM.requirements;
    server.programs = [
      { ...PROGRAM, requirements: [{ ...requirement, description: 'A made-up description.' }] },
    ];
    render(<Page />);
    expect(await screen.findByRole('group', { name: /^Talks/ })).toHaveAccessibleDescription(
      'A made-up description.'
    );
  });
});

describe('Also attached', () => {
  it('is not drawn while every attached row is listed under a requirement', async () => {
    render(<Page />);
    await screen.findByRole('button', DIALOG);
    expect(alsoAttached()).not.toBeInTheDocument();
  });

  it('lists a row filed under another program once it is attached, ticked, and unticking detaches it', async () => {
    server.record.mockImplementation(importing({ existing: ['evidence-other'] }));
    const dialog = await choose(['Other Program Talk']);
    fireEvent.click(attachButton(dialog));
    await closed();

    // The row keeps the programs it was filed under: only the application changed.
    expect(server.record).toHaveBeenCalledWith(IMPORT_PATH, {
      sourceModule: 'speaking',
      ids: ['event-4'],
      programIds: ['program-example'],
    });
    expect(server.evidence.find((item) => item.id === 'evidence-other').programIds).toEqual([
      'program-other',
    ]);
    expect(toast).toHaveBeenCalledWith({
      title: 'Attach finished',
      description:
        "1 attached · 1 is filed under another program: add this program to it on the Evidence tab to list it with this program's items",
    });

    const list = within(alsoAttached());
    const tick = list.getByRole('checkbox', { name: /^Other Program Talk / });
    expect(tick).toBeChecked();
    expect(tick).toHaveAccessibleName(/filed under another program$/);
    expect(list.getByText(/Untick one to detach it/)).toBeInTheDocument();
    // The group names that line, so it is read on the way into the tick boxes.
    expect(alsoAttached()).toHaveAccessibleDescription(/Untick one to detach it\.$/);

    fireEvent.click(tick);
    await waitFor(() => expect(alsoAttached()).not.toBeInTheDocument());
    expect(saves().at(-1)).toEqual([APPLICATION_PATH, 'PATCH', { evidenceIds: ['evidence-1'] }]);
  });

  it('lists a row of a kind no requirement here takes, and unticking detaches it', async () => {
    // The one requirement takes talks; a published piece is attached all the same.
    server.record.mockImplementation(importing({ created: [PIECE] }));
    const dialog = await choose(['Example Piece'], 'content');
    fireEvent.click(attachButton(dialog));
    await closed();

    const tick = within(alsoAttached()).getByRole('checkbox', { name: /^Example Piece / });
    expect(tick).toBeChecked();
    expect(tick).toHaveAccessibleName(/no requirement here lists it$/);
    // The rows listed under the requirement are as they were.
    expect(screen.getByRole('checkbox', { name: /^Example Talk / })).toBeChecked();

    fireEvent.click(tick);
    await waitFor(() => expect(alsoAttached()).not.toBeInTheDocument());
    expect(saves().at(-1)).toEqual([APPLICATION_PATH, 'PATCH', { evidenceIds: ['evidence-1'] }]);
  });

  it('has a heading of three words at most', async () => {
    server.applications = [{ ...APPLICATION, evidenceIds: ['evidence-1', 'evidence-other'] }];
    render(<Page />);
    const heading = await screen.findByRole('heading', { name: 'Also attached' });
    expect(heading.textContent.trim().split(/\s+/).length).toBeLessThanOrEqual(3);
  });
});

describe('while the attach is out', () => {
  it('sends one import for two fast presses, switches both buttons off, and cannot be closed', async () => {
    const request = held();
    server.record.mockImplementation(() => request.promise);
    const dialog = await choose(['Second Example Talk']);
    // Both presses land before the page is drawn again, so the button is not
    // switched off yet when the second one arrives.
    const button = attachButton(dialog);
    act(() => {
      button.click();
      button.click();
    });

    await waitFor(() => expect(attachButton(dialog)).toBeDisabled());
    expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(server.record).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(openDialog(), { key: 'Escape' });
    fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
    expect(openDialog()).toBeInTheDocument();
    expect(await box(dialog, 'Second Example Talk')).toBeChecked();

    request.answer({ created: [], existing: ['evidence-2'], missing: [] });
    await closed();
    expect(server.record).toHaveBeenCalledTimes(1);
    expect(saves()).toEqual([
      [APPLICATION_PATH, 'PATCH', { evidenceIds: ['evidence-1', 'evidence-2'] }],
    ]);
  });
});

describe('an attach that stops short', () => {
  const finished = expect.objectContaining({ title: 'Attach finished' });

  it('says "Could not attach" with the reason when nothing could be recorded, and can be closed again', async () => {
    server.record.mockRejectedValue(new Error('the import was refused'));
    const dialog = await choose(['Second Example Talk']);
    fireEvent.click(attachButton(dialog));

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: 'Could not attach',
        description: 'the import was refused',
        variant: 'destructive',
      })
    );
    expect(toast).not.toHaveBeenCalledWith(finished);
    expect(saves()).toEqual([]);
    // The dialog is still there with its tick, and is no longer held shut.
    expect(await box(dialog, 'Second Example Talk')).toBeChecked();
    await waitFor(() => expect(attachButton(dialog)).toBeEnabled());
    fireEvent.keyDown(openDialog(), { key: 'Escape' });
    await closed();
  });

  it('says the items are on the Evidence tab and to press Attach again when the save was refused, and the second press attaches them', async () => {
    server.record.mockImplementation(importing({ existing: ['evidence-2'] }));
    server.save.mockRejectedValueOnce(new Error('the save was refused'));
    const dialog = await choose(['Second Example Talk']);
    fireEvent.click(attachButton(dialog));

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: 'Recorded, but not attached yet',
        description:
          'The items are on the Evidence tab. Press Attach again to attach them. (the save was refused)',
        variant: 'destructive',
      })
    );
    expect(toast).not.toHaveBeenCalledWith(finished);
    expect(await box(dialog, 'Second Example Talk')).toBeChecked();

    await waitFor(() => expect(attachButton(dialog)).toBeEnabled());
    fireEvent.click(attachButton(dialog));
    await closed();
    expect(server.record).toHaveBeenCalledTimes(2);
    expect(toast).toHaveBeenCalledWith({ title: 'Attach finished', description: '1 attached' });
    expect(await screen.findByRole('checkbox', { name: /^Second Example Talk / })).toBeChecked();
  });

  it('says so when the application is being saved as the second step would start, in place of doing nothing', async () => {
    const recording = held();
    const saving = held();
    server.record.mockImplementation(() => recording.promise);
    server.save.mockImplementation(() => saving.promise);
    const dialog = await choose(['Second Example Talk']);
    fireEvent.click(attachButton(dialog));
    await waitFor(() => expect(server.record).toHaveBeenCalledTimes(1));

    // A save of the application starts while the import is out.
    fireEvent.change(await screen.findByRole('textbox', { name: 'Notes', hidden: true }), {
      target: { value: 'Typed' },
    });
    fireEvent.submit(screen.getByRole('form', { name: 'Application details', hidden: true }));
    await waitFor(() => expect(server.save).toHaveBeenCalledTimes(1));
    recording.answer({ created: [], existing: ['evidence-2'], missing: [] });

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: 'Recorded, but not attached yet',
        description:
          'The application is being saved, so the items were not attached. They are on the Evidence tab. Press Attach again in a moment.',
        variant: 'destructive',
      })
    );
    // The attach sent no save of its own, and did not say it had finished.
    expect(server.save).toHaveBeenCalledTimes(1);
    expect(saves()[0][2]).not.toHaveProperty('evidenceIds');
    expect(toast).not.toHaveBeenCalledWith(finished);
    expect(openDialog()).toBeInTheDocument();

    saving.answer({ item: APPLICATION });
    await waitFor(() => expect(attachButton(dialog)).toBeEnabled());
  });
});

describe('a save made from an older copy of the application (#1983)', () => {
  const stale = () =>
    Object.assign(new Error('The application changed since it was read; reload and try again'), {
      status: 409,
      code: 'CONFLICT',
    });
  const applicationReads = () =>
    api.getJSON.mock.calls.filter(([path]) => path === 'cms/ambassador/applications').length;
  const ifMatchOf = (call) => call?.[3]?.headers?.['If-Match'];

  it('names the version it was made from, and when refused reads the application again and says so', async () => {
    server.applications = [{ ...APPLICATION, _etag: '"v1"' }];
    server.record.mockImplementation(importing({ existing: ['evidence-2'] }));
    server.save.mockImplementationOnce(async () => {
      // Another tab attached a row first; this tab still holds version v1.
      server.applications = [
        { ...APPLICATION, evidenceIds: ['evidence-1', 'evidence-other'], _etag: '"v2"' },
      ];
      throw stale();
    });
    const dialog = await choose(['Second Example Talk']);
    const readsBefore = applicationReads();
    fireEvent.click(attachButton(dialog));

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: 'Recorded, but not attached yet',
        description:
          'This application was changed in another tab or window, so nothing was saved here. The page now shows what is stored: tick or attach again.',
        variant: 'destructive',
      })
    );
    expect(ifMatchOf(api.sendJSON.mock.calls[0])).toBe('"v1"');
    await waitFor(() => expect(applicationReads()).toBe(readsBefore + 1));

    // Pressed again, the save is made from what is stored now and keeps the other tab's row.
    await waitFor(() => expect(attachButton(dialog)).toBeEnabled());
    fireEvent.click(attachButton(dialog));
    await closed();
    expect(ifMatchOf(api.sendJSON.mock.calls[1])).toBe('"v2"');
    expect(saves()[1]).toEqual([
      APPLICATION_PATH,
      'PATCH',
      { evidenceIds: ['evidence-1', 'evidence-other', 'evidence-2'] },
    ]);
  });

  it('a tick on the checklist names the version too', async () => {
    server.applications = [{ ...APPLICATION, _etag: '"v1"' }];
    render(<Page />);
    fireEvent.click(await screen.findByRole('checkbox', { name: /^Second Example Talk / }));
    await waitFor(() => expect(api.sendJSON).toHaveBeenCalledTimes(1));
    expect(saves()[0]).toEqual([
      APPLICATION_PATH,
      'PATCH',
      { evidenceIds: ['evidence-1', 'evidence-2'] },
    ]);
    expect(ifMatchOf(api.sendJSON.mock.calls[0])).toBe('"v1"');
  });

  it('a save of the details names the version, and sends only what was typed', async () => {
    server.applications = [{ ...APPLICATION, _etag: '"v1"' }];
    render(<Page />);
    fireEvent.change(await screen.findByRole('textbox', { name: 'Notes', hidden: true }), {
      target: { value: 'Typed' },
    });
    fireEvent.submit(screen.getByRole('form', { name: 'Application details', hidden: true }));
    await waitFor(() => expect(api.sendJSON).toHaveBeenCalledTimes(1));
    expect(saves()[0]).toEqual([APPLICATION_PATH, 'PATCH', { notes: 'Typed' }]);
    expect(ifMatchOf(api.sendJSON.mock.calls[0])).toBe('"v1"');
  });

  it('a field changed elsewhere is asked about, and saved over only when told to', async () => {
    server.applications = [{ ...APPLICATION, _etag: '"v1"' }];
    server.save.mockImplementationOnce(async () => {
      server.applications = [{ ...APPLICATION, notes: 'From the phone', _etag: '"v2"' }];
      throw stale();
    });
    render(<Page />);
    fireEvent.change(await screen.findByRole('textbox', { name: 'Notes', hidden: true }), {
      target: { value: 'Typed' },
    });
    const form = screen.getByRole('form', { name: 'Application details', hidden: true });
    fireEvent.submit(form);
    expect(await screen.findByText(/Changed somewhere else since you started/)).toHaveTextContent(
      'Notes'
    );
    // Not saved while the question is open.
    fireEvent.submit(form);
    expect(api.sendJSON).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Keep what I typed' }));
    fireEvent.submit(form);
    await waitFor(() => expect(api.sendJSON).toHaveBeenCalledTimes(2));
    expect(saves()[1]).toEqual([APPLICATION_PATH, 'PATCH', { notes: 'Typed' }]);
    expect(ifMatchOf(api.sendJSON.mock.calls[1])).toBe('"v2"');
  });
});
