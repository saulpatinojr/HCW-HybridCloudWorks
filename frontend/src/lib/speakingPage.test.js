/**
 * The rules of the public Speaking page: which published rows are shown,
 * which list each goes in, the order, and which links are kept. Every event
 * here is made up.
 */
import { describe, expect, it } from 'vitest';
import {
  formatTalkDate,
  httpsUrl,
  sessionIsListed,
  shownRows,
  snapshotDay,
  snapshotWasRead,
  speakingJsonLd,
  speakingLists,
  talkCountLabel,
} from './speakingPage';

const TODAY = '2026-06-15';

const row = (overrides = {}) => ({
  id: 'row-1',
  name: 'Example Conf 2026',
  date: '2026-03-12',
  location: 'Chicago, IL',
  status: 'delivered',
  display: true,
  ...overrides,
});

const names = (talks) => talks.map((talk) => talk.name);

describe('speakingLists: past talks', () => {
  it('lists a delivered talk and a talk whose date has passed, newest first', () => {
    const { past, upcoming } = speakingLists(
      [
        row({ id: 'a', name: 'Older Meetup', date: '2025-11-02' }),
        row({ id: 'b', name: 'Example Conf 2026', date: '2026-03-12' }),
        row({ id: 'c', name: 'Spring Summit', date: '2026-05-01', status: 'accepted' }),
      ],
      TODAY
    );
    expect(names(past)).toEqual(['Spring Summit', 'Example Conf 2026', 'Older Meetup']);
    expect(upcoming).toEqual([]);
  });

  it.each(['idea', 'proposed', 'declined', 'not_going'])(
    'leaves out a row whose status is %s even after its date has passed',
    (status) => {
      expect(speakingLists([row({ status })], TODAY)).toEqual({ upcoming: [], past: [] });
    }
  );

  it('lists a talk marked delivered as past whatever its date', () => {
    const { past, upcoming } = speakingLists([row({ date: '2026-10-01' })], TODAY);
    expect(names(past)).toEqual(['Example Conf 2026']);
    expect(upcoming).toEqual([]);
  });

  it('treats a past row with no status stored as given, as the admin page does', () => {
    const { past } = speakingLists([row({ status: undefined })], TODAY);
    expect(names(past)).toEqual(['Example Conf 2026']);
  });

  it('reads a date stored with a time by its day and prints it in words', () => {
    const { past } = speakingLists([row({ date: '2026-03-12T00:00:00.000Z' })], TODAY);
    expect(past[0].day).toBe('2026-03-12');
    expect(past[0].dateLabel).toBe('12 March 2026');
  });
});

describe('speakingLists: coming up', () => {
  it('lists only an accepted talk dated today or later, soonest first', () => {
    const { upcoming, past } = speakingLists(
      [
        row({ id: 'a', name: 'Winter Conf', date: '2026-12-01', status: 'accepted' }),
        row({ id: 'b', name: 'Autumn Meetup', date: '2026-09-10', status: 'accepted' }),
        row({ id: 'c', name: 'Today Conf', date: TODAY, status: 'accepted' }),
      ],
      TODAY
    );
    expect(names(upcoming)).toEqual(['Today Conf', 'Autumn Meetup', 'Winter Conf']);
    expect(past).toEqual([]);
  });

  it.each(['idea', 'proposed', 'declined', 'not_going'])(
    'never shows a future row whose status is %s',
    (status) => {
      const lists = speakingLists([row({ date: '2026-10-01', status })], TODAY);
      expect(lists).toEqual({ upcoming: [], past: [] });
    }
  );

  it('does not show a future row with no status unless it has a schedule id, which means it is on an agenda', () => {
    const manual = speakingLists([row({ date: '2026-10-01', status: undefined })], TODAY);
    expect(manual).toEqual({ upcoming: [], past: [] });
    const scheduled = speakingLists(
      [row({ date: '2026-10-01', status: undefined, sessionizeId: 1234 })],
      TODAY
    );
    expect(names(scheduled.upcoming)).toEqual(['Example Conf 2026']);
  });
});

describe('speakingLists: rows that are never shown', () => {
  it('skips a hidden marker, a row not ticked for display, and a row with no name or no real date', () => {
    const lists = speakingLists(
      [
        { id: 'gone', sessionizeId: 99, display: false },
        row({ display: undefined }),
        row({ name: '   ' }),
        row({ date: undefined }),
        row({ date: 'soon' }),
        null,
        'text',
      ],
      TODAY
    );
    expect(lists).toEqual({ upcoming: [], past: [] });
  });

  it('answers two empty lists for anything that is not a list', () => {
    expect(speakingLists(undefined, TODAY)).toEqual({ upcoming: [], past: [] });
    expect(speakingLists({ items: [] }, TODAY)).toEqual({ upcoming: [], past: [] });
  });
});

