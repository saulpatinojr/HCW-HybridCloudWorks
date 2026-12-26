/**
 * The taxonomy settings tab: the Save button reads the line beside it, which
 * says what a save does.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  sendJSON: vi.fn(),
  postJSON: vi.fn(),
}));
vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

// The Radix Switch measures its thumb with ResizeObserver, which jsdom lacks.
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

const { default: TaxonomyTab } = await import('./TaxonomyTab');

beforeEach(() => {
  getJSON.mockReset().mockResolvedValue({
    success: true,
    setting: 'content-taxonomy',
    value: {
      kinds: [{ id: 'article', label: 'Article', description: 'A made-up kind.', enabled: true }],
      ideaOrigins: [{ id: 'manual', label: 'Typed in', description: '', enabled: true }],
    },
    meta: { exists: true, stored: null, updatedAt: null, problem: null },
  });
});

describe('the taxonomy settings tab', () => {
  it('reads what a save does with the Save button', async () => {
    render(
      <MemoryRouter>
        <TaxonomyTab />
      </MemoryRouter>
    );
    const save = await screen.findByRole('button', { name: /^Save/ });
    expect(save).toHaveAccessibleDescription(
      'Saving replaces both lists. Built-in entries can be turned off, never removed.'
    );
  });
});
