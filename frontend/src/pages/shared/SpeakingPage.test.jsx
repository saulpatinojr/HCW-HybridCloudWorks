/**
 * The Speaking page: what it says while it reads the list, when the read
 * failed, when there are no talks, and with talks; its links; and the data it
 * writes for search engines. The loader is stood in for, and every event is
 * made up.
 */
import React from 'react';
import { renderToString } from 'react-dom/server';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, StaticRouter } from 'react-router';
import { PrerenderDataContext } from '@/hooks/prerenderData';
import { SPEAKING_BUILT_ON_KEY, SPEAKING_SNAPSHOT_KEY } from '@/lib/speakingPage';

vi.mock('react-helmet-async', () => ({
  Helmet: ({ children }) => <>{children}</>,
}));

const state = vi.hoisted(() => ({ load: null }));
vi.mock('@/components/widgets/sessionizeFeed', () => ({
  loadSpeakingSnapshot: vi.fn(() => state.load()),
}));

// The session cards load from the conference schedule feed in the browser;
// stood in for here, so these tests are about the page and its own lists.
vi.mock('@/components/widgets/CustomSessionizeWidget', () => ({
  default: () => <div data-testid="session-cards" />,
}));

// The booking button reads its link by itself, in the browser, like the session
// cards (BookTimeButton.test.jsx); stood in for here for the same reason.
vi.mock('./BookTimeButton', () => ({ default: () => <div data-testid="book-time" /> }));

const { default: SpeakingPage } = await import('./SpeakingPage');

const snapshot = (items) => ({ items, publishedAt: '2026-06-01T10:00:00.000Z', meta: null });

const PAST = {
  id: 'past',
  name: 'Example Conf 2026',
  date: '2020-03-12',
  location: 'Chicago, IL',
  eventUrl: 'https://example.com/conf',
  status: 'delivered',
  display: true,
  sessions: [
    {
      title: 'Landing zones in practice',
      slidesUrl: 'https://example.com/slides.pdf',
      videoUrl: 'https://example.com/recording',
    },
  ],
};
const COMING = {
  id: 'coming',
  name: 'Example Summit 2999',
  date: '2999-09-10',
  status: 'accepted',
  display: true,
};
const PROPOSED = {
  id: 'proposed',
  name: 'Proposed Only Conf',
  date: '2999-10-01',
  status: 'proposed',
  display: true,
};
const HIDDEN = { id: 'hidden', sessionizeId: 7, display: false };

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/speaking']}>
      <SpeakingPage />
    </MemoryRouter>
  );
}

