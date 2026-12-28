/**
 * The third colour pass (#1951), second half: what the review of that pass
 * changed, each held by drawing the real component and looking at what it
 * draws (admin-tones-slice3.test.jsx holds the first half).
 */
import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ISSUERS } from '@/lib/certIssuers';
import { toneClasses } from '@/lib/status';
import GalleryTile from '@/components/admin/images/GalleryTile';
import { IndexingTiles } from '@/components/admin/search-console/IndexingTab';
import { PublerQueueCard, recordStatus } from '@/components/admin/social/QueueTab';
import { ACCOUNT_ON, AccountToggle } from '@/components/admin/social/shared';
import ApplyCalendar, {
  CalendarLegend,
  SELECTED_DAY,
} from '@/components/admin/speaking-events/ApplyCalendar';
import { OnSite } from '@/components/admin/speaking-events/EventTables';
import ErrorNote from '@/pages/admin/brain/ErrorNote';
import { HistoryList, VIEWING_VERSION } from '@/pages/admin/docVault/DocViewer';

const STATUS_CLASS = /(?:text|bg|border|ring)-(?:ok|warn|bad)(?![\w])/;

/** A class that fades what it is on: `opacity-80`, or a text colour cut down (`text-bad/70`). */
const FADING = /(?<![\w:-])opacity-\d|text-[a-z-]+\/\d/;

