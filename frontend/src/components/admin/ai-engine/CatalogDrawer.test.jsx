/**
 * The model catalogue on a phone (#2064): at 360 pixels wide the dialog ran
 * 27 pixels past the screen, because the six-column table set the width of
 * everything in it, "Refresh now" and the Hide buttons included. The table
 * now scrolls inside its own box, and every part of the dialog may shrink.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import CatalogDrawer from './CatalogDrawer';

vi.mock('@/lib/aiEngine', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    aiEngine: { ...actual.aiEngine, getEffectiveRouting: vi.fn(async () => ({})) },
  };
});

const catalog = {
  providers: {
    example: {
      models: {
        'made-up-model-with-a-long-name-2026-12-01': {
          id: 'made-up-model-with-a-long-name-2026-12-01',
          capabilities: ['text', 'vision'],
          status: 'live',
          unpriced: true,
        },
      },
    },
  },
};

describe('CatalogDrawer on a narrow screen', () => {
  it('scrolls the table inside its own box and lets each part shrink', async () => {
    render(
      <CatalogDrawer
        open
        onOpenChange={vi.fn()}
        catalog={catalog}
        providers={[{ id: 'example', name: 'Example' }]}
        onHideModel={vi.fn()}
        onRefresh={vi.fn()}
      />
    );
    const dialog = await screen.findByTestId('catalog-dialog');
    expect(dialog).toHaveClass('[&>*]:min-w-0');

    const table = screen.getByRole('table');
    expect(table.parentElement).toHaveClass('overflow-x-auto');

    // Two columns are for a wider screen; on a phone their text sits under
    // the model's name, and a long name breaks anywhere.
    for (const name of ['Capabilities', 'First / last seen']) {
      expect(screen.getByRole('columnheader', { name })).toHaveClass('hidden', 'sm:table-cell');
    }
    const phoneLine = screen.getByText('text, vision · seen — / —');
    expect(phoneLine).toHaveClass('sm:hidden');
    expect(phoneLine.closest('td')).toHaveClass('[overflow-wrap:anywhere]');

    const refresh = screen.getByRole('button', { name: /Refresh now/ });
    expect(refresh.parentElement).toHaveClass('flex-wrap');
    expect(screen.getByRole('button', { name: /^Hide made-up-model/ })).toBeInTheDocument();
  });
});
