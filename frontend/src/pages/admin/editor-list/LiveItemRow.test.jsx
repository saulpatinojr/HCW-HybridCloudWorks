/**
 * The Editor list's live row offers Unpublish and Archive only to a role
 * that may use them (#2064).
 *
 * Both take a page off the site, and the server allows that from the
 * publisher role up. The row used to offer both to everyone: someone signed
 * in as editor got the confirm step and only then the server's refusal. Now
 * the buttons are shown switched off below publisher, with the same line
 * Live Pages shows. For publisher and above nothing changes.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { AdminRoleProvider } from '@/hooks/useAdminRole';
import LivePageRow from '../livePages/LivePageRow';
import LiveItemRow, { offSiteBlockedReason } from './LiveItemRow';

vi.mock('@/components/admin/shared/useTaxonomy', () => ({
  useTaxonomy: () => ({ taxonomy: { kinds: [], ideaOrigins: [] } }),
}));

const REASON = 'Taking a page off the site needs the publisher role.';

/** One made-up live piece. */
const item = {
  id: 'piece-1',
  __source: 'content',
  Title: 'Example piece',
  contentStatus: 'published',
  Live: true,
  cloudProvider: 'Azure',
  slug: 'example-piece',
  curatedSubpagePath: '/azure/blog/example-piece',
};

/** The row for someone signed in with `role`, with its two actions to watch. */
function renderRow(role) {
  const onUnpublish = vi.fn();
  const onArchive = vi.fn();
  render(
    <MemoryRouter>
      <AdminRoleProvider value={role}>
        <LiveItemRow item={item} actionId="" onUnpublish={onUnpublish} onArchive={onArchive} />
      </AdminRoleProvider>
    </MemoryRouter>
  );
  return { onUnpublish, onArchive };
}

describe('the Editor list’s live row', () => {
  it.each(['viewer', 'editor'])(
    'as %s, shows Unpublish and Archive switched off with the reason, and a press does nothing',
    (role) => {
      const { onUnpublish, onArchive } = renderRow(role);
      const reason = screen.getByText(REASON);
      for (const name of ['Unpublish', 'Archive']) {
        const button = screen.getByRole('button', { name });
        expect(button, name).toHaveAttribute('aria-disabled', 'true');
        expect(button, name).toHaveAttribute('aria-describedby', reason.id);
        fireEvent.click(button);
      }
      expect(onUnpublish).not.toHaveBeenCalled();
      expect(onArchive).not.toHaveBeenCalled();
    }
  );

  it.each(['publisher', 'super_admin'])(
    'as %s, both buttons work as before and no reason is shown',
    (role) => {
      const { onUnpublish, onArchive } = renderRow(role);
      expect(screen.queryByText(REASON)).not.toBeInTheDocument();
      for (const name of ['Unpublish', 'Archive']) {
        expect(screen.getByRole('button', { name }), name).not.toHaveAttribute('aria-disabled');
      }
      fireEvent.click(screen.getByRole('button', { name: 'Unpublish' }));
      expect(onUnpublish).toHaveBeenCalledWith(item);
      fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
      expect(onArchive).toHaveBeenCalledWith(item);
    }
  );

  it('lets the reason wrap inside the row on a narrow screen', () => {
    renderRow('editor');
    // The gate is the box around the two buttons and their reason. It may be
    // narrower than the reason, so the reason wraps and the Page stays put;
    // the width itself was measured in a browser at 360 pixels.
    const gate = screen.getByText(REASON).parentElement;
    expect(gate).toHaveAttribute('data-role-gate', 'publisher');
    expect(gate).toHaveClass('min-w-0');
  });

  it('says where an unpublished piece goes in the Unpublish button’s hover text', () => {
    renderRow('publisher');
    expect(screen.getByRole('button', { name: 'Unpublish' })).toHaveAttribute(
      'title',
      'Unpublish: takes the page off the live site and sends it back to the Review Queue'
    );
  });

  it('asks for the same role, in the same words, as the Live Pages row', () => {
    render(
      <MemoryRouter>
        <AdminRoleProvider value="editor">
          <LivePageRow item={item} archiving={false} onArchive={vi.fn()} />
        </AdminRoleProvider>
      </MemoryRouter>
    );
    const reason = screen.getByText(REASON);
    expect(reason.parentElement).toHaveAttribute('data-role-gate', 'publisher');
    expect(screen.getByRole('button', { name: 'Archive' })).toHaveAttribute(
      'aria-describedby',
      reason.id
    );
  });
});

/**
 * A live row in a stage the server refuses (#2064): Unpublish from published
 * or approved only, Archive from published or rejected only. The sentence
 * names what each needs and the stage the row is in.
 */
describe('offSiteBlockedReason', () => {
  const reason = (contentStatus) => offSiteBlockedReason({ ...item, contentStatus });

  it('says nothing for a published page, under every spelling the server reads as published', () => {
    for (const status of ['published', 'published_blog', 'published_news', 'published_both']) {
      expect(reason(status), status).toBe('');
    }
  });

  it('names the one button that is refused, and the stage', () => {
    expect(reason('approved')).toBe(
      'Archive needs a published or rejected page; this one is Approved.'
    );
    expect(reason('rejected')).toBe(
      'Unpublish needs a published or approved page; this one is Rejected.'
    );
  });

  it('names a spelling the server does not accept, rather than contradict the badge', () => {
    expect(reason('Published')).toMatch(/its status is written “Published”\./);
  });

  it('says both are refused from a stage such as Editing, and what to do', () => {
    expect(reason('editing')).toBe(
      'Unpublish needs a published or approved page, and Archive a published or rejected one; this one is Editing. Press Edit to move it on first.'
    );
  });
});
