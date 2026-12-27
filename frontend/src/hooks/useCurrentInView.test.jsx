/** A row of links that scrolls sideways opens with the current page's link in its middle. */
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useCurrentInView } from './useCurrentInView';

function Row({ current }) {
  const row = useCurrentInView(current);
  return (
    <nav ref={row} aria-label="Row">
      {['one', 'two'].map((name) => (
        <a key={name} href={`#${name}`} aria-current={name === current ? 'page' : undefined}>
          <img src={`/${name}.svg`} alt="" />
          {name}
        </a>
      ))}
    </nav>
  );
}

/** The row is 400 wide; "one" sits at its start and "two" beyond its end. */
let shift = 0;
function measure() {
  if (this.tagName === 'NAV') return { left: 0, width: 400 };
  const left = this.textContent === 'one' ? 0 : 700 + shift;
  return { left: left - this.parentElement.scrollLeft, width: 100 };
}

describe('useCurrentInView', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    shift = 0;
  });

  it('brings the open link to the middle, and again when a logo has loaded', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(measure);
    render(<Row current="two" />);
    const row = screen.getByRole('navigation', { name: 'Row' });
    expect(row.scrollLeft).toBe(550);

    shift = 40;
    fireEvent.load(row.querySelector('img'));
    expect(row.scrollLeft).toBe(590);
  });

  it('leaves the row alone when none of its links is open', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(measure);
    render(<Row current="three" />);
    expect(screen.getByRole('navigation', { name: 'Row' }).scrollLeft).toBe(0);
  });
});
