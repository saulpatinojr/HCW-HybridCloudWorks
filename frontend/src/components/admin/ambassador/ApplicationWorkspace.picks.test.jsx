/**
 * The two places in an application that offer what other Pages already hold
 * (#1951), drawn in the real workspace with a stand-in for the page's data.
 *
 * The Links list's Pick button. What must hold: a pick fills a link row with
 * the record's link and its title and nothing else; it marks the form
 * unsaved as typing does and is saved by the form's own Save; a record whose
 * link is already a row cannot be picked; the technology filter starts on
 * the first of the program's technologies that the source names, worked out
 * again for each source, with a certification's lower-case vendor read as
 * the same name (#1985); for a program that names no technology its
 * provider is tried, and because names are read in one spelling a provider
 * that is a provider-list name matches in any capitals (before, only the
 * exact stored spelling did), while any other provider must match letter
 * for letter; a list that cannot be read leaves the rows typed as before;
 * and nothing in the dialog saves the application.
 *
 * "Attach from Pages" on the checklist. What must hold: the records chosen
 * go through the evidence import and then one save of the attached ids; a
 * record already attached cannot be chosen; a record already recorded is
 * attached, not recorded again; what is typed in the form below and not yet
 * saved is left alone; and a list that cannot be read changes nothing.
 *
 * The most an application keeps attached (500). What must hold: the dialog
 * stops the ticks at the room left and says so; nothing is recorded for a
 * choice there is no room for; a save that would pass 500 is never sent;
 * and a tick on the checklist is refused the same way.
 */
import React, { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PROVIDER_OPTIONS } from '@/config/admin';

