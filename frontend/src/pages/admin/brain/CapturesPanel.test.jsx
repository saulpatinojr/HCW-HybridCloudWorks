import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { captureApi } from '@/lib/brainApi';
import CapturesPanel from './CapturesPanel';

vi.mock('@/lib/brainApi', () => ({
  captureApi: {
    overview: vi.fn(),
    setPaused: vi.fn(),
    setReadPages: vi.fn(),
    rescue: vi.fn(),
    makeNote: vi.fn(),
    routeAgain: vi.fn(),
  },
}));

// Everything said here is invented for the test.
const capture = (receiptId, fields) => ({
  receiptId,
  status: 'received',
  reason: null,
  receivedAt: '2026-12-29T10:00:00Z',
  decidedAt: null,
  kind: 'idea',
  authorship: 'owner-words',
  sentBy: 'Koda',
  text: 'Example words.',
  cut: false,
  url: null,
  tags: [],
  proposedTerms: [],
  why: {},
  noteId: null,
  relatedNoteId: null,
  ...fields,
});
const list = (...items) => ({ items, more: false });
const nothing = {
  router: { paused: false, changedAt: null },
  windowDays: 30,
  recent: {
    counts: { received: 0, admitted: 0, proposed: 0, dropped: 0 },
    decided: 0,
    admissionRate: null,
  },
  before: {
    counts: { received: 0, admitted: 0, proposed: 0, dropped: 0 },
    decided: 0,
    admissionRate: null,
  },
  lists: { received: list(), admitted: list(), proposed: list(), dropped: list() },
};
const some = {
  ...nothing,
  recent: {
    counts: { received: 1, admitted: 1, proposed: 1, dropped: 1 },
    decided: 3,
    admissionRate: 33,
  },
  lists: {
    received: list(capture('cap_w', { text: 'Waiting words.' })),
    admitted: list(
      capture('cap_a', {
        status: 'admitted',
        reason: 'fits-existing-tag',
        text: 'Admitted words.',
        tags: ['topic/devops'],
        why: { 'topic/devops': ['terraform', 'github actions'] },
        noteId: 'capture-1',
      })
    ),
    proposed: {
      items: [
        capture('cap_p', {
          status: 'proposed',
          reason: 'new-area',
          text: 'Proposed words',
          cut: true,
          authorship: 'ai-written',
          url: 'https://example.com/garden',
          proposedTerms: ['garden', 'soil'],
        }),
      ],
      more: true,
    },
    dropped: list(capture('cap_d', { status: 'dropped', reason: 'not-useful', text: 'Hm.' })),
  },
};
const signals = {
  newsDays: 14,
  tags: [
    { tag: 'topic/devops', stories: 12, sites: 4, savedLinks: 0 },
    { tag: 'topic/ai', stories: 1, sites: 1, savedLinks: 2 },
  ],
  cut: false,
  areaDays: 90,
  areas: [{ topic: 'garden', rule: 'saved-links', metAt: '2026-12-29T10:00:00Z' }],
  moreAreas: false,
  rules: {
    savedLinks: { links: 4, sites: 2, days: 21 },
    ownIdeas: { ideaDays: 3, days: 14 },
  },
};
const mount = () => {
  const onOpen = vi.fn();
  render(<CapturesPanel onOpen={onOpen} />);
  return onOpen;
};
const section = (name) => within(screen.getByRole('region', { name }));
const button = (name) => screen.getByRole('button', { name });

beforeEach(() => {
  vi.resetAllMocks();
  captureApi.overview.mockResolvedValue(some);
});

