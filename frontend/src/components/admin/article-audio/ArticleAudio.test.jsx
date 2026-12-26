import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const api = vi.hoisted(() => ({ getJSON: vi.fn(), sendJSON: vi.fn(), authedFetch: vi.fn() }));
const jobs = vi.hoisted(() => ({ runJob: vi.fn() }));
vi.mock('@/lib/api', () => api);
vi.mock('@/lib/jobs', () => jobs);

import ArticleAudioButton, { canHaveAudio } from './ArticleAudioButton';
import { skippedLine } from './ArticleAudioPanel';

const A = '20261226090000aaaaaa';
const B = '20261226091500bbbbbb';
const take = (id, over = {}) => ({
  id,
  durationSeconds: 300,
  outOfDate: false,
  licenceProblem: null,
  ...over,
});
const status = (over = {}) => ({
  ok: true,
  canMake: true,
  reason: null,
  text: { characters: 5200, creditsNeeded: 5200, leftOut: { codeBlocks: 2, tables: 1 } },
  month: { creditsUsed: 1000, creditsAllowed: 20000 },
  plan: { creditsLeft: 90000, creditsError: null },
  run: null,
  take: null,
  live: null,
  ...over,
});
const item = { id: 'content-1', type: 'blog' };

async function open(answer) {
  api.getJSON.mockResolvedValue(answer);
  render(<ArticleAudioButton item={item} title="State backends" />);
  fireEvent.click(screen.getByRole('button', { name: 'Audio' }));
  return within(await screen.findByRole('dialog'));
}

beforeEach(() => {
  vi.clearAllMocks();
  api.authedFetch.mockResolvedValue({ arrayBuffer: async () => new ArrayBuffer(3) });
  api.sendJSON.mockResolvedValue({ ok: true });
  URL.createObjectURL = vi.fn(() => 'blob:sound');
  URL.revokeObjectURL = vi.fn();
});
afterEach(cleanup);

