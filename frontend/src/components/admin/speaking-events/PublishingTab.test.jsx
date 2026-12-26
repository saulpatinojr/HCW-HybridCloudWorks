/**
 * The Publishing tab: the Publish snapshot button names the line that says
 * what a publish writes, so a screen reader reads it with the button.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { expectDescriptionsResolve } from '@/components/admin/shared/describedByChecks';

vi.mock('@/lib/api', () => ({ getJSON: vi.fn(), postJSON: vi.fn(), sendJSON: vi.fn() }));
vi.mock('@/lib/publicApi', () => ({ fetchPublicSnapshot: vi.fn(async () => null) }));
vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

const { default: PublishingTab } = await import('./PublishingTab');
const { default: PublishSnapshotButton } = await import('@/components/admin/PublishSnapshotButton');

const stored = { data: [], loaded: true, loading: false, error: '', pending: false };

describe('PublishingTab', () => {
  it('reads what a publish writes out with the Publish snapshot button', () => {
    const { container } = render(<PublishingTab data={{ stored }} />);
    expect(screen.getByRole('button', { name: 'Publish snapshot' })).toHaveAccessibleDescription(
      /Publish snapshot writes the certifications and speaking events snapshots/
    );
    expectDescriptionsResolve(container);
  });

  it('names no line on the button where a page gives it none', () => {
    render(<PublishSnapshotButton />);
    expect(screen.getByRole('button', { name: 'Publish snapshot' })).not.toHaveAttribute(
      'aria-describedby'
    );
  });
});
