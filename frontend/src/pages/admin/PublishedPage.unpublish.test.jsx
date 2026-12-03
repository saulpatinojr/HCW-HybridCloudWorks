/**
 * The Publish page's Unpublish confirm step says where the piece goes
 * (#2064).
 *
 * It used to say the item "will be returned to preview status". There is no
 * such status: Unpublish moves the piece back to the Inspected stage, as this
 * Page's own help says, and a piece at that stage is listed on the Review
 * Queue.
 *
 * The publish workflow is stood in for here, holding a piece that is waiting
 * for the confirm step, so the test reads the dialog itself without walking
 * the publish steps that lead to it.
 */
import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PublishedPage from './PublishedPage';

const doUnpublish = vi.fn();
const setUnpublishTarget = vi.fn();

/** One made-up piece, waiting at the confirm step. */
const WAITING = { id: 'piece-1', Title: 'Example piece', contentStatus: 'published' };

vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/lib/api', () => ({
  postJSON: async () => ({ success: true, readyCandidates: [], publishedItems: [] }),
  getJSON: async () => ({}),
}));
vi.mock('./RehostImagesPanel', () => ({ default: () => null }));
vi.mock('@/components/admin/published/usePublishWorkflow', () => ({
  PublishDiagnostics: () => null,
  usePublishWorkflow: () => ({
    publishingId: '',
    validatingId: '',
    publishError: '',
    publishDebug: null,
    publishCandidate: null,
    publishFailures: [],
    autoPostSocial: false,
    setAutoPostSocial: vi.fn(),
    setPublishCandidate: vi.fn(),
    handlePublishRequest: vi.fn(),
    handlePublishNow: vi.fn(),
    handleUnpublish: vi.fn(),
    unpublishTarget: WAITING,
    setUnpublishTarget: (...args) => setUnpublishTarget(...args),
    doUnpublish: (...args) => doUnpublish(...args),
  }),
}));

describe('the Publish page’s Unpublish confirm step', () => {
  beforeEach(() => {
    doUnpublish.mockReset();
    setUnpublishTarget.mockReset();
  });

  it('says the piece goes back to the Inspected stage and is found on the Review Queue', async () => {
    render(
      <MemoryRouter>
        <PublishedPage />
      </MemoryRouter>
    );

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Unpublish this item?');
    expect(dialog).toHaveTextContent(
      'This takes it off the live site and moves it back to the Inspected stage. You will find it on the Review Queue. A saved copy of the page can still be read until the site is next rebuilt from the daily list of published pages.'
    );
    expect(dialog).not.toHaveTextContent(/preview status/i);
  });

  it('still unpublishes the piece it named when Unpublish is pressed', async () => {
    render(
      <MemoryRouter>
        <PublishedPage />
      </MemoryRouter>
    );

    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Unpublish' }));
    expect(doUnpublish).toHaveBeenCalledWith(WAITING);
    expect(setUnpublishTarget).toHaveBeenCalledWith(null);
  });
});
