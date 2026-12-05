/**
 * The blog review board's collapsible cards (Summary, Blog Post Content,
 * Social Media Snippets) opened on a mouse click only (#2054). The header now
 * holds a real button inside its heading, so a keyboard opens them too.
 */
import React, { useState } from 'react';
import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Newspaper, ChevronDown, ChevronUp } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { CollapsibleHeader } from './BlogReviewContent';

function Harness() {
  const [expanded, setExpanded] = useState(false);
  return (
    <Card>
      <CollapsibleHeader
        icon={Newspaper}
        title="Summary"
        titleClassName="text-base"
        expanded={expanded}
        onToggle={() => setExpanded((v) => !v)}
        openIcon={ChevronUp}
        closedIcon={ChevronDown}
        controls="panel-1"
      />
      {expanded && <p id="panel-1">Made-up summary.</p>}
    </Card>
  );
}

describe('CollapsibleHeader', () => {
  it('is a button inside the heading that says whether it is open', () => {
    render(<Harness />);
    const heading = screen.getByRole('heading', { level: 3, name: 'Summary' });
    const button = screen.getByRole('button', { name: 'Summary' });
    expect(heading.contains(button)).toBe(true);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    // A closed card draws no panel, so the button names none.
    expect(button).not.toHaveAttribute('aria-controls');
  });

  it('takes focus and toggles once per click (the keys are tested in a browser)', () => {
    render(<Harness />);
    const button = screen.getByRole('button', { name: 'Summary' });
    button.focus();
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    // The button names the panel it opens, and that panel is on screen.
    expect(document.getElementById(button.getAttribute('aria-controls'))).toHaveTextContent(
      'Made-up summary.'
    );
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).not.toHaveAttribute('aria-controls');
    expect(screen.queryByText('Made-up summary.')).toBeNull();
  });
});