describe('shownRows: what the build keeps in the page', () => {
  it('keeps exactly the rows the page shows, with only the fields it reads', () => {
    const given = row({
      id: 'given',
      description: 'not shown, so not kept',
      createdBy: 'not kept either',
      sessions: [{ title: 'A session', abstract: 'not shown', slidesUrl: 'https://example.com/s' }],
    });
    const booked = row({ id: 'booked', date: '2026-10-01', status: 'accepted' });
    const rows = [
      given,
      row({ id: 'p', name: 'Proposed Only Conf', date: '2026-10-01', status: 'proposed' }),
      booked,
      { id: 'gone', sessionizeId: 99, display: false },
      row({ id: 'i', date: '2026-10-01', status: undefined }),
    ];
    const kept = shownRows(rows, TODAY);
    expect(kept.map((item) => item.id)).toEqual(['given', 'booked']);
    expect(JSON.stringify(kept)).not.toContain('not shown');
    expect(JSON.stringify(kept)).not.toContain('not kept');
    expect(kept[0].sessions).toEqual([{ title: 'A session', slidesUrl: 'https://example.com/s' }]);
    const lists = speakingLists(kept, TODAY);
    expect(lists).toEqual(speakingLists(rows, TODAY));
    expect(shownRows(undefined, TODAY)).toEqual([]);
  });
});

describe('speakingLists: links', () => {
  it('keeps https links and drops every other kind', () => {
    const { past } = speakingLists(
      [
        row({
          eventUrl: 'http://example.com/conf',
          sessions: [
            {
              title: 'Landing zones in practice',
              slidesUrl: 'https://example.com/slides.pdf',
              videoUrl: 'javascript:alert(1)',
            },
            {
              title: 'A second session',
              slidesUrl: 'not a link',
              videoUrl: 'https://example.com/v',
            },
            { abstract: 'a session with no title is left out' },
          ],
        }),
      ],
      TODAY
    );
    expect(past[0].eventUrl).toBeNull();
    expect(past[0].sessions).toEqual([
      {
        title: 'Landing zones in practice',
        slidesUrl: 'https://example.com/slides.pdf',
        videoUrl: null,
      },
      { title: 'A second session', slidesUrl: null, videoUrl: 'https://example.com/v' },
    ]);
  });

  it("uses the row's own slides link only when the row lists no sessions", () => {
    const presentationUrl = 'https://example.com/deck.pdf';
    const [alone] = speakingLists([row({ presentationUrl })], TODAY).past;
    expect(alone.slidesUrl).toBe(presentationUrl);
    const [withSessions] = speakingLists(
      [row({ presentationUrl, sessions: [{ title: 'A session' }] })],
      TODAY
    ).past;
    expect(withSessions.slidesUrl).toBeNull();
    const [notHttps] = speakingLists(
      [row({ presentationUrl: 'ftp://example.com/deck' })],
      TODAY
    ).past;
    expect(notHttps.slidesUrl).toBeNull();
  });

  it('httpsUrl answers the address or null', () => {
    expect(httpsUrl(' https://example.com/a ')).toBe('https://example.com/a');
    expect(httpsUrl('http://example.com')).toBeNull();
    expect(httpsUrl('//example.com')).toBeNull();
    expect(httpsUrl(undefined)).toBeNull();
  });
});

describe('the small helpers', () => {
  it('prints a day as day, month in words, year, and nothing for a bad day', () => {
    expect(formatTalkDate('2026-03-12')).toBe('12 March 2026');
    expect(formatTalkDate('2026-12-01')).toBe('1 December 2026');
    expect(formatTalkDate('2026-02-30')).toBe('');
  });

  it('counts talks in words', () => {
    expect(talkCountLabel(1)).toBe('1 talk');
    expect(talkCountLabel(18)).toBe('18 talks');
  });

  it('reads the day a snapshot was published', () => {
    expect(snapshotDay({ publishedAt: '2026-06-01T10:00:00.000Z' })).toBe('2026-06-01');
    expect(snapshotDay({ generatedAt: '2026-05-01T10:00:00.000Z' })).toBe('2026-05-01');
    expect(snapshotDay({ items: [] })).toBeUndefined();
    expect(snapshotDay(null)).toBeUndefined();
  });

  it('tells a snapshot that was read from the empty answer of a failed read', () => {
    expect(snapshotWasRead({ items: [], meta: null })).toBe(false);
    expect(snapshotWasRead(null)).toBe(false);
    expect(snapshotWasRead({ items: [], publishedAt: '2026-06-01T10:00:00.000Z' })).toBe(true);
    expect(snapshotWasRead({ items: [row()] })).toBe(true);
  });
});

