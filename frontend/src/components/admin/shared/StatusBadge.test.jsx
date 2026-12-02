import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { toneClasses } from '@/lib/status';
import StatusBadge from './StatusBadge';

const badge = (label) => screen.getByText(label).closest('[data-status]');

describe('StatusBadge', () => {
  it('shows each state as its tone, with the word and an icon beside the colour', () => {
    const cases = [
      ['healthy', 'Healthy', 'ok'],
      ['degraded', 'Degraded', 'warn'],
      ['critical', 'Critical', 'bad'],
    ];
    for (const [system, label, tone] of cases) {
      const { unmount } = render(<StatusBadge system={system} />);
      const chip = badge(label);
      expect(chip, label).toHaveAttribute('data-tone', tone);
      expect(chip, label).toHaveClass(...toneClasses(tone).box.split(' '));
      // The icon is decoration: the word is what a screen reader says.
      expect(chip.querySelector('svg'), label).toHaveAttribute('aria-hidden', 'true');
      unmount();
    }
  });

  it('draws the states that have no colour in grey', () => {
    for (const [system, label] of [
      ['offline', 'Offline'],
      ['unknown', 'Unknown'],
    ]) {
      const { unmount } = render(<StatusBadge system={system} />);
      const chip = badge(label);
      expect(chip, label).toHaveAttribute('data-tone', 'neutral');
      expect(chip.className, label).not.toMatch(/(?:text|bg|border)-(?:ok|warn|bad)/);
      unmount();
    }
  });

  it('draws a tone it does not know in grey, and still shows the word', () => {
    render(<StatusBadge status={{ id: 'odd', label: 'Odd one', tone: 'sparkly' }} />);
    const chip = badge('Odd one');
    expect(chip).toHaveAttribute('data-tone', 'neutral');
    expect(chip).toHaveClass('text-muted-foreground');
  });

  it('reads a content status, and puts its help sentence in the title', () => {
    render(<StatusBadge content="rejected" />);
    const chip = badge('Rejected');
    expect(chip).toHaveAttribute('data-tone', 'bad');
    expect(chip).toHaveAttribute('title', expect.stringContaining('Declined'));
  });

  it('says on hover that Unknown also covers "nothing to judge", not only "not checked" (#2053)', () => {
    // True for every use of the word: a check never pressed, a stale result,
    // and a state with nothing to judge, such as a key revoked on purpose.
    render(<StatusBadge system="unknown" />);
    expect(badge('Unknown')).toHaveAttribute(
      'title',
      'Not checked yet, checked too long ago to trust (stale), could not be read, or there is nothing to judge.'
    );
  });
});
