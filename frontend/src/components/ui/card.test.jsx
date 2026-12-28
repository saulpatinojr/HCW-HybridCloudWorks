/**
 * The shared card: one size, on the public site and in the Admin portal.
 *
 * The portal had a smaller card of its own (#2054) until the owner asked for
 * one design (2026-12-28), so there is no size to ask for any more. A page
 * that sets its own padding or corner still gets what it asked for.
 */
import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import * as card from './card';

const { Card, CardContent, CardFooter, CardHeader } = card;

/** One card with every part, each findable by a test id. */
function Parts({ card: own, header, content, footer }) {
  return (
    <Card data-testid="card" className={own}>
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

describe('the shared card', () => {
  it('has one corner and one padding everywhere', () => {
    render(<Parts />);
    expect(classOf('card')).toBe('rounded-xl border bg-card text-card-foreground');
    expect(classOf('header')).toBe('flex flex-col space-y-2 p-6');
    expect(classOf('content')).toBe('p-6 pt-0');
    expect(classOf('footer')).toBe('flex items-center p-6 pt-0');
  });

  it('offers no second size', () => {
    expect(Object.keys(card).sort()).toEqual([
      'Card',
      'CardContent',
      'CardDescription',
      'CardFooter',
      'CardHeader',
      'CardTitle',
    ]);
  });

  // One side replaces that side only, and a whole padding replaces all of it.
  // Nothing is added twice and nothing a page asked for is lost.
  it.each([
    ['content', { content: 'space-y-3 pt-0' }, 'p-6 space-y-3 pt-0'],
    ['content', { content: 'pt-6' }, 'p-6 pt-6'],
    ['content', { content: 'p-0' }, 'p-0'],
    ['content', { content: 'p-4' }, 'p-4'],
    ['header', { header: 'pb-3' }, 'flex flex-col space-y-2 p-6 pb-3'],
    ['footer', { footer: 'pt-4' }, 'flex items-center p-6 pt-4'],
    ['card', { card: 'p-4' }, 'rounded-xl border bg-card text-card-foreground p-4'],
    ['card', { card: 'rounded-none' }, 'border bg-card text-card-foreground rounded-none'],
  ])('lets a page’s own class on the %s win: %o', (part, props, expected) => {
    render(<Parts {...props} />);
    expect(classOf(part)).toBe(expected);
  });
});