const jsonLd = (container) =>
  JSON.parse(container.querySelector('script[type="application/ld+json"]').textContent);

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('SpeakingPage', () => {
  it('always shows the heading, the intro line and the invite link', async () => {
    state.load = async () => snapshot([PAST]);
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Speaking' })).toBeInTheDocument();
    expect(
      screen.getByText('Talks I have given, what is coming up, and how to invite me to speak.')
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Invite me to speak' })).toHaveAttribute(
      'href',
      '/about?topic=speaking#contact'
    );
    expect(screen.getByTestId('book-time')).toBeInTheDocument();
    await screen.findByText('Example Conf 2026');
  });

  it('shows the session cards, whatever the lists say', async () => {
    state.load = async () => snapshot([]);
    renderPage();
    expect(screen.getByRole('heading', { level: 2, name: 'Sessions' })).toBeInTheDocument();
    expect(screen.getByTestId('session-cards')).toBeInTheDocument();
    await screen.findByText('No talks are listed yet.');
  });

  it('says it is loading while the list is read, and does not say there are no talks', () => {
    state.load = () => new Promise(() => {});
    const { container } = renderPage();
    expect(screen.getByRole('status')).toHaveTextContent('Loading talks…');
    expect(screen.queryByText('No talks are listed yet.')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Past talks' })).toBeNull();
    expect(jsonLd(container).performerIn).toEqual([]);
  });

  it('says the list could not be loaded when the read fails, without the error text', async () => {
    state.load = async () => {
      throw new Error('secret detail from the network');
    };
    renderPage();
    expect(await screen.findByText('The talk list could not be loaded just now.')).toBeVisible();
    expect(screen.queryByText(/secret detail/)).toBeNull();
  });

  it('says the same when both sources gave nothing, which is how the loader reports a failed read', async () => {
    state.load = async () => ({ items: [], meta: null });
    renderPage();
    expect(await screen.findByText('The talk list could not be loaded just now.')).toBeVisible();
    expect(screen.queryByText('No talks are listed yet.')).toBeNull();
  });

  it('says no talks are listed yet when the list was read and has none to show', async () => {
    state.load = async () => snapshot([PROPOSED, HIDDEN]);
    renderPage();
    expect(await screen.findByText('No talks are listed yet.')).toBeVisible();
    expect(screen.queryByText('Proposed Only Conf')).toBeNull();
  });

  it('lists past talks and what is coming up, and never a proposal or a hidden row', async () => {
    state.load = async () => snapshot([PROPOSED, COMING, HIDDEN, PAST]);
    const { container } = renderPage();

    const past = (await screen.findByRole('heading', { name: 'Past talks' })).closest('section');
    expect(within(past).getByRole('heading', { name: '2020' })).toBeInTheDocument();
    expect(past.querySelector('time')).toHaveTextContent('12 March 2020');
    expect(within(past).getByText(/Chicago, IL/)).toBeInTheDocument();
    expect(within(past).getByText('Landing zones in practice')).toBeInTheDocument();

    const event = within(past).getByRole('link', { name: 'Example Conf 2026' });
    expect(event).toHaveAttribute('href', 'https://example.com/conf');
    expect(event).toHaveAttribute('target', '_blank');
    expect(event).toHaveAttribute('rel', 'noopener noreferrer');
    const slides = within(past).getByRole('link', { name: 'Slides' });
    expect(slides).toHaveAttribute('href', 'https://example.com/slides.pdf');
    expect(slides).toHaveAttribute('rel', 'noopener noreferrer');
    expect(within(past).getByRole('link', { name: 'Recording' })).toHaveAttribute(
      'href',
      'https://example.com/recording'
    );

    const coming = screen.getByRole('heading', { name: 'Coming up' }).closest('section');
    expect(within(coming).getByText('Example Summit 2999')).toBeInTheDocument();
    expect(coming.querySelector('time')).toHaveTextContent('Sep 10');
    expect(within(coming).getByText(/Tuesday, September 10/)).toBeInTheDocument();
    // No address was given for this event, so there is no event page to open.
    expect(within(coming).queryByRole('link', { name: /Event page/ })).toBeNull();

    expect(screen.queryByText('Proposed Only Conf')).toBeNull();

    const data = jsonLd(container);
    expect(data['@type']).toBe('Person');
    expect(data.name).toBe('Saul Patino');
    expect(data.url).toBe('https://hybridcloudworks.com/about');
    expect(data.performerIn.map((item) => item.name)).toEqual([
      'Example Summit 2999',
      'Example Conf 2026',
    ]);
    expect(data.performerIn[1]).toEqual({
      '@type': 'Event',
      name: 'Example Conf 2026',
      startDate: '2020-03-12',
      location: { '@type': 'Place', name: 'Chicago, IL' },
      url: 'https://example.com/conf',
    });
  });

  it('puts what is coming and the sessions above the past talks', async () => {
    state.load = async () => snapshot([COMING, PAST]);
    renderPage();
    await screen.findByRole('heading', { name: 'Past talks' });
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Coming up',
      'Sessions',
      'Past talks',
    ]);
  });

  it('shows the latest five past talks under their years, and the rest when asked', async () => {
    const talks = Array.from({ length: 7 }, (_, index) => ({
      ...PAST,
      id: `talk-${index}`,
      name: `Talk ${index}`,
      date: `${index < 4 ? 2021 : 2020}-0${9 - index}-01`,
    }));
    state.load = async () => snapshot(talks);
    renderPage();
    const past = (await screen.findByRole('heading', { name: 'Past talks' })).closest('section');
    const shown = () => within(past).getAllByRole('heading', { level: 4 });
    expect(shown().map((h) => h.textContent)).toEqual([0, 1, 2, 3, 4].map((n) => `Talk ${n}`));
    // Every talk and its links are in the page before anything is pressed.
    expect(past.querySelectorAll('a[href="https://example.com/slides.pdf"]')).toHaveLength(7);

    fireEvent.click(within(past).getByRole('button', { name: 'Show all 7 talks' }));
    expect(shown()).toHaveLength(7);
    fireEvent.click(within(past).getByRole('button', { name: 'Show the latest five' }));
    expect(shown()).toHaveLength(5);
  });

  it('leaves the Coming up section out when nothing is coming up', async () => {
    state.load = async () => snapshot([PAST]);
    renderPage();
    await screen.findByRole('heading', { name: 'Past talks' });
    expect(screen.queryByRole('heading', { name: 'Coming up' })).toBeNull();
  });

  it("falls back to the row's own slides link when it lists no sessions", async () => {
    state.load = async () =>
      snapshot([{ ...PAST, sessions: undefined, presentationUrl: 'https://example.com/deck.pdf' }]);
    renderPage();
    expect(await screen.findByRole('link', { name: 'Slides' })).toHaveAttribute(
      'href',
      'https://example.com/deck.pdf'
    );
  });

  it('shows a talk name as text, never as markup', async () => {
    state.load = async () => snapshot([{ ...PAST, name: '<img src=x onerror=alert(1)>' }]);
    const { container } = renderPage();
    expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
  });
});

describe('SpeakingPage built ahead of time', () => {
  const build = (seed) =>
    renderToString(
      <PrerenderDataContext.Provider value={seed}>
        <StaticRouter location="/speaking">
          <SpeakingPage />
        </StaticRouter>
      </PrerenderDataContext.Provider>
    );

  it('has the talks in its HTML when the build hands it the list, sorted as of the build day', () => {
    state.load = vi.fn();
    const html = build({
      [SPEAKING_SNAPSHOT_KEY]: snapshot([PAST, COMING, PROPOSED]),
      [SPEAKING_BUILT_ON_KEY]: '2026-06-15',
    });
    expect(html).toContain('Example Conf 2026');
    expect(html).toContain('Example Summit 2999');
    expect(html).not.toContain('Proposed Only Conf');
    expect(html).not.toContain('Loading talks');
    expect(state.load).not.toHaveBeenCalled();
  });

  it('is built in its loading state, with no claim about talks, when there is no list', () => {
    const html = build(null);
    expect(html).toContain('Loading talks…');
    expect(html).not.toContain('No talks are listed yet.');
    expect(html).not.toContain('Past talks');
  });

  it('does not read the list again in the browser when it arrived with one', async () => {
    state.load = vi.fn(async () => snapshot([]));
    render(
      <PrerenderDataContext.Provider
        value={{
          [SPEAKING_SNAPSHOT_KEY]: snapshot([PAST]),
          [SPEAKING_BUILT_ON_KEY]: '2026-06-15',
        }}
      >
        <MemoryRouter initialEntries={['/speaking']}>
          <SpeakingPage />
        </MemoryRouter>
      </PrerenderDataContext.Provider>
    );
    expect(screen.getByText('Example Conf 2026')).toBeInTheDocument();
    await waitFor(() => expect(state.load).not.toHaveBeenCalled());
  });
});