const loadRecords = vi.fn();
const toast = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: vi.fn(), postJSON: vi.fn(), sendJSON: vi.fn() }));
// The real module's list, limits and link rules, with only the request replaced.
vi.mock('@/lib/recordSources', async (importOriginal) => ({
  ...(await importOriginal()),
  loadRecords: (...args) => loadRecords(...args),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));
// Readiness and uploads are other tests' subjects; here they are quiet.
vi.mock('./useReadiness', () => ({
  default: () => ({ loading: false, loaded: false, data: null }),
}));
vi.mock('./useApplicationUpload', async (importOriginal) => ({
  ...(await importOriginal()),
  default: () => ({ uploading: false, upload: vi.fn(), removeFile: vi.fn(), download: vi.fn() }),
}));

const { default: ApplicationWorkspace } = await import('./ApplicationWorkspace');

const PROGRAM = {
  id: 'program-example',
  name: 'Example Program',
  provider: 'Example Cloud',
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
  links: [{ label: 'Example Portfolio', url: 'https://example.com/portfolio' }],
  responses: [],
  files: [],
  history: [],
  notes: '',
};

// evidence-1 is attached; evidence-2 is recorded and not attached.
const EVIDENCE = [
  {
    id: 'evidence-1',
    title: 'Example Talk',
    date: '2026-07-01',
    sourceModule: 'speaking',
    sourceId: 'event-1',
    programIds: [],
  },
  {
    id: 'evidence-2',
    title: 'Second Example Talk',
    date: '2026-08-01',
    sourceModule: 'speaking',
    sourceId: 'event-2',
    programIds: [],
  },
];

const talk = (n, title, extra = {}) => ({
  id: `event-${n}`,
  title,
  date: `2026-0${6 + n}-01`,
  url: `https://example.com/talk-${n}`,
  technology: 'Example Cloud',
  technologies: ['Example Cloud'],
  ...extra,
});
const TALKS = [
  talk(1, 'Example Talk'),
  talk(2, 'Second Example Talk'),
  talk(3, 'Third Example Talk', { technology: '', technologies: [] }),
];
const PIECES = [
  {
    id: 'piece-1',
    title: 'Example Piece',
    date: '2026-08-14',
    url: 'https://example.com/example-piece',
    technology: 'Example Cloud',
  },
  {
    id: 'piece-2',
    title: 'Example Portfolio Piece',
    date: '2026-08-15',
    url: 'https://example.com/portfolio',
    technology: '',
  },
  { id: 'piece-3', title: 'Piece Without A Link', date: '2026-08-16', url: null, technology: '' },
];
// A certification's vendor is kept in lower case by its own Page.
const CERTIFICATIONS = [
  {
    id: 'cert-1',
    title: 'Example Certification',
    date: '2026-05-01',
    url: 'https://example.com/verify/cert-1',
    technology: 'example cloud',
  },
];

const ANSWERS = {
  speaking: { rows: TALKS, total: TALKS.length, technologies: ['Example Cloud'] },
  content: { rows: PIECES, total: PIECES.length, technologies: ['Example Cloud'] },
  certifications: { rows: CERTIFICATIONS, total: 1, technologies: ['example cloud'] },
};

/** What the stand-in page was asked to write, and what it should answer. */
let calls;

/**
 * The workspace with the application and the Evidence tab's rows held the
 * way the page holds them: a save changes the application, and the
 * first step of an attach adds the rows it recorded and hands back the list
 * as it then stands. The page's real writes, with their messages, are in
 * ApplicationWorkspace.attach.test.jsx.
 */
function Harness({ program = PROGRAM, application: first = APPLICATION }) {
  const [application, setApplication] = useState(first);
  const [evidence, setEvidence] = useState(EVIDENCE);
  const hub = {
    busyIds: new Set(),
    isBusy: () => false,
    writes: {
      patchApplication: async (id, body, options) => {
        calls.patch(id, body, options);
        if (calls.refusePatch) return null;
        const next = { ...application, ...body };
        setApplication(next);
        return next;
      },
      recordForAttach: async (source, ids, programIds) => {
        const result = calls.record(source, ids, programIds);
        if (!result) return null;
        const rows = [...evidence, ...result.created];
        setEvidence(rows);
        return { ...result, evidence: rows };
      },
      attachEvidence: async (id, evidenceIds) => {
        calls.attach(id, evidenceIds);
        if (calls.refuseAttach) return null;
        const next = { ...application, evidenceIds };
        setApplication(next);
        return next;
      },
      deleteApplication: vi.fn(),
    },
  };
  return (
    <>
      <ApplicationWorkspace
        application={application}
        program={program}
        evidence={evidence}
        hub={hub}
        onClose={() => {}}
      />
      {/* What a save from somewhere else on the page does to the application. */}
      <button type="button" onClick={() => setApplication(calls.changed)}>
        Change the application
      </button>
    </>
  );
}

const form = () => screen.getByRole('form', { name: 'Application details' });
const unsaved = () => screen.queryByText('Unsaved changes');
const field = (id) => document.getElementById(id);
const linkRow = (index) => ({
  label: field(`application-link-${index}-label`),
  url: field(`application-link-${index}-url`),
});
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

/** Press a button that opens a dialog and wait for it. Answers the button and the dialog's queries. */
async function open(name) {
  const button = screen.getByRole('button', { name });
  fireEvent.click(button);
  return { button, dialog: within(await screen.findByRole('dialog', { name })) };
}
const from = (dialog, source) =>
  fireEvent.change(dialog.getByRole('combobox', { name: 'From' }), { target: { value: source } });

/**
 * Press "Select all available" once the list the program's technology asks
 * for has landed. The dialog first draws the whole list and then asks for
 * the filtered one, and until that answer is in the button is held back and
 * a press does nothing (#2035). A test that pressed it straight away passed
 * or failed by how fast the second answer came, and on a slow runner it
 * failed later with "called 0 times" (#2064). So the press waits for the
 * button to be released, every time.
 */
async function pressSelectAll(dialog) {
  const selectAll = dialog.getByRole('button', { name: 'Select all available' });
  await waitFor(() => expect(selectAll).not.toHaveAttribute('aria-disabled'));
  fireEvent.click(selectAll);
}

beforeEach(() => {
  toast.mockReset();
  loadRecords.mockReset().mockImplementation((source) => Promise.resolve(ANSWERS[source]));
  calls = {
    patch: vi.fn(),
    refusePatch: false,
    record: vi.fn(() => ({ created: [], existing: [], missing: [] })),
    attach: vi.fn(),
    refuseAttach: false,
    changed: APPLICATION,
  };
});

describe('a link picked from another Page', () => {
  it('adds a row with the record’s link and title, and marks the form unsaved as typing would', async () => {
    render(<Harness />);
    expect(unsaved()).not.toBeInTheDocument();
    const { button, dialog } = await open('Pick a link');
    from(dialog, 'content');
    fireEvent.click(await dialog.findByRole('button', { name: /^Example Piece ?2026/ }));
    await closed();

    expect(linkRow(1).label).toHaveValue('Example Piece');
    expect(linkRow(1).url).toHaveValue('https://example.com/example-piece');
    // The row that was there is as it was.
    expect(linkRow(0).label).toHaveValue('Example Portfolio');
    expect(linkRow(0).url).toHaveValue('https://example.com/portfolio');
    expect(unsaved()).toBeInTheDocument();
    await waitFor(() => expect(button).toHaveFocus());
    // Nothing was saved by picking.
    expect(calls.patch).not.toHaveBeenCalled();
  });

  it('is saved by the form’s own Save, as a link and its label and nothing else of the record', async () => {
    render(<Harness />);
    const { dialog } = await open('Pick a link');
    from(dialog, 'content');
    fireEvent.click(await dialog.findByRole('button', { name: /^Example Piece ?2026/ }));
    await closed();
    fireEvent.submit(form());
    await waitFor(() => expect(calls.patch).toHaveBeenCalledTimes(1));
    const [id, body] = calls.patch.mock.calls.at(-1);
    expect(id).toBe('application-1');
    expect(body.links).toEqual([
      { label: 'Example Portfolio', url: 'https://example.com/portfolio' },
      { label: 'Example Piece', url: 'https://example.com/example-piece' },
    ]);
    // No id, date, technology or source of the record anywhere in what is sent.
    const sent = JSON.stringify(body);
    for (const part of ['piece-1', '2026-08-14', 'Example Cloud', 'content']) {
      expect(sent, part).not.toContain(part);
    }
    // And picking attached nothing: the attached evidence is not part of this save.
    expect(body).not.toHaveProperty('evidenceIds');
  });

  it('can come from any of the three Pages, starting on talks', async () => {
    render(<Harness />);
    const { dialog } = await open('Pick a link');
    expect(
      within(dialog.getByRole('combobox', { name: 'From' }))
        .getAllByRole('option')
        .map((option) => option.textContent)
    ).toEqual(['Talks', 'Certifications', 'Live pieces']);
    expect(await dialog.findByRole('button', { name: /^Third Example Talk/ })).toBeInTheDocument();
    from(dialog, 'certifications');
    fireEvent.click(await dialog.findByRole('button', { name: /^Example Certification/ }));
    await closed();
    expect(linkRow(1).label).toHaveValue('Example Certification');
    expect(linkRow(1).url).toHaveValue('https://example.com/verify/cert-1');
  });

  it('fills the empty row that "Add links" just made, and keeps a label typed on it', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /Add links/ }));
    fireEvent.change(linkRow(1).label, { target: { value: 'My own words' } });
    const { dialog } = await open('Pick a link');
    from(dialog, 'content');
    fireEvent.click(await dialog.findByRole('button', { name: /^Example Piece ?2026/ }));
    await closed();
    expect(linkRow(1).label).toHaveValue('My own words');
    expect(linkRow(1).url).toHaveValue('https://example.com/example-piece');
    // No third row was added.
    expect(linkRow(2).url).toBeNull();
  });

  it('does not offer a record whose link is already a row, or one with no link, and says why', async () => {
    render(<Harness />);
    const { dialog } = await open('Pick a link');
    from(dialog, 'content');
    const added = await dialog.findByRole('button', { name: /^Example Portfolio Piece/ });
    expect(added).toHaveAttribute('aria-disabled', 'true');
    expect(added).toHaveAccessibleName(/already added$/);
    fireEvent.click(added);
    const without = dialog.getByRole('button', { name: /^Piece Without A Link/ });
    expect(without).toHaveAccessibleName(/without a link$/);
    fireEvent.click(without);
    expect(screen.getByRole('dialog', { name: 'Pick a link' })).toBeInTheDocument();
    expect(dialog.getByRole('status')).toHaveTextContent(
      '1 available · 1 already added · 1 without a link'
    );
    expect(linkRow(1).url).toBeNull();
    expect(unsaved()).not.toBeInTheDocument();
  });

  it('marks a record "already added" as soon as it has been picked', async () => {
    render(<Harness />);
    const { button, dialog } = await open('Pick a link');
    from(dialog, 'content');
    fireEvent.click(await dialog.findByRole('button', { name: /^Example Piece ?2026/ }));
    await closed();
    fireEvent.click(button);
    const again = within(await screen.findByRole('dialog', { name: 'Pick a link' }));
    from(again, 'content');
    expect(await again.findByRole('button', { name: /^Example Piece ?2026/ })).toHaveAccessibleName(
      /already added$/
    );
  });

  it('can still be typed into, and a typed row is saved as before', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /Add links/ }));
    fireEvent.change(linkRow(1).url, { target: { value: 'https://example.com/typed-by-hand' } });
    expect(linkRow(1).url).toHaveValue('https://example.com/typed-by-hand');
    expect(linkRow(1).url).toHaveAttribute('type', 'url');
    expect(unsaved()).toBeInTheDocument();
  });

  it('leaves the list usable when the picker cannot be read', async () => {
    // The website can go live before the server route that lists the records.
    loadRecords.mockRejectedValue(new Error('the service is not there yet'));
    render(<Harness />);
    const { button, dialog } = await open('Pick a link');
    expect(await dialog.findByRole('alert')).toHaveTextContent(
      'Could not read the list: could not reach the server.'
    );
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await closed();
    await waitFor(() => expect(button).toHaveFocus());
    expect(unsaved()).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Add links/ }));
    fireEvent.change(linkRow(1).url, { target: { value: 'https://example.com/pasted-by-hand' } });
    expect(linkRow(1).url).toHaveValue('https://example.com/pasted-by-hand');
    expect(unsaved()).toBeInTheDocument();
    expect(calls.patch).not.toHaveBeenCalled();
  });

  it('never saves the application from inside the dialog: not by Enter in the search box, not by a press', async () => {
    render(<Harness />);
    const { dialog } = await open('Pick a link');
    await dialog.findByRole('button', { name: /^Third Example Talk/ });
    const search = dialog.getByRole('searchbox', { name: 'Search titles' });
    // The search box belongs to no form, so Enter in it has nothing to send.
    expect(search.form).toBeNull();
    fireEvent.keyDown(search, { key: 'Enter', code: 'Enter' });
    for (const each of dialog.getAllByRole('button')) expect(each.form).toBeNull();
    fireEvent.click(dialog.getByRole('button', { name: /^Third Example Talk/ }));
    await closed();
    expect(calls.patch).not.toHaveBeenCalled();
    expect(calls.record).not.toHaveBeenCalled();
  });

  it('offers nothing once the list has the 50 links the server keeps, and says the list is full', async () => {
    const links = Array.from({ length: 50 }, (_, index) => ({
      label: `Link ${index + 1}`,
      url: `https://example.com/link-${index + 1}`,
    }));
    render(<Harness application={{ ...APPLICATION, links }} />);
    const { dialog } = await open('Pick a link');
    const talk = await dialog.findByRole('button', { name: /^Third Example Talk/ });
    expect(talk).toHaveAttribute('aria-disabled', 'true');
    expect(talk).toHaveAccessibleName(/cannot be picked \(list is full\)$/);
    expect(dialog.getByRole('status')).toHaveTextContent(
      '0 available · 3 cannot be picked (list is full)'
    );
    fireEvent.click(talk);
    expect(screen.getByRole('dialog', { name: 'Pick a link' })).toBeInTheDocument();
    // No 51st row, and nothing to save.
    expect(linkRow(50).url).toBeNull();
    expect(unsaved()).not.toBeInTheDocument();
  });

  it('sits beside "Add links", shows at most three words, and does not send the form', () => {
    render(<Harness />);
    const pick = screen.getByRole('button', { name: 'Pick a link' });
    expect(pick.parentElement).toBe(
      screen.getByRole('button', { name: /Add links/ }).parentElement
    );
    expect(pick.textContent.trim().split(/\s+/).length).toBeLessThanOrEqual(3);
    expect(pick).toHaveAttribute('type', 'button');
    // The row of buttons wraps on a narrow screen.
    expect(pick.parentElement).toHaveClass('flex', 'flex-wrap');
  });
});

