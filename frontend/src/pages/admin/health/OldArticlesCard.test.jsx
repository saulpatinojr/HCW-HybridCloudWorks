/**
 * The Health page's Old article store card (ADR 0064, step 3): it reads only
 * when pressed, says plainly when a check is not complete, and offers no way
 * to delete anything.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AdminRoleProvider } from '@/hooks/useAdminRole';
import OldArticlesCard, { NOT_AVAILABLE_YET, OLD_ARTICLES_ROUTE } from './OldArticlesCard';
import { GROUP_WORDS, outcomeSentence, summaryText } from './oldArticlesWords';

const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: (...args) => getJSON(...args) }));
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

  it('offers no way to delete', async () => {
    draw();
    press();
    await screen.findByTestId('old-articles-result');
    expect(screen.queryByRole('button', { name: /delete|remove/i })).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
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
    expect(outcomeSentence({ ...NOT_COMPLETE, problems: ['something-new'] })).toContain(
      'something-new'
    );
  });
});
