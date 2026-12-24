/**
 * The second question of a permanent delete of several pictures: the ones the server refused
 * because something still uses them, each with what uses it. Nothing in the list has been
 * deleted when it opens.
 */
import React from 'react';
import ConfirmModal from '@/components/admin/ConfirmModal';
import { usesInWords } from './bulkDeleteModel';

/**
 * @param {{ pictures: { item: object, usedBy: object[] }[], busy: boolean, onDelete: () => void, onKeep: () => void }} props
 */
export default function InUseDeleteDialog({ pictures, busy, onDelete, onKeep }) {
  const count = pictures.length;
  const one = count === 1;
  if (count === 0) return null;
  return (
    <ConfirmModal
      open
      title={one ? '1 picture is still in use' : `${count} pictures are still in use`}
      description={`${one ? 'It has' : 'They have'} not been deleted. If you delete ${one ? 'it' : 'them'}, the pages named below lose the picture, unless another gallery entry shares its file. Anything else named below, such as a newsletter or a book cover, keeps it. This cannot be undone.`}
      preview={
        <ul
          aria-label="Pictures still in use"
          className="max-h-64 space-y-2 overflow-y-auto rounded-md border border-border p-2 text-xs"
        >
          {pictures.map(({ item, usedBy }) => (
            <li key={item.id} className="[overflow-wrap:anywhere]">
              <span className="font-medium">{item.title}</span>
              <span className="block text-muted-foreground">Used by: {usesInWords(usedBy)}</span>
            </li>
          ))}
        </ul>
      }
      confirmLabel={one ? 'Delete it too' : 'Delete these too'}
      cancelLabel={one ? 'Keep it' : 'Keep them'}
      busy={busy}
      busyLabel="Deleting…"
      onConfirm={onDelete}
      onCancel={onKeep}
    />
  );
}
