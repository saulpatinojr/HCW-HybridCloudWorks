/**
 * A program's Technologies tick boxes on the Settings tab (#1985), drawn in
 * the real tab from the page's real data hook, with only the requests
 * replaced. What is checked is the request itself, because a server from
 * before the field refuses a save that names it:
 *
 *   - the boxes are the portal's provider list and show what is stored;
 *   - a save of an untouched program names no `technologies`;
 *   - a tick sends the whole list, and unticking every box sends `[]`;
 *   - a program with no such field (an older server's answer) reads as none
 *     and saves as it always did;
 *   - the small saves from the table (order, membership, enabled) carry one
 *     field each and never the list;
 *   - a save the server refuses leaves the dialog open with its ticks, and
 *     the message shows the server's own sentence.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PROVIDER_OPTIONS } from '@/config/admin';

const api = { getJSON: vi.fn(), postJSON: vi.fn(), sendJSON: vi.fn() };
const toast = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => api.getJSON(...args),
  postJSON: (...args) => api.postJSON(...args),
  sendJSON: (...args) => api.sendJSON(...args),
}));

const { default: SettingsTab } = await import('./SettingsTab');
const { default: useAmbassadorData } = await import('./useAmbassadorData');

const [FIRST, SECOND, THIRD] = PROVIDER_OPTIONS;

const program = (n, extra = {}) => ({
  id: `program-example-${n}`,
  name: `Example Program ${n}`,
  provider: 'Example Vendor',
  category: 'community-expert',
  enabled: true,
  order: n,
  membershipStatus: 'none',
  requirements: [],
  ...extra,
});
// The first names two technologies; the second is as a server from before
// the field answers a program, with no `technologies` at all.
const NAMING = program(1, { technologies: [FIRST.value, THIRD.value] });
const OLDER = program(2);

/** What the stand-in server holds. */
let programs;

const READS = {
  'cms/ambassador/programs': () => ({ items: programs }),
  'cms/ambassador/applications': () => ({ items: [] }),
  'cms/ambassador/evidence': () => ({ items: [] }),
};

/** The Settings tab, drawn from the page's own data hook. */
function Page() {
  const hub = useAmbassadorData(true, { toast });
  return <SettingsTab hub={hub} />;
}

const row = (item) => screen.getByText(item.name).closest('tr');
const editor = () => within(screen.getByRole('dialog'));
const boxes = () => within(editor().getByRole('group', { name: 'Technologies' }));
const box = (option) => boxes().getByRole('checkbox', { name: option.label });
const ticked = () =>
  boxes()
    .getAllByRole('checkbox')
    .filter((input) => input.checked)
    .map((input) => input.closest('label').textContent);
/** Every save sent, as `[path, method, body]`. */
const saves = () => api.sendJSON.mock.calls.map(([path, method, body]) => [path, method, body]);
const savedBody = () => api.sendJSON.mock.calls.at(-1)[2];
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

/** Draw the tab and open the editor of one program. */
async function edit(item) {
  render(<Page />);
  fireEvent.click(within(await waitFor(() => row(item))).getByRole('button', { name: /Edit/ }));
  await screen.findByRole('dialog');
}

const save = () => fireEvent.click(editor().getByRole('button', { name: 'Save program' }));

beforeEach(() => {
  toast.mockReset();
  programs = [NAMING, OLDER];
  api.getJSON.mockReset().mockImplementation(async (path) => READS[path]());
  api.postJSON.mockReset().mockImplementation(async (_path, body) => ({ item: body }));
  api.sendJSON.mockReset().mockImplementation(async (_path, _method, body) => ({ item: body }));
});

describe('the Technologies tick boxes in a program’s settings', () => {
  it('offers the provider list and ticks what the program stores', async () => {
    await edit(NAMING);
    expect(
      boxes()
        .getAllByRole('checkbox')
        .map((input) => input.closest('label').textContent)
    ).toEqual(PROVIDER_OPTIONS.map((option) => option.label));
    expect(ticked()).toEqual([FIRST.label, THIRD.label]);
  });

  it('says in one plain line what the boxes are for', async () => {
    await edit(NAMING);
    expect(editor().getByRole('group', { name: 'Technologies' })).toHaveAccessibleDescription(
      "A list opened from one of this program's applications starts on the first of these it has."
    );
  });

  it('shows none ticked for a program with no such field', async () => {
    await edit(OLDER);
    expect(ticked()).toEqual([]);
  });

  it('shows none ticked for a new program', async () => {
    render(<Page />);
    fireEvent.click(await screen.findByRole('button', { name: /Add program/ }));
    await screen.findByRole('dialog');
    expect(ticked()).toEqual([]);
  });
});

