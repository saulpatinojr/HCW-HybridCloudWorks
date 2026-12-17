/**
 * One plain line on the Evidence tab when a link named an evidence row
 * (`?evidence=<id>`) that is not in the list any more, so a link to a row
 * that has since been deleted does not just open the tab and say nothing.
 */
import React from 'react';
import { linkedId } from '@/hooks/useLinkedItem';
import { LINK_PARAMS } from '@/lib/itemLinks';

export default function LinkedRowGone({ rows }) {
  const id = linkedId(LINK_PARAMS.evidence);
  if (!id || (rows || []).some((row) => String(row.id) === id)) return null;
  return (
    <p className="mb-0 text-sm text-muted-foreground" role="status" data-testid="evidence-gone">
      That evidence row is no longer here. It may have been deleted since the link was made.
    </p>
  );
}
