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
      expect(document.title).toBe(`${label} · ContentForge`);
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

  it('draws the registry icon when the page passes none', () => {
    const { container } = renderAt('/admin/live-pages');
    expect(container.querySelector('h1 svg')).not.toBeNull();
  });

  /**
   * The explanation is one press away, not on the page (#1951): the sentence
   * saying what the page is for and the help lines are in the info card the
   * question mark beside the title opens.
   */
  describe('the info card beside the title', () => {
    const health = navItemById('health');
    const infoCard = () => document.querySelector('[data-info-card]');

    it('shows the whole of a long record title, wrapped, never cut', () => {
      const long = 'Ten things nobody tells you about moving a busy site between regions';
      renderAt('/admin/editor/abc123', { title: long });
      const heading = screen.getByRole('heading', { level: 1 });
      expect(heading).toHaveTextContent(long);
      expect(heading.innerHTML).not.toContain('truncate');
      expect(heading.querySelector('span').className).toContain('break-words');
    });

    it('keeps the page’s sentence off the page until the question mark is pressed', () => {
      renderAt(health.to);
      expect(screen.queryByText(health.description)).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'About Health' }));
      expect(infoCard()).toHaveTextContent(health.description);
    });

    it('holds the help lines too, numbered, under the name the page gives them', () => {
      renderAt(health.to, { help: ['First do this.', 'Then that.'], helpTitle: 'How this works' });
      expect(screen.queryByText('First do this.')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'How this works: Health' }));
      const card = infoCard();
      expect(card).toHaveTextContent(health.description);
      expect(card).toHaveTextContent('How this works');
      expect(card).toHaveTextContent('1.First do this.');
      expect(card).toHaveTextContent('2.Then that.');
    });

    it('draws no question mark where there is nothing to explain', () => {
      // A route off the registry that passes only a title has no sentence and no help.
      renderAt('/admin/somewhere-else', { title: 'A record' });
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('A record');
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
    });

    it('is a sibling of the heading, so the heading’s name is the title alone', () => {
      renderAt(health.to);
      expect(screen.getByRole('heading', { level: 1 })).toHaveAccessibleName('Health');
    });

    it('shows the Blade’s name above the title only on a phone, since the top bar has it from md up', () => {
      renderAt(health.to);
      expect(screen.getByText('Platform').className).toMatch(/(^|\s)md:hidden(\s|$)/);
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
