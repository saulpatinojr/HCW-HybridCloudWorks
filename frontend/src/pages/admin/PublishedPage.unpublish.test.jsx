/**
 * The Publish page has no Unpublish of its own (#2064, item 19).
 *
 * Its staged list holds only pages that are not live yet, and the staged row
 * offered Unpublish only for a live page, so that button, its confirm step
 * and the help line that described it could never be reached. They were
 * removed. A live page is taken off the site from the Editor list (Unpublish)
 * or from Live Pages (Archive), both behind the publisher role, and the help
 * now says so. These tests hold all three: no Unpublish on the Page, no
 * Unpublish in the publish workflow, and help that names the two Pages.
 */
import React from 'react';
import { render, renderHook, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { navItemById } from '@/config/adminNav';
import { PUBLISH_HELP } from '@/components/admin/published/publishHelpers';
import { usePublishWorkflow } from '@/components/admin/published/usePublishWorkflow';
import PublishedPage from './PublishedPage';

/** One made-up staged piece and one made-up live piece. */
const SNAPSHOT = {
  success: true,
  readyTotal: 1,
  publishedTotal: 1,
  readyCandidates: [
    { id: 'piece-1', Title: 'Example staged piece', contentStatus: 'approved', Live: false },
  ],
  publishedItems: [
    { id: 'piece-2', Title: 'Example live piece', contentStatus: 'published', Live: true },
  ],
};

vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/lib/api', () => ({
  postJSON: async () => SNAPSHOT,
  getJSON: async () => ({}),
}));
vi.mock('./RehostImagesPanel', () => ({ default: () => null }));

describe('the Publish page and Unpublish', () => {
  it('shows Publish on the staged row and no Unpublish anywhere', async () => {
    render(
      <MemoryRouter>
        <PublishedPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Example staged piece')).toBeInTheDocument();
    expect(screen.getByText('Example live piece')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /unpublish/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps no Unpublish step in the publish workflow', () => {
    const { result } = renderHook(() =>
      usePublishWorkflow({
        navigate: vi.fn(),
        withImageOverride: (item) => item,
        setLocalLiveOverrides: vi.fn(),
      })
    );
    for (const name of [
      'handleUnpublish',
      'doUnpublish',
      'unpublishTarget',
      'setUnpublishTarget',
    ]) {
      expect(result.current).not.toHaveProperty(name);
    }
  });

  it('says in its help where a live page is taken off the site, with the Page names from the menu', () => {
    const help = PUBLISH_HELP.join(' ');
    expect(help).not.toMatch(/Unpublish takes a page back/);
    expect(help).toContain(
      `use Unpublish on its row in the ${navItemById('editor').label} list, or Archive on ${navItemById('live-pages').label}.`
    );
  });
});
