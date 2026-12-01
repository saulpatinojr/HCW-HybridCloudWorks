import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { toneClasses } from '@/lib/status';
import { Badge, badgeVariants } from './badge';

describe('Badge', () => {
  it('draws a state by its name, in that tone’s status colour', () => {
    for (const tone of ['ok', 'warn', 'bad']) {
      const { unmount } = render(<Badge variant={tone}>State</Badge>);
      expect(screen.getByText('State'), tone).toHaveClass(...toneClasses(tone).box.split(' '));
      unmount();
    }
  });

  it('keeps the variants it had, unchanged, for the pages that already use them', () => {
    expect(badgeVariants({ variant: 'default' })).toContain('bg-primary');
    expect(badgeVariants({ variant: 'secondary' })).toContain('bg-secondary');
    expect(badgeVariants({ variant: 'destructive' })).toContain('bg-destructive');
    expect(badgeVariants({ variant: 'outline' })).toContain('text-foreground');
    // No variant asked for is still the default one.
    expect(badgeVariants({})).toBe(badgeVariants({ variant: 'default' }));
  });
});