describe('the technology the pickers start on', () => {
  const technologyOf = (source) =>
    loadRecords.mock.calls.filter(([asked]) => asked === source).at(-1)[1].technology;

  it('is the program’s technology for a source that names exactly that one (a name the provider list does not have)', async () => {
    render(<Harness />);
    const { dialog } = await open('Pick a link');
    await waitFor(() => expect(technologyOf('speaking')).toBe('Example Cloud'));
    expect(dialog.getByRole('combobox', { name: 'Technology' })).toHaveValue('Example Cloud');
    // The talk that names no technology is filtered out by the server; here
    // the stand-in answers every talk, so only the request is checked.
    from(dialog, 'content');
    await waitFor(() => expect(technologyOf('content')).toBe('Example Cloud'));
  });

  it('is "All technologies" for a source that spells a name the provider list does not have another way: such a name is not matched loosely', async () => {
    render(<Harness />);
    const { dialog } = await open('Pick a link');
    from(dialog, 'certifications');
    await dialog.findByRole('button', { name: /^Example Certification/ });
    expect(technologyOf('certifications')).toBe('');
    expect(dialog.getByRole('combobox', { name: 'Technology' })).toHaveValue('');
  });

  it('is "All technologies" for a program whose technology no source names', async () => {
    render(<Harness program={{ ...PROGRAM, provider: 'A Vendor Nobody Names' }} />);
    const { dialog } = await open('Pick a link');
    await dialog.findByRole('button', { name: /^Third Example Talk/ });
    expect(loadRecords).toHaveBeenCalledTimes(1);
    expect(technologyOf('speaking')).toBe('');
  });

  it('is the same for "Attach from Pages"', async () => {
    render(<Harness />);
    const { dialog } = await open('Attach from Pages');
    await waitFor(() => expect(technologyOf('speaking')).toBe('Example Cloud'));
    expect(dialog.getByRole('combobox', { name: 'Technology' })).toHaveValue('Example Cloud');
  });

  describe('for a program that names its technologies (#1985)', () => {
    // Names from the portal's provider list, as a program, a talk and a live
    // piece store them. A certification stores the same vendor in lower case.
    const [FIRST, SECOND, THIRD] = PROVIDER_OPTIONS.map((option) => option.value);
    // The program is about the first and the third; its provider is the
    // second, to show the provider is not used once technologies are named.
    const NAMING = { ...PROGRAM, provider: SECOND, technologies: [FIRST, THIRD] };
    const technologyBox = (dialog) => dialog.getByRole('combobox', { name: 'Technology' });

    beforeEach(() => {
      const answers = {
        // Talks name the program's first technology and its provider.
        speaking: { ...ANSWERS.speaking, technologies: [FIRST, SECOND] },
        // Live pieces name only the program's second choice, and its provider.
        content: { ...ANSWERS.content, technologies: [SECOND, THIRD] },
        // Certifications name the first one their own way, in lower case.
        certifications: {
          rows: [{ ...CERTIFICATIONS[0], technology: FIRST.toLowerCase() }],
          total: 1,
          technologies: [FIRST.toLowerCase(), 'other'],
        },
      };
      loadRecords.mockImplementation((source) => Promise.resolve(answers[source]));
    });

    it('starts on the first of them the source names, and works it out again for each source', async () => {
      render(<Harness program={NAMING} />);
      const { dialog } = await open('Pick a link');
      await waitFor(() => expect(technologyOf('speaking')).toBe(FIRST));
      expect(technologyBox(dialog)).toHaveValue(FIRST);
      // Live pieces do not name the first, so the next one the program names is used.
      from(dialog, 'content');
      await waitFor(() => expect(technologyOf('content')).toBe(THIRD));
      expect(technologyBox(dialog)).toHaveValue(THIRD);
    });

    it('starts certifications on it too, although they spell the vendor in lower case', async () => {
      render(<Harness program={NAMING} />);
      const { dialog } = await open('Pick a link');
      from(dialog, 'certifications');
      await waitFor(() => expect(technologyOf('certifications')).toBe(FIRST));
      expect(technologyBox(dialog)).toHaveValue(FIRST);
      // The pull-down lists the vendor once, in the provider list's spelling.
      expect(
        within(technologyBox(dialog))
          .getAllByRole('option')
          .map((option) => option.value)
      ).toEqual(['', FIRST, 'other']);
    });

    it('is the same for "Attach from Pages"', async () => {
      render(<Harness program={NAMING} />);
      const { dialog } = await open('Attach from Pages');
      await waitFor(() => expect(technologyOf('speaking')).toBe(FIRST));
      from(dialog, 'certifications');
      await waitFor(() => expect(technologyOf('certifications')).toBe(FIRST));
      expect(technologyBox(dialog)).toHaveValue(FIRST);
    });

    it('is "All technologies" when no source names any of them: the provider is not tried', async () => {
      // Every source names the provider, and none names the one technology.
      render(<Harness program={{ ...NAMING, technologies: [THIRD] }} />);
      const { dialog } = await open('Pick a link');
      await dialog.findByRole('button', { name: /^Third Example Talk/ });
      expect(loadRecords).toHaveBeenCalledTimes(1);
      expect(technologyOf('speaking')).toBe('');
      expect(technologyBox(dialog)).toHaveValue('');
    });

    it('tries the provider for a program that names none', async () => {
      for (const technologies of [[], undefined]) {
        loadRecords.mockClear();
        const view = render(<Harness program={{ ...NAMING, technologies }} />);
        const { dialog } = await open('Pick a link');
        await waitFor(() => expect(technologyOf('speaking')).toBe(SECOND));
        expect(technologyBox(dialog)).toHaveValue(SECOND);
        view.unmount();
      }
    });

    it('matches a provider that is a provider-list name in other capitals, which the exact match before this change did not', async () => {
      // No technologies, and a provider typed in capitals. The list stores
      // the same name with one capital, and certifications in lower case.
      const typed = FIRST.toUpperCase();
      expect(typed).not.toBe(FIRST);
      render(<Harness program={{ ...NAMING, provider: typed, technologies: [] }} />);
      const { dialog } = await open('Pick a link');
      await waitFor(() => expect(technologyOf('speaking')).toBe(FIRST));
      expect(technologyBox(dialog)).toHaveValue(FIRST);
      from(dialog, 'certifications');
      await waitFor(() => expect(technologyOf('certifications')).toBe(FIRST));
      expect(technologyBox(dialog)).toHaveValue(FIRST);
    });
  });
});