/** A class that names a Tailwind palette colour, such as `bg-blue-100` or `dark:text-rose-300`. */
const PALETTE =
  /-(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d{2,3}\b/;

/** `element` and everything inside it. */
const withChildren = (element) => [element, ...element.querySelectorAll('*')];

/** Every class written on `element` or inside it, as one string. */
const classesIn = (element) =>
  withChildren(element)
    .map((node) => node.getAttribute('class') ?? '')
    .join(' ');

describe('Certifications: the issuer list carries no colour', () => {
  it('holds no class name of any kind for an issuer', () => {
    // The list used to carry a palette colour per issuer for the chip on a
    // card. The chip is grey now, and nothing may bring a colour back in
    // through this shared file, which the admin colour guard does not read.
    for (const issuer of ISSUERS) {
      expect(Object.keys(issuer), issuer.id).not.toContain('color');
      const text = Object.values(issuer)
        .filter((value) => typeof value !== 'function')
        .flat()
        .join(' ');
      expect(text, issuer.id).not.toMatch(PALETTE);
      expect(text, issuer.id).not.toMatch(STATUS_CLASS);
    }
  });
});

describe('Speaking: whether visitors see a talk is said in words and an icon, not a colour', () => {
  /** The words and the icon one talk's row shows. */
  const draw = (props) => {
    const { container, unmount } = render(<OnSite {...props} />);
    const seen = {
      words: container.textContent,
      icon: container.querySelector('svg').getAttribute('class'),
      classes: classesIn(container),
    };
    unmount();
    return seen;
  };

  it('tells the two apart by the words and a different eye, both in the text colour', () => {
    const on = draw({ on: true, status: 'accepted' });
    const off = draw({ on: false, status: 'accepted' });
    expect(on.words).toBe('On your site');
    expect(off.words).toBe('Not on your site');
    expect(on.icon).not.toBe(off.icon);
    expect(off.icon).toContain('lucide-eye-off');
    for (const { classes } of [on, off]) {
      expect(classes).not.toMatch(STATUS_CLASS);
      expect(classes).not.toMatch(FADING);
    }
  });

  it('says a talk that is switched on is not there yet while its status keeps it off', () => {
    const waiting = draw({ on: true, status: 'proposed' });
    expect(waiting.words).toBe('Not on your site yet');
    expect(waiting.icon).toContain('lucide-eye-off');
  });
});

describe('Speaking: the calendar says a clash and a chosen day by more than a shade', () => {
  const CLASH_DAY = '2099-03-06';
  const PLAIN_DAY = '2099-03-12';
  const marks = new Map([
    [
      CLASH_DAY,
      {
        overlap: true,
        events: [{ id: 'e1', title: 'Example Day', status: 'applied', listed: true }],
        unmarked: [],
        talks: [{ name: 'Example talk', statusLabel: 'Accepted' }],
        deadlines: [],
      },
    ],
    [
      PLAIN_DAY,
      {
        overlap: false,
        events: [{ id: 'e2', title: 'Other Example Day', status: 'interested', listed: true }],
        unmarked: [],
        talks: [],
        deadlines: [],
      },
    ],
  ]);
  const show = () =>
    render(
      <ApplyCalendar
        month={{ year: 2099, monthIndex: 2 }}
        onMonth={() => {}}
        marks={marks}
        today="2099-03-01"
      />
    );
  const dayButton = (container, date) =>
    [...container.querySelectorAll('button[aria-pressed]')].find(
      (button) => button.textContent.trim() === String(date)
    );

  it('frames a clash day in the warning tone, with a warning sign inside it', () => {
    const { container } = show();
    const clash = container.querySelector('[data-overlap="true"]');
    expect(clash).toHaveClass('border-warn', 'bg-warn-soft');
    const sign = clash.querySelector('svg');
    expect(sign).toBeInTheDocument();
    expect(sign).toHaveClass(toneClasses('warn').text);
    // A day with something on it and no clash has no warning tone at all.
    expect(classesIn(dayButton(container, 12))).not.toMatch(STATUS_CLASS);
  });

  it('names the clash mark in the legend, with the same sign', () => {
    render(<CalendarLegend />);
    const item = screen.getByText(/Clash \(warning sign\)/);
    expect(item.querySelector('svg')).toHaveClass(toneClasses('warn').text);
  });

  it('rings the chosen day, and keeps a clash day’s own fill under the ring', () => {
    expect(SELECTED_DAY).toMatch(/ring-foreground/);
    expect(SELECTED_DAY).not.toMatch(/(?<![\w:-])bg-/);

    const { container } = show();
    const plain = dayButton(container, 12);
    expect(plain).toHaveAttribute('aria-pressed', 'false');
    expect(plain).not.toHaveClass('ring-foreground');
    fireEvent.click(plain);
    expect(plain).toHaveAttribute('aria-pressed', 'true');
    expect(plain).toHaveClass(...SELECTED_DAY.split(' '));

    const clash = dayButton(container, 6);
    fireEvent.click(clash);
    expect(clash).toHaveAttribute('aria-pressed', 'true');
    expect(clash).toHaveClass(...SELECTED_DAY.split(' '));
    // The ring does not replace the clash's fill and edge.
    expect(clash).toHaveClass('border-warn', 'bg-warn-soft');
    expect(clash).not.toHaveClass('bg-muted');
    expect(plain).not.toHaveClass('ring-foreground');
  });
});

describe('Images: a tile with a request under way says so in a word', () => {
  const item = {
    id: 'image-example',
    title: 'Example image',
    imageUrl: 'https://example.com/example.png',
    altText: 'An example image',
    source: 'upload',
    customTags: [],
    folder: 'Covers',
    usageCount: 0,
    softDeletedAt: '2026-11-29T00:00:00.000Z',
  };
  const tile = (busy) =>
    render(
      <GalleryTile
        item={item}
        selected={false}
        busy={busy}
        copied={false}
        onToggleSelect={() => {}}
        onOpen={() => {}}
        onReuse={() => {}}
        onCopy={() => {}}
        onArchive={() => {}}
        onTrash={() => {}}
        onRestore={() => {}}
      />
    );

  it('shows "Working…" with a spinner while busy, and fades nothing', () => {
    const { container } = tile(true);
    const article = container.querySelector('article');
    expect(article).toHaveAttribute('aria-busy', 'true');
    const working = screen.getByRole('status');
    expect(working).toHaveTextContent('Working…');
    expect(working.querySelector('svg')).toBeInTheDocument();
    // The tile used to be drawn at 60%, which took its red "In trash" badge
    // with it. Neither the tile nor anything on it is faded now.
    expect(article.className).not.toMatch(FADING);
    expect(working.className).not.toMatch(FADING);
    const trash = screen.getByText('In trash');
    expect(trash.closest('[data-tone]')).toHaveAttribute('data-tone', 'bad');
    for (let node = trash; node && node !== container; node = node.parentElement) {
      expect(node.getAttribute('class') ?? '').not.toMatch(FADING);
    }
  });

  it('shows no such word when nothing is under way', () => {
    const { container } = tile(false);
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByText('Working…')).toBeNull();
    expect(container.querySelector('article')).not.toHaveAttribute('aria-busy');
  });
});

describe('Search insights: a total takes a tone only above zero', () => {
  const figure = (testId) => screen.getByTestId(testId).querySelector('span');

  it('draws every total in plain ink when it is zero, Indexed included', () => {
    render(<IndexingTiles summary={{ pass: 0, neutral: 0, fail: 0, unknown: 0 }} />);
    for (const id of ['tile-indexed', 'tile-excluded', 'tile-error', 'tile-unknown']) {
      expect(figure(id).textContent, id).toBe('0');
      expect(figure(id).className, id).not.toMatch(STATUS_CLASS);
    }
  });

  it('colours Indexed, Error and Unknown once each is above zero; Excluded never', () => {
    render(<IndexingTiles summary={{ pass: 2, neutral: 3, fail: 1, unknown: 4 }} />);
    expect(figure('tile-indexed')).toHaveClass(toneClasses('ok').text);
    expect(figure('tile-error')).toHaveClass(toneClasses('bad').text);
    expect(figure('tile-unknown')).toHaveClass(toneClasses('warn').text);
    expect(figure('tile-excluded').className).not.toMatch(STATUS_CLASS);
  });
});