describe('what a program save sends', () => {
  it('names no `technologies` when the boxes were not touched', async () => {
    await edit(NAMING);
    fireEvent.change(editor().getByLabelText('Category'), { target: { value: 'training' } });
    save();
    await closed();
    expect(saves()).toHaveLength(1);
    const [[path, method, body]] = saves();
    expect([path, method]).toEqual([`cms/ambassador/programs/${NAMING.id}`, 'PATCH']);
    expect(body.category).toBe('training');
    expect(Object.keys(body)).not.toContain('technologies');
  });

  it('names none for a program with no such field either: the request an older server has always taken', async () => {
    await edit(OLDER);
    save();
    await closed();
    expect(Object.keys(savedBody())).not.toContain('technologies');
  });

  it('sends the whole list once a box is ticked', async () => {
    await edit(NAMING);
    fireEvent.click(box(SECOND));
    save();
    await closed();
    expect(savedBody().technologies).toEqual([FIRST.value, SECOND.value, THIRD.value]);
  });

  it('sends an empty list when every box is unticked', async () => {
    await edit(NAMING);
    fireEvent.click(box(FIRST));
    fireEvent.click(box(THIRD));
    expect(ticked()).toEqual([]);
    save();
    await closed();
    expect(savedBody()).toHaveProperty('technologies', []);
  });

  it('names none again when a box is ticked and then unticked', async () => {
    await edit(NAMING);
    fireEvent.click(box(SECOND));
    fireEvent.click(box(SECOND));
    save();
    await closed();
    expect(Object.keys(savedBody())).not.toContain('technologies');
  });

  it('adds a new program without the list unless a box is ticked, and with it when one is', async () => {
    render(<Page />);
    for (const tick of [false, true]) {
      api.postJSON.mockClear();
      fireEvent.click(await screen.findByRole('button', { name: /Add program/ }));
      await screen.findByRole('dialog');
      fireEvent.change(editor().getByLabelText('Name *'), { target: { value: 'Example Program' } });
      if (tick) fireEvent.click(box(SECOND));
      fireEvent.click(editor().getByRole('button', { name: 'Add program' }));
      await closed();
      const [[path, body]] = api.postJSON.mock.calls;
      expect(path).toBe('cms/ambassador/programs');
      expect(body.technologies).toEqual(tick ? [SECOND.value] : undefined);
      expect(Object.keys(body).includes('technologies')).toBe(tick);
    }
  });
});

describe('the small saves from the table', () => {
  it('carry one field each and never the list, for a program that names technologies', async () => {
    render(<Page />);
    const first = within(await waitFor(() => row(NAMING)));
    // The program state is worked out by the platform: the row has no control for it.
    expect(
      first.queryByRole('combobox', { name: `Membership status for ${NAMING.name}` })
    ).toBeNull();
    fireEvent.click(first.getByRole('button', { name: 'Disable' }));
    await waitFor(() => expect(saves()).toHaveLength(1));
    fireEvent.click(within(row(NAMING)).getByRole('button', { name: `Move ${NAMING.name} down` }));
    await waitFor(() => expect(saves()).toHaveLength(3));

    const path = `cms/ambassador/programs/${NAMING.id}`;
    expect(saves()).toEqual([
      [path, 'PATCH', { enabled: false }],
      [path, 'PATCH', { order: 2 }],
      [`cms/ambassador/programs/${OLDER.id}`, 'PATCH', { order: 1 }],
    ]);
  });
});

describe('a save the server refuses', () => {
  // What a server from before the field answers to a save that names it.
  const SENTENCE = 'Unknown program field(s): technologies';

  beforeEach(() => {
    api.sendJSON.mockRejectedValue(Object.assign(new Error(SENTENCE), { status: 400 }));
  });

  it('leaves the dialog open with its ticks, and the message shows the server’s sentence', async () => {
    await edit(OLDER);
    fireEvent.click(box(FIRST));
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    expect(toast).toHaveBeenCalledWith({
      title: 'Could not save the program',
      description: SENTENCE,
      variant: 'destructive',
    });
    // Nothing was lost: the dialog is there, the tick is there, and Save works again.
    expect(ticked()).toEqual([FIRST.label]);
    expect(editor().getByRole('button', { name: 'Save program' })).toBeEnabled();
  });

  it('can be got past by unticking the box: the save then names no `technologies` and goes through', async () => {
    await edit(OLDER);
    fireEvent.click(box(FIRST));
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    // The older server takes every save that does not name the field.
    api.sendJSON.mockImplementation(async (_path, _method, body) => ({ item: body }));
    fireEvent.click(box(FIRST));
    await waitFor(() =>
      expect(editor().getByRole('button', { name: 'Save program' })).toBeEnabled()
    );
    save();
    await closed();
    expect(Object.keys(savedBody())).not.toContain('technologies');
  });
});

describe('the evidence type tick boxes in a program’s settings', () => {
  it('are one group named by the label above them, and no label points at a missing box', async () => {
    await edit(NAMING);
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByRole('group', { name: 'Evidence types this program values' })
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: /Add requirement/ }));
    expect(within(dialog).getByRole('group', { name: 'Evidence types' })).toBeInTheDocument();
    // Every label that names a box by id names one that is on the page.
    for (const label of dialog.querySelectorAll('label[for]')) {
      expect(document.getElementById(label.getAttribute('for')), label.textContent).not.toBeNull();
    }
  });
});