describe('Attach from Pages', () => {
  const box = (dialog, title) => dialog.findByRole('checkbox', { name: new RegExp(`^${title}`) });
  const attachButton = (dialog) => dialog.getByRole('button', { name: /^Attach/ });

  it('records what is not on the Evidence tab yet, once, under this program, and attaches every row chosen in one save', async () => {
    // event-2 is recorded already (evidence-2); event-3 is not.
    calls.record.mockReturnValue({
      created: [
        {
          id: 'evidence-3',
          title: 'Third Example Talk',
          date: '2026-09-01',
          sourceModule: 'speaking',
          sourceId: 'event-3',
          programIds: ['program-example'],
        },
      ],
      existing: ['evidence-2'],
      missing: [],
    });
    render(<Harness />);
    const { button, dialog } = await open('Attach from Pages');
    fireEvent.click(await box(dialog, 'Second Example Talk'));
    fireEvent.click(await box(dialog, 'Third Example Talk'));
    expect(attachButton(dialog)).toHaveTextContent('Attach 2 items');
    fireEvent.click(attachButton(dialog));
    await closed();

    expect(calls.record).toHaveBeenCalledTimes(1);
    expect(calls.record).toHaveBeenCalledWith(
      'speaking',
      ['event-2', 'event-3'],
      ['program-example']
    );
    expect(calls.attach).toHaveBeenCalledTimes(1);
    expect(calls.attach).toHaveBeenCalledWith('application-1', [
      'evidence-1',
      'evidence-3',
      'evidence-2',
    ]);
    expect(toast).toHaveBeenCalledWith({
      title: 'Attach finished',
      description: '2 attached · 1 recorded on the Evidence tab first',
    });
    await waitFor(() => expect(button).toHaveFocus());
    // The checklist now shows all three as attached.
    for (const title of ['Example Talk', 'Second Example Talk', 'Third Example Talk']) {
      expect(screen.getByRole('checkbox', { name: new RegExp(`^${title} `) })).toBeChecked();
    }
  });

  it('shows a record already attached as ticked and switched off, and never sends it', async () => {
    render(<Harness />);
    const { dialog } = await open('Attach from Pages');
    const attached = await box(dialog, 'Example Talk');
    expect(attached).toBeDisabled();
    expect(attached).toBeChecked();
    expect(dialog.getByText(/· 2026-07-01 · Example Cloud · already attached/)).toBeInTheDocument();
    // Nothing chosen yet: nothing to attach.
    expect(attachButton(dialog)).toBeDisabled();
    await pressSelectAll(dialog);
    // Said here, so a press that did nothing fails on this line and not as a
    // missing call a second later.
    expect(attachButton(dialog)).toHaveTextContent('Attach 2 items');
    fireEvent.click(attachButton(dialog));
    await waitFor(() => expect(calls.record).toHaveBeenCalledTimes(1));
    expect(calls.record.mock.calls[0][1]).toEqual(['event-2', 'event-3']);
  });

  it('is saved at once and leaves the form below alone: what is typed and not saved stays, still unsaved', async () => {
    calls.record.mockReturnValue({ created: [], existing: ['evidence-2'], missing: [] });
    render(<Harness />);
    fireEvent.change(field('application-notes'), { target: { value: 'Typed and not saved' } });
    expect(unsaved()).toBeInTheDocument();
    const { dialog } = await open('Attach from Pages');
    fireEvent.click(await box(dialog, 'Second Example Talk'));
    fireEvent.click(attachButton(dialog));
    await closed();
    expect(field('application-notes')).toHaveValue('Typed and not saved');
    expect(unsaved()).toBeInTheDocument();
    // The one save was of the attached rows only: the form was not sent.
    expect(calls.attach).toHaveBeenCalledTimes(1);
    expect(calls.patch).not.toHaveBeenCalled();
  });

  it('does not mark the form unsaved by itself', async () => {
    calls.record.mockReturnValue({ created: [], existing: ['evidence-2'], missing: [] });
    render(<Harness />);
    const { dialog } = await open('Attach from Pages');
    fireEvent.click(await box(dialog, 'Second Example Talk'));
    fireEvent.click(attachButton(dialog));
    await closed();
    expect(unsaved()).not.toBeInTheDocument();
  });

  it('says so when a record could not be found or its row had been removed, and attaches only what is there', async () => {
    calls.record.mockReturnValue({
      created: [],
      existing: ['evidence-removed'],
      missing: ['event-3'],
    });
    render(<Harness />);
    const { dialog } = await open('Attach from Pages');
    fireEvent.click(await box(dialog, 'Second Example Talk'));
    fireEvent.click(await box(dialog, 'Third Example Talk'));
    fireEvent.click(attachButton(dialog));
    await closed();
    // Nothing to attach, so the application is not saved at all.
    expect(calls.attach).not.toHaveBeenCalled();
    expect(calls.patch).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith({
      title: 'Attach finished',
      description:
        '0 attached · 1 not found any more · 1 not attached: recorded before, then removed from the Evidence tab',
    });
  });

  it('keeps the dialog open, with the choice, when the import is refused', async () => {
    calls.record.mockReturnValue(null);
    render(<Harness />);
    const { dialog } = await open('Attach from Pages');
    fireEvent.click(await box(dialog, 'Second Example Talk'));
    fireEvent.click(attachButton(dialog));
    await waitFor(() => expect(calls.record).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('dialog', { name: 'Attach from Pages' })).toBeInTheDocument();
    expect(await box(dialog, 'Second Example Talk')).toBeChecked();
    expect(calls.attach).not.toHaveBeenCalled();
  });

  it('keeps the dialog open when the rows were recorded but the save of the application is refused', async () => {
    calls.record.mockReturnValue({ created: [], existing: ['evidence-2'], missing: [] });
    calls.refuseAttach = true;
    render(<Harness />);
    const { dialog } = await open('Attach from Pages');
    fireEvent.click(await box(dialog, 'Second Example Talk'));
    fireEvent.click(attachButton(dialog));
    await waitFor(() => expect(calls.attach).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('dialog', { name: 'Attach from Pages' })).toBeInTheDocument();
    expect(await box(dialog, 'Second Example Talk')).toBeChecked();
    // Nothing says "finished" when it did not.
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'Attach finished' }));
  });

  it('starts the choice again when another Page is chosen: a tick belongs to one source', async () => {
    render(<Harness />);
    const { dialog } = await open('Attach from Pages');
    fireEvent.click(await box(dialog, 'Second Example Talk'));
    expect(attachButton(dialog)).toHaveTextContent('Attach 1 item');
    from(dialog, 'content');
    await box(dialog, 'Example Piece');
    expect(attachButton(dialog)).toBeDisabled();
    fireEvent.click(await box(dialog, 'Example Piece'));
    fireEvent.click(attachButton(dialog));
    await waitFor(() => expect(calls.record).toHaveBeenCalledTimes(1));
    expect(calls.record).toHaveBeenCalledWith('content', ['piece-1'], ['program-example']);
  });

  it('changes nothing when the list cannot be read: the dialog says so and closes', async () => {
    loadRecords.mockRejectedValue(new Error('the service is not there yet'));
    render(<Harness />);
    const { button, dialog } = await open('Attach from Pages');
    expect(await dialog.findByRole('alert')).toHaveTextContent('Could not read the list');
    expect(attachButton(dialog)).toBeDisabled();
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    await closed();
    await waitFor(() => expect(button).toHaveFocus());
    expect(calls.record).not.toHaveBeenCalled();
    expect(calls.attach).not.toHaveBeenCalled();
    expect(calls.patch).not.toHaveBeenCalled();
    // The checklist's own tick still works.
    fireEvent.click(screen.getByRole('checkbox', { name: /^Second Example Talk / }));
    await waitFor(() =>
      expect(calls.patch).toHaveBeenCalledWith(
        'application-1',
        { evidenceIds: ['evidence-1', 'evidence-2'] },
        { quiet: true, etag: null }
      )
    );
  });

  it('is named in three words, is outside the form, and says in one line what attaching does', async () => {
    render(<Harness />);
    const button = screen.getByRole('button', { name: 'Attach from Pages' });
    expect(button.textContent.trim().split(/\s+/).length).toBeLessThanOrEqual(3);
    expect(button).toHaveTextContent('Attach from Pages');
    expect(button).toHaveAttribute('type', 'button');
    expect(button.closest('form')).toBeNull();
    fireEvent.click(button);
    const dialog = await screen.findByRole('dialog', { name: 'Attach from Pages' });
    expect(within(dialog).getByText(/^Each one chosen is attached/)).toHaveTextContent(
      'Each one chosen is attached to this application. One that is not on the Evidence tab yet is recorded there first, once, under Example Program.'
    );
  });

  it('is not offered for an application whose program no longer exists', () => {
    render(<Harness program={null} />);
    expect(screen.queryByRole('button', { name: 'Attach from Pages' })).not.toBeInTheDocument();
    expect(screen.getByText(/names a program that no longer exists/)).toBeInTheDocument();
  });
});