describe('the captures window', () => {
  it('says what is empty in plain words, and shows no waiting list', async () => {
    captureApi.overview.mockResolvedValue(nothing);
    mount();
    expect(await screen.findByText('No capture has become a note yet.')).toBeInTheDocument();
    expect(screen.getByText('Nothing is held for you.')).toBeInTheDocument();
    expect(screen.getByText('Nothing was dropped.')).toBeInTheDocument();
    expect(screen.getByText(/Nothing was decided in the last 30 days/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Waiting' })).toBeNull();
  });

  it('says the server for it is not deployed yet when the live server is older', async () => {
    captureApi.overview.mockRejectedValue(Object.assign(new Error('failed'), { status: 404 }));
    mount();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /the server for this is not deployed yet/
    );
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
  });

  it('shows the server’s own sentence for any other failure, and Refresh tries again', async () => {
    captureApi.overview.mockRejectedValueOnce(
      Object.assign(new Error('Second Brain is unavailable for this account.'), {
        status: 404,
        code: 'UNAVAILABLE',
      })
    );
    mount();
    expect(await screen.findByRole('alert')).toHaveTextContent('unavailable for this account');
    await waitFor(() => expect(button('Refresh')).toBeEnabled());
    fireEvent.click(button('Refresh'));
    expect(await screen.findByText('Admitted words.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows whose words, the key, the reason, the tags and why, and opens the note', async () => {
    const onOpen = mount();
    await screen.findByText('Admitted words.');
    const admitted = section('Recently admitted');
    expect(admitted.getByText(/Idea · Sent by Koda · Your own words/)).toBeInTheDocument();
    expect(admitted.getByText('Its words fit a tag you already have.')).toBeInTheDocument();
    expect(
      admitted.getByText('Tags: topic/devops, from “terraform” and “github actions”')
    ).toBeInTheDocument();
    fireEvent.click(admitted.getByRole('button', { name: 'Open the note' }));
    expect(onOpen).toHaveBeenCalledWith('capture-1');

    const proposed = section('Proposed areas');
    expect(proposed.getByText(/Written by AI, not your words/)).toBeInTheDocument();
    expect(proposed.getByText('It may be about: garden, soil')).toBeInTheDocument();
    expect(proposed.getByText('Proposed words…')).toBeInTheDocument();
    expect(proposed.getByRole('link')).toHaveAttribute('href', 'https://example.com/garden');
    expect(proposed.getByText(/There are more/)).toBeInTheDocument();
    // An older server sends no tags to pick, so there is no button that would fail.
    expect(proposed.queryAllByRole('button', { name: /note|rescue/i })).toEqual([]);
    expect(screen.getByText(/33% became notes \(1 of 3\), 1 held, 1 dropped/)).toBeInTheDocument();
  });

  it('shows what the news is about and the new areas, with nothing to press', async () => {
    captureApi.overview.mockResolvedValue({ ...some, signals });
    mount();
    await screen.findByText('Admitted words.');
    const news = section('In the news');
    const [busiest, next] = news.getAllByRole('listitem');
    expect(busiest).toHaveTextContent('topic/devops: 12 stories from 4 sites');
    expect(next).toHaveTextContent('topic/ai: 1 story from 1 site, and 2 links you saved');
    expect(news.getByText(/no note, tag or draft is made from it/)).toBeInTheDocument();
    expect(news.getByText(/“garden”: at least 4 saved links from 2 or more sites/)).toBeVisible();
    // The question mark beside the title is the only button.
    expect(news.getAllByRole('button')).toHaveLength(1);
  });

  it('says so when nothing is counted and no new area met a rule', async () => {
    captureApi.overview.mockResolvedValue({
      ...some,
      signals: { ...signals, tags: [], areas: [] },
    });
    mount();
    await screen.findByText('Admitted words.');
    const news = section('In the news');
    expect(news.getByText(/Nothing was counted in these days/)).toBeInTheDocument();
    expect(news.getByText(/no new area met your rules/)).toBeInTheDocument();
  });

  it('leaves the news out when the live server is older and does not send it', async () => {
    mount();
    await screen.findByText('Admitted words.');
    expect(screen.queryByRole('region', { name: 'In the news' })).toBeNull();
  });

  it('pauses and resumes the router, and says which it is', async () => {
    mount();
    expect(await screen.findByText(/^Running\./)).toBeInTheDocument();
    await waitFor(() => expect(button('Pause')).toBeEnabled());
    captureApi.setPaused.mockResolvedValue({
      router: { paused: true, changedAt: '2026-12-29T11:00:00Z' },
    });
    fireEvent.click(button('Pause'));
    expect(await screen.findByText(/^Paused since/)).toBeInTheDocument();
    expect(captureApi.setPaused).toHaveBeenLastCalledWith(true);
    await waitFor(() => expect(button('Resume')).toBeEnabled());
    captureApi.setPaused.mockResolvedValue({
      router: { paused: false, changedAt: '2026-12-29T12:00:00Z' },
    });
    fireEvent.click(button('Resume'));
    expect(await screen.findByText(/^Running\./)).toBeInTheDocument();
    expect(captureApi.setPaused).toHaveBeenLastCalledWith(false);
  });

  it('switches the reading of saved pages on, and shows no switch when the live server is older', async () => {
    const { unmount } = render(<CapturesPanel onOpen={vi.fn()} />);
    await screen.findByText('Admitted words.');
    expect(screen.queryByRole('switch')).toBeNull();
    unmount();

    const router = { paused: false, readPages: false, changedAt: null };
    captureApi.overview.mockResolvedValue({ ...some, router });
    captureApi.setReadPages.mockResolvedValue({ router: { ...router, readPages: true } });
    mount();
    const control = await screen.findByRole('switch', { name: 'Read saved pages' });
    expect(control).not.toBeChecked();
    await waitFor(() => expect(control).toBeEnabled());
    fireEvent.click(control);
    await waitFor(() => expect(control).toBeChecked());
    expect(captureApi.setReadPages.mock.calls).toEqual([[true]]);
    expect(captureApi.setPaused).not.toHaveBeenCalled();
  });

  it('rescues a dropped capture once, with every button off while the request is out', async () => {
    let answer;
    captureApi.rescue.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        })
    );
    mount();
    await screen.findByText('Hm.');
    await waitFor(() => expect(button('Rescue')).toBeEnabled());
    fireEvent.click(button('Rescue'));
    for (const name of ['Rescue', 'Route again', 'Pause', 'Refresh'])
      expect(button(name)).toBeDisabled();
    fireEvent.click(button('Rescue'));
    expect(captureApi.rescue.mock.calls).toEqual([['cap_d']]);
    captureApi.overview.mockResolvedValue({
      ...some,
      lists: { ...some.lists, dropped: list() },
    });
    answer({ capture: {} });
    expect(await screen.findByText(/^Rescued\./)).toBeInTheDocument();
    expect(screen.getByText('Nothing was dropped.')).toBeInTheDocument();
    expect(screen.getByText(/^Rescued\./)).toHaveFocus();
  });

  it('ties every button of a capture to its words', async () => {
    mount();
    await screen.findByText('Hm.');
    expect(button('Rescue')).toHaveAccessibleDescription('Hm.');
    expect(button('Route again')).toHaveAccessibleDescription('Waiting words.');
    expect(button('Open the note')).toHaveAccessibleDescription('Admitted words.');
  });

  describe('make this a note', () => {
    const held = {
      ...some,
      noteTags: ['topic/ai', 'topic/devops', 'topic/finops'],
      mostNoteTags: 2,
      lists: {
        ...some.lists,
        proposed: list(
          capture('cap_p', {
            status: 'proposed',
            reason: 'middle-confidence',
            text: 'Held words.',
            tags: ['topic/devops'],
          })
        ),
      },
    };
    const open = async () => {
      captureApi.overview.mockResolvedValue(held);
      mount();
      await screen.findByText('Held words.');
      await waitFor(() => expect(button('Make this a note')).toBeEnabled());
      fireEvent.click(button('Make this a note'));
    };
    const box = (name) => screen.getByRole('checkbox', { name });

    it('offers it for held captures only, with the suggested tag ticked and no more than the most', async () => {
      await open();
      expect(screen.getAllByRole('button', { name: 'Make this a note' })).toHaveLength(1);
      expect(button('Make this a note')).toHaveAttribute('aria-expanded', 'true');
      for (const name of ['Make this a note', 'Save the note'])
        expect(button(name)).toHaveAccessibleDescription('Held words.');
      expect(box('topic/devops')).toBeChecked();
      expect(box('topic/ai')).not.toBeChecked();
      fireEvent.click(box('topic/ai'));
      expect(box('topic/finops')).toBeDisabled();
      fireEvent.click(box('topic/devops'));
      expect(box('topic/finops')).toBeEnabled();
      expect(captureApi.makeNote).not.toHaveBeenCalled();
    });

    it('sends the picked tags once, with every button off while the request is out', async () => {
      let answer;
      captureApi.makeNote.mockImplementation(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          })
      );
      await open();
      fireEvent.click(box('topic/ai'));
      fireEvent.click(button('Save the note'));
      for (const name of ['Save the note', 'Make this a note', 'Refresh'])
        expect(button(name)).toBeDisabled();
      fireEvent.click(button('Save the note'));
      expect(captureApi.makeNote.mock.calls).toEqual([['cap_p', ['topic/devops', 'topic/ai']]]);
      captureApi.overview.mockResolvedValue({
        ...held,
        lists: { ...held.lists, proposed: list() },
      });
      answer({ capture: {}, joined: false });
      expect(await screen.findByText(/^It is a private note now\./)).toHaveFocus();
      expect(screen.getByText('Nothing is held for you.')).toBeInTheDocument();
    });

    it('says so when it was added to a note that had the same words', async () => {
      captureApi.makeNote.mockResolvedValue({ capture: {}, joined: true });
      await open();
      fireEvent.click(button('Save the note'));
      expect(await screen.findByText(/^You had a note with these words/)).toBeInTheDocument();
    });

    it('keeps the capture and the picked tags when the server has no such route', async () => {
      captureApi.makeNote.mockRejectedValue(Object.assign(new Error('failed'), { status: 404 }));
      await open();
      fireEvent.click(box('topic/ai'));
      fireEvent.click(button('Save the note'));
      expect(await screen.findByRole('alert')).toHaveTextContent('Not ready yet');
      expect(box('topic/ai')).toBeChecked();
      expect(button('Save the note')).toBeEnabled();
    });
  });

  it('routes a waiting capture again, and does not ask twice before a refresh', async () => {
    captureApi.routeAgain.mockResolvedValue({ queued: true });
    mount();
    await screen.findByText('Waiting words.');
    await waitFor(() => expect(button('Route again')).toBeEnabled());
    fireEvent.click(button('Route again'));
    expect(await screen.findByText(/The router will look at it again/)).toBeInTheDocument();
    expect(captureApi.routeAgain).toHaveBeenCalledWith('cap_w');
    expect(button('Asked')).toBeDisabled();
    await waitFor(() => expect(button('Refresh')).toBeEnabled());
    fireEvent.click(button('Refresh'));
    expect(await screen.findByRole('button', { name: 'Route again' })).toBeInTheDocument();
  });

  it('shows why a press was refused, and leaves the lists as they were', async () => {
    captureApi.routeAgain.mockRejectedValue(
      Object.assign(new Error('The router is paused.'), { status: 409, code: 'PAUSED' })
    );
    mount();
    await screen.findByText('Waiting words.');
    await waitFor(() => expect(button('Route again')).toBeEnabled());
    fireEvent.click(button('Route again'));
    expect(await screen.findByRole('alert')).toHaveTextContent('The router is paused.');
    expect(screen.getByText('Waiting words.')).toBeInTheDocument();
    expect(button('Route again')).toBeEnabled();
  });
});
