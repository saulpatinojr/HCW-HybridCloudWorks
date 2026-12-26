/**
 * The reference picker names its lines: the list and its button name the
 * line above them, the Find button names the reason it is switched off, and
 * the links box names what is wrong with it. Each only while its line is
 * drawn, so nothing names a line that is not on the page.
 */
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import { expectDescriptionsResolve } from '@/components/admin/shared/describedByChecks';
import ReferencePicker from './ReferencePicker';

const noop = () => {};
const draw = (props = {}) =>
  render(
    <ReferencePicker
      references={[]}
      note={null}
      body=""
      working={false}
      blocked=""
      locked={false}
      pasted=""
      onPasted={noop}
      onFind={noop}
      onBody={noop}
      {...props}
    />
  );
const madeUp = [
  { url: 'https://example.com/made-up', title: 'Made-up title', origin: 'found', works: true },
];
const TICK = 'Tick the pages readers should see. Nothing is added until you press the button.';

describe('the reference picker and its lines', () => {
  it('reads how to choose with the list and with its button', () => {
    const { container } = draw({ references: madeUp });
    expect(screen.getByRole('list', { name: 'Pages to choose from' })).toHaveAccessibleDescription(
      TICK
    );
    expect(screen.getByRole('button', { name: /^Add/ })).toHaveAccessibleDescription(TICK);
    expectDescriptionsResolve(container);
  });

  it('reads why a search cannot start with the Find button', () => {
    const { container } = draw({ blocked: 'Made-up reason.' });
    expect(screen.getByRole('button', { name: 'Find references' })).toHaveAccessibleDescription(
      'Made-up reason.'
    );
    expectDescriptionsResolve(container);
  });

  it('reads what is wrong with a pasted link with the links box', () => {
    const { container } = draw({ pasted: 'not a link' });
    const box = screen.getByLabelText('Your own links (optional, one on each line)');
    expect(box).toHaveAccessibleDescription();
    expect(box.getAttribute('aria-describedby')).toMatch(/-error$/);
    expectDescriptionsResolve(container);
  });

  it('names nothing when no line is drawn', () => {
    draw();
    expect(screen.getByRole('button', { name: 'Find references' })).not.toHaveAttribute(
      'aria-describedby'
    );
    expect(
      screen.getByLabelText('Your own links (optional, one on each line)')
    ).not.toHaveAttribute('aria-describedby');
  });
});
