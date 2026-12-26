import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({ getJSON: vi.fn(), sendJSON: vi.fn(), authedFetch: vi.fn() }));
const jobs = vi.hoisted(() => ({ runJob: vi.fn() }));
vi.mock('@/lib/api', () => api);
vi.mock('@/lib/jobs', () => jobs);

import IntroMusicCard from './IntroMusicCard';

const A = '20261226090000aaaaaa';
const B = '20261226091500bbbbbb';
const PROMPT = 'Warm piano with a soft beat';
const track = (id) => ({ id, prompt: PROMPT, durationSeconds: 5, credits: 75 });
const intro = (over = {}) => ({
  run: null,
  draft: null,
  saved: null,
  useFor: { podcast: false, learning: false },
  limits: { minSeconds: 3, maxSeconds: 10, minPrompt: 10, maxPrompt: 500, creditsPerSecond: 15 },
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  api.authedFetch.mockResolvedValue({ arrayBuffer: async () => new ArrayBuffer(3) });
  URL.createObjectURL = vi.fn(() => 'blob:sound');
  URL.revokeObjectURL = vi.fn();
});
afterEach(cleanup);

async function show(record) {
  api.getJSON.mockResolvedValue({ ok: true, intro: record });
  render(<IntroMusicCard authReady />);
  return screen.findByLabelText('Describe the music');
}

