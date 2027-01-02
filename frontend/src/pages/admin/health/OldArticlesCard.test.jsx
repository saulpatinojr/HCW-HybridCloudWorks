/**
 * The Health page's Old article store card (ADR 0064, step 3): it reads only
 * when pressed, says plainly when a check is not complete, and deletes only
 * what was selected and confirmed after a complete one.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AdminRoleProvider } from '@/hooks/useAdminRole';
import OldArticlesCard, {
  NOT_AVAILABLE_YET,
  NO_DELETE_YET,
  OLD_ARTICLES_ROUTE,
} from './OldArticlesCard';
import { DELETE_AT_ONCE, OLD_ARTICLES_DELETE_ROUTE } from './useOldArticlesDelete';
import { GROUP_WORDS, outcomeSentence, summaryText } from './oldArticlesWords';

const getJSON = vi.fn();
const postJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: (...args) => postJSON(...args),
}));
vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));

const record = (title, more = {}) => ({
  title,
  date: '2025-02-01T00:00:00.000Z',
  reason: `Example reason for ${title}.`,
  public: false,
  picture: false,
  linked: false,
  ...more,
});

const group = (id, ...records) => ({ id, count: records.length, records });

const ANSWER = {
  ok: true,
  complete: true,
  problems: [],
  checkedAt: '2026-12-31T10:20:30.000Z',
  total: 4,
  read: 4,
  unread: 0,
  compared: { articles: 23, notes: 7 },
  notRead: ['yearly-archive', 'nightly-backup'],
  dates: {
    created: { oldest: '2024-01-02T00:00:00.000Z', newest: '2025-06-07T00:00:00.000Z', without: 1 },
    changed: { oldest: null, newest: null, without: 4 },
    written: { oldest: '2026-08-01T00:00:00.000Z', newest: '2026-08-01T00:00:00.000Z', without: 0 },
  },
  counts: { public: 1, published: 2, picture: 1, linked: 1 },
  groups: [
    group('copy-current', record('First example', { public: true, linked: true })),
    group('copy-kept'),
    group('note'),
    group('different-text', record('Second example', { match: 50 })),
    group('only-here', record('')),
    group('empty', record('Fourth example', { date: null })),
    group('not-sorted'),
  ],
};

const NOT_COMPLETE = { ...ANSWER, complete: false, problems: ['articles-list', 'out-of-time'] };

const draw = (role = 'super_admin') =>
  render(
    <AdminRoleProvider value={role}>
      <OldArticlesCard />
    </AdminRoleProvider>
  );

const press = () => fireEvent.click(screen.getByRole('button', { name: 'Check the old store' }));

beforeEach(() => {
  getJSON.mockReset();
  getJSON.mockResolvedValue(ANSWER);
  postJSON.mockReset();
  postJSON.mockImplementation(async (_route, { records }) => ({
    ok: true,
    deleted: records.map(({ id }) => id),
    changed: [],
    failed: [],
  }));
});

describe('OldArticlesCard', () => {
  it('is drawn for super_admin only', () => {
    for (const role of ['publisher', 'editor', null]) {
      const { container, unmount } = draw(role);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
    expect(getJSON).not.toHaveBeenCalled();
  });

  it('reads nothing until the button is pressed, and then once', async () => {
    draw();
    expect(getJSON).not.toHaveBeenCalled();
    press();
    expect(screen.getByRole('button', { name: 'Checking' })).toBeDisabled();
    await screen.findByTestId('old-articles-result');
    expect(getJSON.mock.calls).toEqual([[OLD_ARTICLES_ROUTE]]);
  });

  it('shows the outcome, the counts and each record with its reason', async () => {
    draw();
    press();
    expect(await screen.findByTestId('old-articles-outcome')).toHaveTextContent(
      'Complete: all 4 records were read. 1 are copies, 1 are empty or nearly empty, and 2 need a look before anything is deleted.'
    );
    expect(
      screen.getByText(/Created: 2024-01-02 to 2025-06-07 \(1 without this date\)/, {
        selector: 'li',
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Last changed: no record has this date/, { selector: 'li' })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Not looked at: the yearly archive files and the nightly backups/, {
        selector: 'li',
      })
    ).toBeInTheDocument();
    const copies = within(screen.getByTestId('old-group-copy-current'));
    expect(copies.getByText('First example')).toBeInTheDocument();
    expect(copies.getByText('2025-02-01 · public · linked from an article')).toBeInTheDocument();
    expect(
      within(screen.getByTestId('old-group-only-here')).getByText('No title')
    ).toBeInTheDocument();
  });

  it('offers no delete when the live server sends no ids, and says why', async () => {
    draw();
    press();
    expect(await screen.findByText(NO_DELETE_YET)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /delete/i })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('says first that a check is not complete, and why', async () => {
    getJSON.mockResolvedValue(NOT_COMPLETE);
    draw();
    press();
    const outcome = await screen.findByTestId('old-articles-outcome');
    expect(outcome).toHaveTextContent(
      'Not complete: the current articles could not be read; the time limit of one minute was reached. Do not delete anything on this result.'
    );
    expect(outcome).not.toHaveTextContent(/copies/);
  });

  it.each([404, 405])(
    'says it is not available yet when the live server answers %i',
    async (status) => {
      getJSON.mockRejectedValue(Object.assign(new Error('Not found'), { status }));
      draw();
      press();
      expect(await screen.findByText(NOT_AVAILABLE_YET)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Check the old store' })).toBeEnabled();
    }
  );

  it('says a failure plainly and drops the last result', async () => {
    draw();
    press();
    await screen.findByTestId('old-articles-result');
    getJSON.mockRejectedValue(
      Object.assign(new Error('The old article store could not be checked.'), { status: 500 })
    );
    press();
    expect(
      await screen.findByText(/The check failed: The old article store could not be checked/)
    ).toBeInTheDocument();
    expect(screen.queryByTestId('old-articles-result')).toBeNull();
  });

  it('does not take an answer without its parts for a result', async () => {
    getJSON.mockResolvedValue({});
    draw();
    press();
    expect(await screen.findByText(/the answer was incomplete/)).toBeInTheDocument();
  });

  it('copies the summary, and shows it as text for when it cannot', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    draw();
    press();
    fireEvent.click(await screen.findByRole('button', { name: 'Copy the summary' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(summaryText(ANSWER)));
    expect(await screen.findByText('Copied.')).toBeInTheDocument();
    expect(screen.getByLabelText('The summary as text')).toHaveValue(summaryText(ANSWER));
    writeText.mockRejectedValue(new Error('refused'));
    fireEvent.click(screen.getByRole('button', { name: 'Copy the summary' }));
    expect(await screen.findByText(/did not allow the copy/)).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});

describe('deleting', () => {
  const many = (size, name) =>
    Array.from({ length: size }, (_, at) =>
      record(`${name} ${at}`, { id: `${name}-${at}`, version: `v${at}` })
    );
  const withIds = (empty = 30) => ({
    ...ANSWER,
    total: empty + 2,
    groups: [
      group('copy-current', record('Linked', { id: 'linked', version: 'v', linked: true })),
      group('only-here', record('Only here', { id: 'only', version: 'v' })),
      group('empty', ...many(empty, 'Empty')),
    ],
  });
  const shown = async (answer) => {
    getJSON.mockResolvedValue(answer);
    draw();
    press();
    await screen.findByTestId('old-articles-result');
  };
  const confirm = (name) => {
    fireEvent.click(screen.getByRole('button', { name }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
  };
  const sent = () => postJSON.mock.calls.flatMap(([, { records }]) => records.map(({ id }) => id));

  it('deletes a whole group, a batch at a time, after one question', async () => {
    await shown(withIds());
    expect(screen.getByRole('button', { name: 'Delete selected' })).toBeDisabled();
    fireEvent.click(screen.getByLabelText('Select all 30 in this group'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete 30 records' }));
    expect(screen.getByRole('dialog')).toHaveTextContent(/Delete 30 records for good\?/);
    const question = screen.getByRole('dialog');
    expect(within(question).getAllByRole('listitem')).toHaveLength(30);
    expect(question).toHaveTextContent(/Empty or nearly empty: 30/);
    expect(postJSON).not.toHaveBeenCalled();
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete 30 records' })
    );
    expect(await screen.findByText('Deleted 30 records.')).toBeInTheDocument();
    expect(postJSON.mock.calls.map(([route, body]) => [route, body.records.length])).toEqual([
      [OLD_ARTICLES_DELETE_ROUTE, DELETE_AT_ONCE],
      [OLD_ARTICLES_DELETE_ROUTE, 5],
    ]);
    expect(postJSON.mock.calls[0][1].records[0]).toEqual({ id: 'Empty-0', version: 'v0' });
    expect(screen.getAllByTestId('old-article')).toHaveLength(2);
    expect(screen.getByTestId('old-articles-outcome')).toHaveTextContent(
      'Left after deleting: 2 of the records this check read. 1 are copies, 0 are empty'
    );
  });

  it('deletes one record, and nothing when the question is cancelled', async () => {
    await shown(withIds());
    fireEvent.click(screen.getByLabelText('Select Only here'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete 1 record' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(postJSON).not.toHaveBeenCalled();
    confirm('Delete 1 record');
    await screen.findByText('Deleted 1 record.');
    expect(sent()).toEqual(['only']);
    expect(screen.queryByText('Only here')).toBeNull();
  });

  it('shows one ticked in another group, and says how many are in each', async () => {
    await shown(withIds(2));
    fireEvent.click(screen.getByLabelText('Select Linked'));
    fireEvent.click(screen.getByLabelText('Select all 2 in this group'));
    expect(screen.getByText('1 selected')).toBeInTheDocument();
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete 3 records' }));
    expect(screen.getByRole('dialog')).toHaveTextContent(
      /Linked \(2025-02-01 · linked from an article\)/
    );
  });

  it('runs once, and lets no check start until it has finished', async () => {
    let finish;
    postJSON.mockReturnValue(
      new Promise((resolve) => {
        finish = () => resolve({ ok: true, deleted: ['only'], changed: [], failed: [] });
      })
    );
    await shown(withIds(2));
    fireEvent.click(screen.getByLabelText('Select Only here'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete 1 record' }));
    const yes = within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete 1 record' });
    fireEvent.click(yes);
    fireEvent.click(yes);
    expect(postJSON).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Check the old store' })).toBeDisabled();
    expect(screen.getByText(/Stay on this page until it finishes/)).toBeInTheDocument();
    finish();
    await screen.findByText('Deleted 1 record.');
    expect(screen.getByRole('button', { name: 'Check the old store' })).toBeEnabled();
  });

  it('takes an answer without its parts for a failure, and hides nothing', async () => {
    postJSON.mockResolvedValue({ deleted: ['only'] });
    await shown(withIds(2));
    fireEvent.click(screen.getByLabelText('Select Only here'));
    confirm('Delete 1 record');
    await screen.findByText(/It stopped there: The answer was incomplete/);
    expect(screen.getByLabelText('Select Only here')).toBeChecked();
  });

  it('says so when the last record is gone', async () => {
    await shown({
      ...ANSWER,
      total: 1,
      groups: [group('empty', record('Last', { id: 'l', version: 'v' }))],
    });
    fireEvent.click(screen.getByLabelText('Select Last'));
    confirm('Delete 1 record');
    expect(await screen.findByText('Deleted 1 record.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete selected' })).toBeDisabled();
  });

  it('leaves a record an article names out of "select all"', async () => {
    await shown(withIds());
    const copies = within(screen.getByTestId('old-group-copy-current'));
    expect(copies.queryByLabelText(/Select all/)).toBeNull();
    expect(copies.getByText(/1 still linked from an article/)).toBeInTheDocument();
    expect(copies.getByLabelText('Select Linked')).not.toBeChecked();
  });

  it('keeps what was not deleted, and says so', async () => {
    postJSON.mockResolvedValue({
      ok: true,
      deleted: ['Empty-0'],
      changed: ['Empty-1'],
      failed: ['Empty-2'],
    });
    await shown(withIds(3));
    fireEvent.click(screen.getByLabelText('Select all 3 in this group'));
    confirm('Delete 3 records');
    expect(
      await screen.findByText(
        /Deleted 1 record\. 1 record changed since the check and was left alone/
      )
    ).toHaveTextContent(/1 record could not be deleted/);
    expect(screen.getByLabelText('Select Empty 1')).not.toBeChecked();
    expect(screen.getByLabelText('Select Empty 2')).toBeChecked();
  });

  it('stops when a request fails, and can go on', async () => {
    postJSON.mockRejectedValueOnce(Object.assign(new Error('Not now.'), { status: 500 }));
    await shown(withIds());
    fireEvent.click(screen.getByLabelText('Select all 30 in this group'));
    confirm('Delete 30 records');
    expect(await screen.findByText(/Deleted 0 records\. It stopped there:/)).toHaveTextContent(
      /30 records may still be there/
    );
    expect(postJSON).toHaveBeenCalledTimes(1);
    confirm('Delete 30 records');
    expect(await screen.findByText('Deleted 30 records.')).toBeInTheDocument();
  });

  it('offers nothing to delete after a check that is not complete', async () => {
    await shown({ ...withIds(), complete: false, problems: ['notes'] });
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /delete/i })).toBeNull();
  });
});

describe('the words', () => {
  it('the summary holds the counts of every group and every record', () => {
    const text = summaryText(ANSWER);
    expect(text).toContain('Old article store, checked 2026-12-31 10:20 UTC');
    for (const { id, count } of ANSWER.groups)
      expect(text).toContain(`${GROUP_WORDS[id].label}: ${count}`);
    expect(text).toContain('- Second example (2025-02-01): Example reason for Second example.');
    expect(text).toContain('- Fourth example (no date): ');
    expect(summaryText(NOT_COMPLETE)).toContain('Not complete:');
  });

  it('an answer that does not say it is complete is not', () => {
    expect(outcomeSentence({ ...ANSWER, complete: undefined, problems: undefined })).toMatch(
      /^Not complete/
    );
    expect(outcomeSentence({ complete: true, trimmed: true, total: 0, groups: [] })).toMatch(
      /^Every record this check found has been deleted/
    );
    expect(outcomeSentence({ ...NOT_COMPLETE, problems: ['something-new'] })).toContain(
      'something-new'
    );
  });
});
