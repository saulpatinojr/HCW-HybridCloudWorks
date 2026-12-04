/**
 * The shared card's two sizes (#2054).
 *
 * The public site's card must stay exactly as it was, so the first tests pin
 * its classes letter for letter. The admin's size comes from <CardSize>,
 * which only the admin shell asks for; a preview of public content inside
 * the admin asks for the public size back. The last tests read the source
 * to hold that, because one stray admin size on a public page would change
 * it.
 */
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

describe('a preview inside the admin', () => {
  it('gets the public size back by asking for it', () => {
    render(
      <CardSize size="admin">
        <Card data-testid="admin-card">An admin card</Card>
        <CardSize size="site">
          <Card data-testid="previewed-card">
            <CardContent data-testid="previewed-body">A public card, previewed</CardContent>
          </Card>
        </CardSize>
      </CardSize>
    );
    expect(classOf('admin-card')).toBe('rounded-xl border bg-card text-card-foreground shadow-sm');
    expect(classOf('previewed-card')).toBe(
      'rounded-lg border bg-card text-card-foreground shadow-sm'
    );
    expect(classOf('previewed-body')).toBe('p-6 pt-0');
  });
});

describe('who sets the card size', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const SRC = path.resolve(here, '../..');
  const CARD_FILE = 'components/ui/card.jsx';
  const SHELL = 'pages/admin/AdminLayout.jsx';
  // The places inside the admin that preview public content. Each asks
  // for the public size, so the preview matches the public page.
  const PUBLIC_PREVIEWS = [
    'components/admin/ArchitectureReviewBoard.jsx',
    'components/admin/FrameworkReviewBoard.jsx',
    'components/admin/newsletter/NewsletterSignupFields.jsx',
    'components/admin/submit-urls/StageFourCard.jsx',
    'features/editor/components/PreviewPanel.jsx',
    'pages/admin/drafts/DraftEditor.jsx',
  ];

  /** Every source file under `dir`, test files left out. */
  function sourceFiles(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return sourceFiles(full);
      const isSource = /\.(jsx?|tsx?)$/.test(entry.name);
      const isTest = /\.test\.(jsx?|tsx?)$/.test(entry.name);
      return isSource && !isTest ? [full] : [];
    });
  }

  /**
   * What a file does with CardSize beyond the one thing any file may do,
   * which is import it under its own name and write
   * `<CardSize size="site">`. Comments are left out first: only ones
   * that start a line, and JSX ones, so a `/*` inside a string (an
   * `accept="image/*"`) cannot hide the code after it. An empty answer
   * means the file is fine.
   */
  function misuse(text) {
    if (/\bCardSize\s+as\b/.test(text)) return 'imports CardSize under another name';
    const rest = text
      .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
      .replace(/^\s*\/\*[\s\S]*?\*\//gm, '')
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/^import\s[^;]*?from\s+['"][^'"]+['"];/gm, '')
      .replaceAll('<CardSize size="site">', '')
      .replaceAll('</CardSize>', '');
    return /\bCardSize\b/.test(rest) ? 'uses CardSize for more than the public size' : '';
  }

  const files = sourceFiles(SRC).map((file) => ({
    name: path.relative(SRC, file).replaceAll('\\', '/'),
    text: fs.readFileSync(file, 'utf8'),
  }));

  it('lets only the admin shell ask for the admin size, so no public page can pick it up', () => {
    const wrong = files
      .filter(({ name }) => name !== CARD_FILE && name !== SHELL)
      .map(({ name, text }) => [name, misuse(text)])
      .filter(([, why]) => why);
    expect(wrong).toEqual([]);
    const shell = files.find(({ name }) => name === SHELL);
    expect(shell.text).toContain('<CardSize size="admin">');
  });

  it('notices the ways round the rule', () => {
    const importing = (name) => `import { ${name} } from '@/components/ui/card';`;
    const file = (body) => [importing('CardSize'), body].join('\n');
    expect(misuse(file('<CardSize size="site"><p /></CardSize>'))).toBe('');
    expect(misuse(file('// CardSize is named in a comment'))).toBe('');
    expect(misuse(file('/* CardSize, in a block comment */'))).toBe('');
    expect(misuse(file('<p>{/* CardSize, in a JSX comment */}</p>'))).toBe('');
    const afterString = 'const accept = "image/*";\ncreateElement(CardSize);\n/* end */';
    expect(misuse(file(afterString))).not.toBe('');
    expect(misuse(file('<CardSize size="admin"><p /></CardSize>'))).not.toBe('');
    expect(misuse(file('<CardSize size={size}><p /></CardSize>'))).not.toBe('');
    expect(misuse(file('createElement(CardSize, { size })'))).not.toBe('');
    const renamed = [importing('CardSize as Sizer'), '<Sizer size="admin" />'].join('\n');
    expect(misuse(renamed)).not.toBe('');
  });

  it.each(PUBLIC_PREVIEWS)('keeps the public size in the preview in %s', (name) => {
    const file = files.find((entry) => entry.name === name);
    expect(file?.text).toContain('<CardSize size="site">');
  });
});