describe('IntroMusicCard', () => {
  it('starts with both switches off and unusable until music is saved', async () => {
    await show(intro());
    for (const name of ['New podcast episodes', 'New Learning episodes']) {
      expect(screen.getByRole('switch', { name })).toBeDisabled();
    }
    expect(screen.getByRole('button', { name: 'Make' })).toBeDisabled();
    expect(screen.getByText('Uses about 75 credits.')).toBeInTheDocument();
  });

  it('waits quietly for a server without the route, and clears a failed read once one works', async () => {
    api.getJSON.mockRejectedValue(
      Object.assign(new Error('cms/intro-music failed with HTTP 404. Try again.'), { status: 404 })
    );
    render(<IntroMusicCard authReady />);
    expect(await screen.findByText(/once the server update is in/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    cleanup();

    api.getJSON.mockRejectedValueOnce(new Error('The connection was lost.'));
    api.getJSON.mockResolvedValue({ ok: true, intro: intro() });
    render(<IntroMusicCard authReady />);
    expect(await screen.findByRole('alert')).toHaveTextContent('The connection was lost.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText('Describe the music')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('makes music from the description, once', async () => {
    const box = await show(intro());
    fireEvent.change(box, { target: { value: `  ${PROMPT} ` } });
    fireEvent.change(screen.getByLabelText('Seconds'), { target: { value: '8' } });
    jobs.runJob.mockResolvedValue({ status: 'succeeded' });
    api.getJSON.mockResolvedValue({ ok: true, intro: intro({ draft: track(A) }) });
    const make = screen.getByRole('button', { name: 'Make' });
    fireEvent.click(make);
    fireEvent.click(make);
    expect(await screen.findByRole('button', { name: 'Save this music' })).toBeInTheDocument();
    expect(jobs.runJob).toHaveBeenCalledTimes(1);
    expect(jobs.runJob.mock.calls[0].slice(0, 2)).toEqual([
      'make-intro-music',
      { prompt: PROMPT, seconds: 8 },
    ]);
  });

  it('will not make a length ElevenLabs is not asked for here', async () => {
    const box = await show(intro());
    fireEvent.change(box, { target: { value: PROMPT } });
    fireEvent.change(screen.getByLabelText('Seconds'), { target: { value: '30' } });
    expect(screen.getByRole('button', { name: 'Make' })).toBeDisabled();
    expect(screen.getByText('Choose 3 to 10 seconds.')).toBeInTheDocument();
  });

  it('saves the draft it played, and turns one use on', async () => {
    await show(intro({ draft: track(B), saved: track(A) }));
    api.sendJSON.mockResolvedValue({ ok: true, intro: intro({ saved: track(B) }) });
    fireEvent.click(screen.getByRole('button', { name: 'Save this music' }));
    await waitFor(() => expect(screen.queryByText('Newest, not saved')).toBeNull());
    expect(api.sendJSON).toHaveBeenLastCalledWith('cms/intro-music', 'PUT', { saveDraft: B });
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: 'New podcast episodes' })).toBeEnabled()
    );
    fireEvent.click(screen.getByRole('switch', { name: 'New podcast episodes' }));
    await waitFor(() =>
      expect(api.sendJSON).toHaveBeenLastCalledWith('cms/intro-music', 'PUT', {
        useFor: { podcast: true },
      })
    );
  });

  it('asks before it removes', async () => {
    await show(intro({ saved: track(A) }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove the music' }));
    expect(api.sendJSON).not.toHaveBeenCalled();
    api.sendJSON.mockResolvedValue({ ok: true, intro: intro() });
    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(screen.queryByText('Saved music')).toBeNull());
    expect(api.sendJSON).toHaveBeenCalledWith('cms/intro-music', 'DELETE');
  });

  it('says what went wrong and offers another try', async () => {
    api.getJSON.mockRejectedValue(new Error('Not found'));
    render(<IntroMusicCard authReady />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Not found');
    api.getJSON.mockResolvedValue({ ok: true, intro: intro() });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText('Describe the music')).toBeInTheDocument();
  });

  const own = (over = {}) => ({ id: B, source: 'upload', prompt: '', durationSeconds: 6, ...over });
  const WORDS = 'warm piano, slow tempo';

  it('shows no upload where the server does not take one', async () => {
    await show(intro());
    expect(screen.queryByRole('button', { name: 'Upload music' })).toBeNull();
    cleanup();
    await show(intro({ canUpload: true }));
    expect(screen.getByRole('button', { name: 'Upload music' })).toBeEnabled();
  });

  it('has the owner’s own file described once, and fills the empty description with it', async () => {
    const box = await show(intro({ draft: own() }));
    expect(box).toHaveValue('');
    expect(screen.getByText('From your own file')).toBeInTheDocument();
    const press = screen.getByRole('button', { name: 'Describe it' });
    expect(press).toHaveAccessibleDescription(/about 90 credits/);
    jobs.runJob.mockResolvedValue({ status: 'succeeded' });
    api.getJSON.mockResolvedValue({
      ok: true,
      intro: intro({ draft: own({ description: WORDS }) }),
    });
    fireEvent.click(press);
    fireEvent.click(press);
    await waitFor(() => expect(box).toHaveValue(WORDS));
    expect(jobs.runJob).toHaveBeenCalledTimes(1);
    expect(jobs.runJob.mock.calls[0].slice(0, 2)).toEqual(['describe-intro-music', { trackId: B }]);
    expect(screen.getByText(/is in the box above/)).toBeInTheDocument();
  });

  it('keeps what the owner typed, and offers the file’s description beside it', async () => {
    const box = await show(intro({ draft: own() }));
    fireEvent.change(box, { target: { value: PROMPT } });
    jobs.runJob.mockResolvedValue({ status: 'succeeded' });
    api.getJSON.mockResolvedValue({
      ok: true,
      intro: intro({ draft: own({ description: WORDS }) }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Describe it' }));
    const use = await screen.findByRole('button', { name: 'Use this description' });
    expect(box).toHaveValue(PROMPT);
    fireEvent.click(use);
    expect(box).toHaveValue(WORDS);
  });

  it('never loses a description the owner typed and already made music from', async () => {
    const box = await show(intro());
    fireEvent.change(box, { target: { value: PROMPT } });
    jobs.runJob.mockResolvedValue({ status: 'succeeded' });
    const answer = (draft) => api.getJSON.mockResolvedValue({ ok: true, intro: intro({ draft }) });
    answer({ ...own(), source: 'made', prompt: PROMPT });
    fireEvent.click(screen.getByRole('button', { name: 'Make' }));
    await screen.findByText('Newest, not saved');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Make' })).toBeEnabled());
    answer(own({ description: WORDS }));
    fireEvent.click(screen.getByRole('button', { name: 'Make' }));
    await screen.findByText('From your own file');
    expect(box).toHaveValue(PROMPT);
  });

  it('gives each file its own cost', async () => {
    await show(
      intro({
        draft: own({ durationSeconds: 3 }),
        saved: own({ id: 'other', durationSeconds: 10 }),
      })
    );
    const [draft, saved] = screen.getAllByRole('button', { name: 'Describe it' });
    expect(draft).toHaveAccessibleDescription(/about 45 credits/);
    expect(saved).toHaveAccessibleDescription(/about 150 credits/);
  });

  it('says which work is running, and starts no other', async () => {
    await show(intro({ draft: own(), run: { status: 'making', kind: 'describe', trackId: B } }));
    expect(screen.getByRole('button', { name: 'Describing…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Make' })).toBeDisabled();
  });
});