describe('the most an application keeps attached', () => {
  const box = (dialog, title) => dialog.findByRole('checkbox', { name: new RegExp(`^${title}`) });
  const attachButton = (dialog) => dialog.getByRole('button', { name: /^Attach/ });
  // An application with this many rows attached: evidence-1 and made-up ids after it.
  const attachedTo = (count) => ({
    ...APPLICATION,
    evidenceIds: [
      'evidence-1',
      ...Array.from({ length: count - 1 }, (_, index) => `evidence-more-${index + 1}`),
    ],
  });
  const FULL =
    'This application already has 500 items attached, the most it can have. Detach one first.';
  // What the first step answers for the second and third talks: one recorded before, one now.
  const TWO_ROWS = {
    created: [
      {
        id: 'evidence-3',
        title: 'Third Example Talk',
        date: '2026-09-01',
        sourceModule: 'speaking',
        sourceId: 'event-3',
        programIds: ['program-example'],
      },
    ],
    existing: ['evidence-2'],
    missing: [],
  };

  it('with 498 attached, lets 2 be chosen, says how much room there is, and attaches them', async () => {
    calls.record.mockReturnValue(TWO_ROWS);
    render(<Harness application={attachedTo(498)} />);
    const { dialog } = await open('Attach from Pages');
    expect(
      dialog.getByText('This application has room for 2 more items: it can have 500 attached.')
    ).toBeInTheDocument();
    fireEvent.click(await box(dialog, 'Second Example Talk'));
    fireEvent.click(await box(dialog, 'Third Example Talk'));
    expect(attachButton(dialog)).toHaveTextContent('Attach 2 items');

    fireEvent.click(attachButton(dialog));
    await closed();
    expect(calls.record).toHaveBeenCalledWith(
      'speaking',
      ['event-2', 'event-3'],
      ['program-example']
    );
    expect(calls.attach).toHaveBeenCalledTimes(1);
    expect(calls.attach.mock.calls[0][1]).toHaveLength(500);
  });

  it('with 499 attached, stops the ticks at the one there is room for', async () => {
    render(<Harness application={attachedTo(499)} />);
    const { dialog } = await open('Attach from Pages');
    expect(
      dialog.getByText('This application has room for 1 more item: it can have 500 attached.')
    ).toBeInTheDocument();
    await box(dialog, 'Second Example Talk');
    // Two could be chosen; "Select all" takes the one there is room for.
    await pressSelectAll(dialog);
    expect(attachButton(dialog)).toHaveTextContent('Attach 1 item');
    expect(dialog.getByRole('status')).toHaveTextContent('1 chosen, the most at one time');
    expect(await box(dialog, 'Third Example Talk')).toBeDisabled();
  });

  it('with 499 attached and 2 chosen, refuses before anything is recorded', async () => {
    // Two are chosen while there is room for two; then the application gains a row.
    calls.changed = attachedTo(499);
    render(<Harness application={attachedTo(498)} />);
    const { dialog } = await open('Attach from Pages');
    fireEvent.click(await box(dialog, 'Second Example Talk'));
    fireEvent.click(await box(dialog, 'Third Example Talk'));
    fireEvent.click(screen.getByRole('button', { name: 'Change the application', hidden: true }));
    await dialog.findByText('This application has room for 1 more item: it can have 500 attached.');

    fireEvent.click(attachButton(dialog));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: 'Could not attach',
        description:
          'This application has room for 1 more item, and 2 were chosen. It can have 500 attached: choose fewer, or detach some first.',
        variant: 'destructive',
      })
    );
    expect(calls.record).not.toHaveBeenCalled();
    expect(calls.attach).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Attach from Pages' })).toBeInTheDocument();
  });

  it('with 500 attached, offers nothing to choose and says why', async () => {
    render(<Harness application={attachedTo(500)} />);
    const { dialog } = await open('Attach from Pages');
    expect(dialog.getByText(FULL)).toBeInTheDocument();
    const second = await box(dialog, 'Second Example Talk');
    expect(second).toBeDisabled();
    expect(second).toHaveAccessibleName(/cannot be attached \(list is full\)$/);
    expect(dialog.getByRole('status')).toHaveTextContent(
      '0 available · 1 already attached · 2 cannot be attached (list is full)'
    );
    // Pressed once the list has landed, so "nothing chosen" is the button's answer.
    await pressSelectAll(dialog);
    expect(attachButton(dialog)).toBeDisabled();
    expect(calls.record).not.toHaveBeenCalled();
  });

  it('does not send a save that would pass 500, and says the items are recorded and the list is full', async () => {
    // One is chosen with room for one, and the answer names two rows.
    calls.record.mockReturnValue(TWO_ROWS);
    render(<Harness application={attachedTo(499)} />);
    const { dialog } = await open('Attach from Pages');
    fireEvent.click(await box(dialog, 'Second Example Talk'));
    fireEvent.click(attachButton(dialog));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: 'Recorded, but not attached yet',
        description:
          "The items are on the Evidence tab, but this application's attached list is full (500). Detach one, then press Attach again.",
        variant: 'destructive',
      })
    );
    expect(calls.attach).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Attach from Pages' })).toBeInTheDocument();
  });

  it('lets a tick on the checklist attach the 500th row, and refuses a 501st with the reason', async () => {
    const { unmount } = render(<Harness application={attachedTo(499)} />);
    fireEvent.click(screen.getByRole('checkbox', { name: /^Second Example Talk / }));
    await waitFor(() => expect(calls.patch).toHaveBeenCalledTimes(1));
    expect(calls.patch.mock.calls[0][1].evidenceIds).toHaveLength(500);
    expect(toast).not.toHaveBeenCalled();
    unmount();

    calls.patch.mockClear();
    render(<Harness application={attachedTo(500)} />);
    fireEvent.click(screen.getByRole('checkbox', { name: /^Second Example Talk / }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: 'Could not attach',
        description: FULL,
        variant: 'destructive',
      })
    );
    expect(calls.patch).not.toHaveBeenCalled();
    // Unticking is always allowed: it makes room.
    fireEvent.click(screen.getByRole('checkbox', { name: /^Example Talk / }));
    await waitFor(() => expect(calls.patch).toHaveBeenCalledTimes(1));
    expect(calls.patch.mock.calls[0][1].evidenceIds).toHaveLength(499);
  });
});
