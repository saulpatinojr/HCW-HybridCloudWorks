/**
 * The shared card's two sizes (#2054).
 *
 * The public site's card must stay exactly as it was, so the first tests pin
 * its classes letter for letter. The admin's size comes from <CardSize>,
 * which only the admin shell uses; the last test reads the source to hold
 * that, because one stray <CardSize> on a public page would change it.
 */
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './dialog';
import { Card, CardContent, CardFooter, CardHeader, CardSize } from './card';

/** One card with every part, each findable by a test id. */
function Parts({ card, header, content, footer }) {
  return (
    <Card data-testid="card" className={card}>
      <CardHeader data-testid="header" className={header}>
        Heading
      </CardHeader>
      <CardContent data-testid="content" className={content}>
        Body
      </CardContent>
      <CardFooter data-testid="footer" className={footer}>
        Foot
      </CardFooter>
    </Card>
  );
}

const classOf = (id) => screen.getByTestId(id).className;

describe('the shared card on the public site (no size asked for)', () => {
  it('draws the classes it always has, letter for letter', () => {
    render(<Parts />);
    expect(classOf('card')).toBe('rounded-lg border bg-card text-card-foreground shadow-sm');
    expect(classOf('header')).toBe('flex flex-col space-y-1.5 p-6');
    expect(classOf('content')).toBe('p-6 pt-0');
    expect(classOf('footer')).toBe('flex items-center p-6 pt-0');
  });

  it('is the same when the site size is asked for by name, or the name is not known', () => {
    for (const size of ['site', 'no-such-size']) {
      const { unmount } = render(
        <CardSize size={size}>
          <Parts />
        </CardSize>
      );
      expect(classOf('card'), size).toBe(
        'rounded-lg border bg-card text-card-foreground shadow-sm'
      );
      expect(classOf('header'), size).toBe('flex flex-col space-y-1.5 p-6');
      expect(classOf('content'), size).toBe('p-6 pt-0');
      expect(classOf('footer'), size).toBe('flex items-center p-6 pt-0');
      unmount();
    }
  });
});

describe('the shared card in the admin size', () => {
  const renderAdmin = (props) =>
    render(
      <CardSize size="admin">
        <Parts {...props} />
      </CardSize>
    );

  it('has a 12px corner and 16px padding, the sizes the admin design system asks for', () => {
    renderAdmin();
    expect(classOf('card')).toBe('rounded-xl border bg-card text-card-foreground shadow-sm');
    expect(classOf('header')).toBe('flex flex-col space-y-1.5 p-4');
    expect(classOf('content')).toBe('p-4 pt-0');
    expect(classOf('footer')).toBe('flex items-center p-4 pt-0');
  });

  // A Page that sets its own padding gets what it asked for: one side
  // replaces that side only, and a whole padding replaces all of it. Nothing
  // is added twice and nothing a Page asked for is lost.
  it.each([
    ['content', { content: 'pt-0' }, 'p-4 pt-0'],
    ['content', { content: 'space-y-3 pt-0' }, 'p-4 space-y-3 pt-0'],
    ['content', { content: 'pt-6' }, 'p-4 pt-6'],
    ['content', { content: 'p-0' }, 'p-0'],
    ['content', { content: 'p-4' }, 'p-4'],
    ['content', { content: 'p-6' }, 'p-6'],
    ['header', { header: 'pb-3' }, 'flex flex-col space-y-1.5 p-4 pb-3'],
    ['header', { header: 'pb-2' }, 'flex flex-col space-y-1.5 p-4 pb-2'],
    ['header', { header: 'py-2' }, 'flex flex-col space-y-1.5 p-4 py-2'],
    ['footer', { footer: 'pt-4' }, 'flex items-center p-4 pt-4'],
    ['card', { card: 'p-4' }, 'rounded-xl border bg-card text-card-foreground shadow-sm p-4'],
    [
      'card',
      { card: 'rounded-none' },
      'border bg-card text-card-foreground shadow-sm rounded-none',
    ],
  ])('lets a Page’s own class on the %s win: %o', (part, props, expected) => {
    renderAdmin(props);
    expect(classOf(part)).toBe(expected);
  });

  it('reaches a card in a dialog, which the browser draws outside the Page', () => {
    const { container } = render(
      <CardSize size="admin">
        <Dialog open>
          <DialogContent>
            <DialogTitle>A dialog</DialogTitle>
            <DialogDescription>With a card in it.</DialogDescription>
            <Card data-testid="card-in-dialog">In a dialog</Card>
          </DialogContent>
        </Dialog>
      </CardSize>
    );
    const card = screen.getByTestId('card-in-dialog');
    // The dialog is not inside the element this test rendered into.
    expect(container.contains(card)).toBe(false);
    expect(card.className).toContain('rounded-xl');
  });
});

describe('who asks for the admin size', () => {
  /** Every source file under `dir`, tests left out. */
  function sourceFiles(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return sourceFiles(full);
      return /\.(jsx?|tsx?)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [full] : [];
    });
  }

  it('is the admin shell and nothing else, so no public page can pick it up', () => {
    const src = path.resolve(__dirname, '../..');
    const users = sourceFiles(src)
      .filter((file) => /<CardSize\b/.test(fs.readFileSync(file, 'utf8')))
      .map((file) => path.relative(src, file).replaceAll('\\', '/'));
    expect(users.sort()).toEqual(['components/ui/card.jsx', 'pages/admin/AdminLayout.jsx']);
  });
});