describe('speakingJsonLd', () => {
  it('describes the person and each talk, and cannot close its own script tag', () => {
    const { past } = speakingLists(
      [row({ name: 'Example </script> Conf', eventUrl: 'https://example.com/conf' })],
      TODAY
    );
    const json = speakingJsonLd({ name: 'A Speaker', role: 'A Role', talks: past });
    expect(json).not.toContain('<');
    expect(JSON.parse(json)).toEqual({
      '@context': 'https://schema.org',
      '@type': 'Person',
      name: 'A Speaker',
      url: 'https://hybridcloudworks.com/about',
      jobTitle: 'A Role',
      performerIn: [
        {
          '@type': 'Event',
          name: 'Example </script> Conf',
          startDate: '2026-03-12',
          location: { '@type': 'Place', name: 'Chicago, IL' },
          url: 'https://example.com/conf',
        },
      ],
    });
  });
});

describe('a session with its own status', () => {
  const SESSIONS = [
    { title: 'Accepted Session', status: 'accepted' },
    { title: 'Delivered Session', status: 'delivered' },
    { title: 'No Status Session' },
    { title: 'Idea Session', status: 'idea' },
    { title: 'Proposed Session', status: 'proposed', slidesUrl: 'https://example.com/p.pdf' },
    { title: 'Declined Session', status: 'declined' },
  ];
  const HIDDEN_TITLES = ['Idea Session', 'Proposed Session', 'Declined Session'];

  it('lists a session with no status, accepted or delivered, and not an idea, a proposal or a declined one', () => {
    const { past } = speakingLists([row({ sessions: SESSIONS })], TODAY);
    expect(past[0].sessions.map((session) => session.title)).toEqual([
      'Accepted Session',
      'Delivered Session',
      'No Status Session',
    ]);
  });

  it('lists every session of a row whose sessions carry no status, as before', () => {
    const { past } = speakingLists(
      [row({ sessions: [{ title: 'First Session' }, { title: 'Second Session' }] })],
      TODAY
    );
    expect(past[0].sessions.map((session) => session.title)).toEqual([
      'First Session',
      'Second Session',
    ]);
  });

  it('still shows a talk whose every session is hidden, without sessions', () => {
    const { past } = speakingLists(
      [row({ sessions: [{ title: 'Proposed Session', status: 'proposed' }] })],
      TODAY
    );
    expect(names(past)).toEqual(['Example Conf 2026']);
    expect(past[0].sessions).toEqual([]);
  });

  it("does not fall back to the talk's own slides link when a session is held back", () => {
    const slides = 'https://example.com/slides';
    const held = row({
      presentationUrl: slides,
      sessions: [{ title: 'Proposed Session', status: 'proposed', slidesUrl: slides }],
    });
    expect(speakingLists([held], TODAY).past[0].slidesUrl).toBeNull();
    // Nor from the copy the build writes into the page, nor anywhere in it.
    const kept = shownRows([held], TODAY);
    expect(JSON.stringify(kept)).not.toContain(slides);
    expect(speakingLists(kept, TODAY).past[0].slidesUrl).toBeNull();
    // A talk with no sessions at all still shows its own slides link.
    const plain = row({ presentationUrl: slides });
    expect(speakingLists([plain], TODAY).past[0].slidesUrl).toBe(slides);
    expect(speakingLists(shownRows([plain], TODAY), TODAY).past[0].slidesUrl).toBe(slides);
  });

  it('keeps a hidden session out of what the build writes into the page, and keeps status on the rest', () => {
    const kept = shownRows([row({ sessions: SESSIONS })], TODAY);
    expect(kept[0].sessions).toEqual([
      { title: 'Accepted Session', status: 'accepted' },
      { title: 'Delivered Session', status: 'delivered' },
      { title: 'No Status Session' },
    ]);
    const source = JSON.stringify(kept);
    for (const title of HIDDEN_TITLES) expect(source).not.toContain(title);
    expect(source).not.toContain('https://example.com/p.pdf');
  });

  it('gives the same lists from the rows the build kept as from the full rows', () => {
    const rows = [row({ sessions: SESSIONS })];
    expect(speakingLists(shownRows(rows, TODAY), TODAY)).toEqual(speakingLists(rows, TODAY));
  });

  it('keeps a hidden session out of the structured data', () => {
    const { past } = speakingLists([row({ sessions: SESSIONS })], TODAY);
    const json = speakingJsonLd({ name: 'Example Speaker', role: 'Speaker', talks: past });
    for (const title of HIDDEN_TITLES) expect(json).not.toContain(title);
  });

  it('sessionIsListed hides only the three statuses', () => {
    expect(sessionIsListed({ status: 'proposed' })).toBe(false);
    expect(sessionIsListed({ status: 'declined' })).toBe(false);
    // Exact words only: a value with spaces is not a status the server stores.
    expect(sessionIsListed({ status: 'proposed ' })).toBe(true);
    expect(sessionIsListed({ status: 'idea' })).toBe(false);
    expect(sessionIsListed({ status: 'accepted' })).toBe(true);
    expect(sessionIsListed({ status: 'delivered' })).toBe(true);
    expect(sessionIsListed({})).toBe(true);
    expect(sessionIsListed({ status: null })).toBe(true);
  });
});