describe('the Audio window', () => {
  it('says what a reading costs before anything is spent, and reads nothing until it is opened', async () => {
    api.getJSON.mockResolvedValue(status());
    render(<ArticleAudioButton item={item} title="State backends" />);
    expect(api.getJSON).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Audio' }));
    expect(await screen.findByText('5,200 credits')).toBeInTheDocument();
    expect(screen.getByText(/1,000 of the 20,000 credits/)).toHaveTextContent('90,000 left');
    expect(screen.getByText(/2 code blocks and 1 table skipped/)).toBeInTheDocument();
    expect(jobs.runJob).not.toHaveBeenCalled();
  });

  it('makes one take for a double press, then offers it to listen to', async () => {
    const dialog = await open(status());
    const make = await dialog.findByRole('button', { name: 'Make audio' });
    jobs.runJob.mockResolvedValue({ status: 'succeeded' });
    api.getJSON.mockResolvedValue(status({ take: take(A) }));
    fireEvent.click(make);
    fireEvent.click(make);
    // Nothing is downloaded until it is asked for.
    const load = await dialog.findByRole('button', {
      name: 'Load audio: Newest audio, not live yet',
    });
    expect(api.authedFetch).not.toHaveBeenCalled();
    fireEvent.click(load);
    expect(
      await dialog.findByLabelText('Newest audio, not live yet', { selector: 'audio' })
    ).toBeInTheDocument();
    expect(jobs.runJob).toHaveBeenCalledTimes(1);
    expect(jobs.runJob.mock.calls[0].slice(0, 2)).toEqual([
      'make-article-audio',
      { contentId: 'content-1' },
    ]);
    expect(api.sendJSON).not.toHaveBeenCalled();
  });

  it('clears a failed read once a read works, and says a failed run once', async () => {
    api.getJSON.mockRejectedValueOnce(new Error('The connection was lost.'));
    render(<ArticleAudioButton item={item} title="State backends" />);
    fireEvent.click(screen.getByRole('button', { name: 'Audio' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The connection was lost.');
    api.getJSON.mockResolvedValue(status());
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    const make = await screen.findByRole('button', { name: 'Make audio' });
    expect(screen.queryByRole('alert')).toBeNull();

    jobs.runJob.mockResolvedValue({ status: 'failed', error: 'Out of credits.' });
    api.getJSON.mockResolvedValue(status({ run: { status: 'failed', error: 'Out of credits.' } }));
    fireEvent.click(make);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/^Out of credits\.$/));
    await waitFor(() => expect(make).toBeEnabled());
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('says it waits for the server update when the server has no such route', async () => {
    api.getJSON.mockRejectedValue(
      Object.assign(new Error('x failed with HTTP 404. Try again or check the logs.'), {
        status: 404,
      })
    );
    render(<ArticleAudioButton item={item} title="State backends" />);
    fireEvent.click(screen.getByRole('button', { name: 'Audio' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('once the server update is in');
  });

  it('puts the newest live, naming the one listened to', async () => {
    const dialog = await open(status({ take: take(B), live: take(A) }));
    fireEvent.click(await dialog.findByRole('button', { name: 'Put it live' }));
    await waitFor(() =>
      expect(api.sendJSON).toHaveBeenCalledWith('cms/article-audio/content-1/live', 'POST', {
        takeId: B,
      })
    );
  });

  it('says when the live audio is out of date', async () => {
    const live = take(A, { outOfDate: true });
    const dialog = await open(status({ take: live, live }));
    expect(await dialog.findByText('Audio is out of date')).toBeInTheDocument();
    expect(dialog.queryByRole('button', { name: 'Put it live' })).toBeNull();
    expect(dialog.getByRole('button', { name: 'Make it again' })).toBeEnabled();
  });

  it('will not make audio when the server says why not, or the plan is short', async () => {
    let dialog = await open(status({ canMake: false, reason: 'Choose the Article voice first.' }));
    expect(await dialog.findByText('Choose the Article voice first.')).toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'Make audio' })).toBeDisabled();
    cleanup();
    dialog = await open(status({ plan: { creditsLeft: 10, creditsError: null } }));
    expect(await dialog.findByText(/not have enough credits/)).toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'Make audio' })).toBeDisabled();
  });

  it('keeps audio with no licence off the site', async () => {
    const dialog = await open(status({ take: take(A, { licenceProblem: 'Not on a paid plan.' }) }));
    expect(await dialog.findByText('Not on a paid plan.')).toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'Put it live' })).toBeDisabled();
  });

  it('asks before it removes, and shows a refusal', async () => {
    const dialog = await open(status({ take: take(A), live: take(A) }));
    fireEvent.click(await dialog.findByRole('button', { name: 'Remove the audio' }));
    expect(api.sendJSON).not.toHaveBeenCalled();
    api.sendJSON.mockRejectedValue(new Error('Audio is being made now.'));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    expect(await screen.findByText('Audio is being made now.')).toBeInTheDocument();
    expect(api.sendJSON).toHaveBeenCalledWith('cms/article-audio/content-1', 'DELETE');
  });

  it('shows why the last try failed', async () => {
    jobs.runJob.mockResolvedValue({ status: 'failed', error: 'Out of credits.' });
    const dialog = await open(status());
    fireEvent.click(await dialog.findByRole('button', { name: 'Make audio' }));
    expect(await dialog.findByText('Out of credits.')).toBeInTheDocument();
  });

  it('is offered for articles, not for interviews or architecture pages', () => {
    expect(
      ['blog', 'news', 'framework', 'coder_corner'].every((type) => canHaveAudio({ id: '1', type }))
    ).toBe(true);
    expect(['interview', 'architecture'].some((type) => canHaveAudio({ id: '1', type }))).toBe(
      false
    );
    expect(skippedLine({ codeBlocks: 0, tables: 0 })).toBeNull();
  });
});
