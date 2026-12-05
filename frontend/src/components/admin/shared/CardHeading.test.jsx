import React from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ListTree } from 'lucide-react';
import { Card } from '@/components/ui/card';
import CardHeading, { SectionHeading } from './CardHeading';

describe('CardHeading', () => {
  it('keeps the explanation behind a question mark named for the title', () => {
    render(
      <Card>
        <CardHeading icon={ListTree} title="All settings">
          Where each setting is stored.
        </CardHeading>
      </Card>
    );
    expect(screen.getByRole('heading', { name: 'All settings' })).toBeInTheDocument();
    // Not on the page until asked for.
    expect(screen.queryByText('Where each setting is stored.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'About All settings' }));
    expect(screen.getByRole('group', { name: 'About All settings' })).toHaveTextContent(
      'Where each setting is stored.'
    );
  });

  it('draws no question mark when there is nothing to explain', () => {
    render(
      <Card>
        <CardHeading title="All settings" />
      </Card>
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('cuts a long plain title on one line and keeps the whole of it in its tooltip', () => {
    render(
      <Card>
        <CardHeading title="A title that is longer than it should be" />
      </Card>
    );
    const text = screen.getByText('A title that is longer than it should be');
    expect(text).toHaveClass('truncate');
    expect(text).toHaveAttribute('title', 'A title that is longer than it should be');
  });

  it('names the question mark from `about` when the title is not plain text', () => {
    render(
      <Card>
        <CardHeading
          title={<em>Kinds</em>}
          about="Kinds"
          actions={<button type="button">Go</button>}
        >
          What an item becomes.
        </CardHeading>
      </Card>
    );
    expect(screen.getByRole('button', { name: 'About Kinds' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Go' })).toBeInTheDocument();
  });
});

describe('SectionHeading', () => {
  it('is a real heading with its own id and question mark', () => {
    render(
      <SectionHeading id="feeds" title="Per-provider feeds" as="h4">
        Optional extras.
      </SectionHeading>
    );
    const heading = screen.getByRole('heading', { level: 4, name: 'Per-provider feeds' });
    expect(heading).toHaveAttribute('id', 'feeds');
    fireEvent.click(screen.getByRole('button', { name: 'About Per-provider feeds' }));
    expect(screen.getByRole('group', { name: 'About Per-provider feeds' })).toHaveTextContent(
      'Optional extras.'
    );
  });
});
