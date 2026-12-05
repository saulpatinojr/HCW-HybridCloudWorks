// The site's base style puts 16px under every paragraph, for the public
// pages. In the admin the gap between two things comes from the box they sit
// in, so the shared admin parts switch that 16px off on their own paragraphs
// (#2064, item 14; the rule is under "Spacing and cards" in
// docs/standards/admin-design-system.md). A browser test cannot be asked here,
// so this reads the class: every paragraph these parts draw carries `mb-0`.
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

// The pickers read the taxonomy through this hook; a failed read is the one
// state that draws all three of their paragraphs at once.
vi.mock('./useTaxonomy', () => ({
  useTaxonomy: () => ({
    taxonomy: {
      kinds: [{ id: 'article', label: 'Article', description: 'A written piece.', enabled: true }],
      ideaOrigins: [
        { id: 'manual', label: 'Manually entered', description: 'Typed in.', enabled: true },
      ],
    },
    loading: false,
    error: 'The content taxonomy could not be read; showing the defaults.',
  }),
}));

const { default: TaxonomyPicker } = await import('./TaxonomyPicker');
const { default: ArticleTopicSelect } = await import('./ArticleTopicSelect');
const { default: EmptyState } = await import('./EmptyState');
const { default: TechnologiesField } = await import('./TechnologiesField');
const { default: PipelinePieces } = await import('./pipeline/PipelinePieces');

function expectNoParagraphMargin(container) {
  const paragraphs = [...container.querySelectorAll('p')];
  expect(paragraphs.length).toBeGreaterThan(0);
  for (const p of paragraphs) expect(p, p.textContent).toHaveClass('mb-0');
}

describe('shared admin parts add no paragraph margin of their own', () => {
  it('the kind and idea-origin pickers: descriptions, the why line and the warning', () => {
    const { container } = render(
      <TaxonomyPicker kind="article" ideaOrigin="manual" onChange={() => {}} />
    );
    // Two descriptions, the why line and the warning.
    expect(container.querySelectorAll('p')).toHaveLength(4);
    expectNoParagraphMargin(container);
  });

  it('the address topic hint', () => {
    const { container } = render(<ArticleTopicSelect value="" onChange={() => {}} />);
    expectNoParagraphMargin(container);
  });

  it('the shared empty box', () => {
    const { container } = render(<EmptyState title="Nothing yet" description="Add one." />);
    expect(container.querySelectorAll('p')).toHaveLength(2);
    expectNoParagraphMargin(container);
  });

  it('the technologies hint', () => {
    const { container } = render(
      <TechnologiesField value={[]} onChange={() => {}} hint="Pick any that apply." />
    );
    expectNoParagraphMargin(container);
  });

  it.each([
    ['reading', { loading: true, error: '', data: [] }],
    ['failed', { loading: false, error: 'Could not read the pipeline.', data: [] }],
    ['empty', { loading: false, error: '', data: [] }],
  ])('the pipeline list while %s', (_state, pieces) => {
    const { container } = render(
      <MemoryRouter>
        <PipelinePieces pieces={pieces} />
      </MemoryRouter>
    );
    expectNoParagraphMargin(container);
  });
});
