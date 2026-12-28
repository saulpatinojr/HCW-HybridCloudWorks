/**
 * The page title is the menu label (AP-F13, #937). What must hold: on every
 * registry route the h1 and the document title are that route's label, with
 * no title written on the page; a page the registry does not name (a record
 * on /admin/editor/:id) still shows the title it passes.
 */
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import PageHeader from './PageHeader';
import { NAV_ITEMS, navItemById } from '@/config/adminNav';

/** The header at `pathname`, so the registry entry it reads is the one that route resolves to. */
function renderAt(pathname, props = {}) {
  return render(
    <MemoryRouter initialEntries={[pathname]}>
      <PageHeader {...props} />
    </MemoryRouter>
  );
}

describe('PageHeader', () => {
  it.each(NAV_ITEMS.map((item) => [item.label, item.to]))(
    'titles %s from the registry at %s',
    (label, to) => {
      renderAt(to);
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(label);
      expect(document.title).toBe(`${label} · Admin`);
    }
  );

  it('switches off the site-wide header strip behind the title (#2054)', () => {
    // index.css gives every <header> a background, a bottom line and a blur
    // for the public site; behind an admin title it drew a lighter strip.
    const { container } = renderAt('/admin/health');
    const header = container.querySelector('header');
    expect(header).toHaveClass(
      'bg-transparent',
      'border-b-0',
      '[backdrop-filter:none]',
      '[-webkit-backdrop-filter:none]'
    );
  });

  it('lets its actions box shrink and wrap, so buttons never run off a phone (#2054)', () => {
    renderAt('/admin/health', { actions: <button type="button">Refresh</button> });
    const box = screen.getByRole('button', { name: 'Refresh' }).parentElement;
    expect(box).toHaveClass('flex-wrap', 'min-w-0', 'max-w-full');
    expect(box).not.toHaveClass('shrink-0');
  });

  it('titles a deeper path from the item it sits under, and lets the page name the record', () => {
    renderAt('/admin/editor/abc123');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Editor');

    renderAt('/admin/editor/abc123', { title: 'Ten things about Azure' });
    expect(screen.getAllByRole('heading', { level: 1 }).at(-1)).toHaveTextContent(
      'Ten things about Azure'
    );
  });

  /**
   * What the page is for is on the page, as the lead under the title, the way
   * a public page opens (owner decision 2026-12-28). The help lines for a
   * first-time user stay one press away, in the info card.
   */
  describe('the sentence under the title and the info card beside it', () => {
    const health = navItemById('health');
    const infoCard = () => document.querySelector('[data-info-card]');

    it('uses the public heading and lead, with no icon and no label above', () => {
      renderAt(health.to);
      const heading = screen.getByRole('heading', { level: 1 });
      expect(heading).toHaveClass('type-page-title');
      expect(heading.querySelector('svg')).toBeNull();
      expect(heading).toHaveAccessibleName('Health');
      expect(screen.getByText(health.description)).toHaveClass('type-lead');
      // The group's name is in the row of pages above, so it is not repeated.
      expect(screen.queryByText('Platform')).not.toBeInTheDocument();
    });

    it('shows the whole of a long record title, wrapped, never cut', () => {
      const long = 'Ten things nobody tells you about moving a busy site between regions';
      renderAt('/admin/editor/abc123', { title: long });
      const heading = screen.getByRole('heading', { level: 1 });
      expect(heading).toHaveTextContent(long);
      expect(heading).not.toHaveClass('truncate');
      expect(heading).toHaveClass('break-words');
    });

    it('holds the help lines in the card, numbered, under the name the page gives them', () => {
      renderAt(health.to, { help: ['First do this.', 'Then that.'], helpTitle: 'How this works' });
      expect(screen.queryByText('First do this.')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'How this works: Health' }));
      const card = infoCard();
      expect(card).toHaveTextContent('How this works');
      expect([...card.querySelectorAll('ol > li')].map((line) => line.textContent)).toEqual([
        'First do this.',
        'Then that.',
      ]);
      expect(card).not.toHaveTextContent(health.description);
    });

    it('draws no question mark where there is no help to give', () => {
      renderAt(health.to);
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
    });
  });

  /**
   * Read as text, because the drift this guards is a page writing its own
   * title: a rendering test of PageHeader cannot see what a page passes to
   * it. A literal `title="…"` on a registry page is exactly the hand-written
   * heading the finding was about; a title computed from a record
   * (`title={blog.title}`) is a detail page's and is allowed.
   */
  it('no admin page writes a literal title on its header', () => {
    const dir = join(process.cwd(), 'src', 'pages', 'admin');
    const pages = readdirSync(dir).filter((f) => f.endsWith('.jsx') && !f.includes('.test.'));
    expect(pages.length).toBeGreaterThan(20);
    // TypedReviewList is the Frameworks and Coder Corner pages' header and
    // passes none.
    const headers = ['<PageHeader', '<TypedReviewList'];
    const offenders = pages.filter((file) => {
      const source = readFileSync(join(dir, file), 'utf8');
      return headers.some((name) => openingTags(source, name).some((tag) => /\btitle="/.test(tag)));
    });
    expect(offenders, 'these pages hand-write a title the registry already holds').toEqual([]);
  });
});

/**
 * Each opening tag of `name` in `source`, from the `<` to the `>` that ends
 * it — skipping any `>` inside a `{…}` prop value, where a `status={<span>}`
 * would otherwise end the scan early.
 */
function openingTags(source, name) {
  const tags = [];
  let from = source.indexOf(name);
  while (from !== -1) {
    let depth = 0;
    let end = from;
    for (; end < source.length; end += 1) {
      const char = source[end];
      if (char === '{') depth += 1;
      else if (char === '}') depth -= 1;
      else if (char === '>' && depth === 0) break;
    }
    tags.push(source.slice(from, end));
    from = source.indexOf(name, end);
  }
  return tags;
}

describe('openingTags', () => {
  it('reads past a > inside a prop value', () => {
    const [tag] = openingTags('<PageHeader status={<b>x</b>} title="T">body', '<PageHeader');
    expect(tag).toBe('<PageHeader status={<b>x</b>} title="T"');
  });
});