describe('Doc vault: the version being read is marked on its button', () => {
  const doc = { version: 3, updatedAt: '2026-11-28T10:00:00.000Z', bodyBytes: 1800 };
  const versions = [
    { version: 2, savedAt: '2026-11-20T10:00:00.000Z', bodyBytes: 1500, source: 'typed' },
    { version: 1, savedAt: '2026-11-01T10:00:00.000Z', bodyBytes: 900, source: 'typed' },
  ];
  const history = (previewVersion) =>
    render(
      <HistoryList
        doc={doc}
        versions={versions}
        previewVersion={previewVersion}
        busy={null}
        onView={() => {}}
        onRestore={() => {}}
        canRestore
      />
    );

  it('gives the pressed View button an edge and a tick, and the other neither', () => {
    expect(VIEWING_VERSION).toContain('border-muted-foreground');
    history(2);
    const reading = screen.getByRole('button', { name: 'View version 2' });
    const other = screen.getByRole('button', { name: 'View version 1' });
    expect(reading).toHaveAttribute('aria-pressed', 'true');
    expect(reading).toHaveClass(...VIEWING_VERSION.split(' '));
    expect(reading.querySelector('svg')).toBeInTheDocument();
    expect(reading.className).not.toMatch(STATUS_CLASS);
    expect(other).toHaveAttribute('aria-pressed', 'false');
    expect(other).not.toHaveClass('border-muted-foreground');
    expect(other.querySelector('svg')).toBeNull();
  });

  it('marks no button when the newest version is the one on screen', () => {
    history(null);
    for (const button of screen.getAllByRole('button', { name: /^View version/ })) {
      expect(button).toHaveAttribute('aria-pressed', 'false');
      expect(button.querySelector('svg')).toBeNull();
    }
  });
});

describe('Second Brain: a failure is a red box with an icon and its sentence', () => {
  it('draws the error in the bad tone, with a crossed circle', () => {
    render(<ErrorNote>The note could not be saved.</ErrorNote>);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveClass(...toneClasses('bad').box.split(' '));
    expect(alert).toHaveTextContent('The note could not be saved.');
    expect(alert.querySelector('svg')).toBeInTheDocument();
    expect(classesIn(alert)).not.toMatch(FADING);
  });
});

describe('Social hub: Scheduled is drawn one way, and a chosen account says it is pressed', () => {
  it('gives a post in the outside queue the same badge a local record gets', () => {
    const local = recordStatus({ status: 'scheduled' });
    expect(local.tone).toBe('warn');

    render(
      <PublerQueueCard
        post={{ id: 'p1', text: 'An example post', state: 'scheduled' }}
        deleting={false}
        onDelete={() => {}}
      />
    );
    const badge = screen.getByText(local.label).closest('[data-tone]');
    expect(badge).toHaveAttribute('data-tone', 'warn');
    expect(badge.querySelector('svg')).toBeInTheDocument();
  });

  it('reads a failed and a published post the same way in both lists', () => {
    for (const [state, tone] of [
      ['failed', 'bad'],
      ['published', 'ok'],
    ]) {
      const { unmount } = render(
        <PublerQueueCard
          post={{ id: 'p1', text: 'An example post', state }}
          deleting={false}
          onDelete={() => {}}
        />
      );
      const { label } = recordStatus({ status: state });
      expect(screen.getByText(label).closest('[data-tone]'), state).toHaveAttribute(
        'data-tone',
        tone
      );
      unmount();
    }
  });

  it('sets aria-pressed on an account button to match its edge and tick', () => {
    const account = { id: 'a1', provider: 'linkedin', name: 'Example account' };
    const { rerender } = render(
      <AccountToggle account={account} selected={['a1']} onToggle={() => {}} />
    );
    const on = screen.getByRole('button', { name: /Example account/ });
    expect(on).toHaveAttribute('aria-pressed', 'true');
    expect(on).toHaveClass(...ACCOUNT_ON.split(' '));

    rerender(<AccountToggle account={account} selected={[]} onToggle={() => {}} />);
    const off = screen.getByRole('button', { name: /Example account/ });
    expect(off).toHaveAttribute('aria-pressed', 'false');
    expect(within(off).queryByText('Example account')).toBeInTheDocument();
  });
});
