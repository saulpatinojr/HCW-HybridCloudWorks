/**
 * The details view for one image (ADR 0033 acceptance: "from an image you
 * can see its prompt and set"). Preview on the left; on the right the
 * editable metadata, the facts (source, model, size, dates, owner), the
 * prompt and a link to its set on Image Prompts, where the image is used,
 * and its sibling variants. Usage and variants load when the dialog opens.
 *
 * This file composes the sections in ./imageDetails; the state lives in
 * useImageDetails and the field tables in imageDetailsFields.
 */
import React, { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import ConfirmModal from '@/components/admin/ConfirmModal';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { getSourceLabel, replaceGalleryImage } from '@/lib/imageGallery';
import { publicImageFileProblem, readFileAsBase64 } from '@/lib/imageUpload';
import { resolveMediaUrl } from '@/lib/functionsBase';
import { tileState } from './GalleryTile';
import { imageChangeFailure } from './imageChangeFailure';
import ImageEditorModal from './ImageEditorModal';
import {
  deleteDescription,
  fieldsToPatch,
  lineageSentence,
} from './imageDetails/imageDetailsFields';
import { useImageDetails } from './imageDetails/useImageDetails';
import ImageDetailsPreview from './imageDetails/ImageDetailsPreview';
import ImageDetailsFacts from './imageDetails/ImageDetailsFacts';
import { ImageDetailsActions, ImageDetailsFields } from './imageDetails/ImageDetailsForm';
import { ImageDetailsUsage, ImageDetailsVariants } from './imageDetails/ImageDetailsUsage';

function DialogHeading({ item, state }) {
  return (
    <DialogHeader>
      <DialogTitle className="flex flex-wrap items-center gap-2">
        {item.title}
        <Badge variant="outline">{getSourceLabel(item.source)}</Badge>
        {state && <StatusBadge status={state} size="xs" />}
        {item.duplicateOf && (
          <Badge variant="secondary" title={`Duplicate of ${item.duplicateOf}`}>
            Duplicate
          </Badge>
        )}
      </DialogTitle>
      <DialogDescription>{lineageSentence(item)}</DialogDescription>
    </DialogHeader>
  );
}

export default function ImageDetailsDialog({
  item,
  folders,
  onClose,
  onSave,
  onArchive,
  onRestore,
  onTrash,
  onDelete,
  onReuse,
  onCopy,
  onOpenSet,
  onOpenContent,
  onOpenVariant,
  onReplaced,
  copied,
  busy,
}) {
  const details = useImageDetails(item);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [replaceError, setReplaceError] = useState('');

  if (!item) return null;
  const state = tileState(item);
  const resolved = resolveMediaUrl(item.imageUrl);
  const { fields, usedBy, variants } = details;

  const handleReplaceFile = async (file) => {
    const problem = publicImageFileProblem(file);
    if (problem) {
      setReplaceError(problem);
      return;
    }
    setReplacing(true);
    setReplaceError('');
    try {
      const dataBase64 = await readFileAsBase64(file);
      const res = await replaceGalleryImage(item, {
        dataBase64,
        contentType: file.type,
        propagateToContent: true,
      });
      onReplaced?.(item, res, 'replaced');
    } catch (err) {
      setReplaceError(imageChangeFailure(err, 'Could not replace image file.'));
    } finally {
      setReplacing(false);
    }
  };

  const inUseTitles = usedBy
    .slice(0, 5)
    .map((u) => u.title || u.id)
    .join(', ');
  const deletePrompt =
    usedBy.length > 0
      ? `${deleteDescription(usedBy.length)} Referencing pages: ${inUseTitles}${usedBy.length > 5 ? ', …' : ''}. Confirming will scrub all references before deleting.`
      : deleteDescription(0);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeading item={item} state={state} />

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div className="space-y-3">
            <ImageDetailsPreview
              item={item}
              state={state}
              resolved={resolved}
              altText={fields.altText}
              copied={copied}
              storageHealth={details.usage?.storageHealth}
              replacing={replacing}
              onCopy={onCopy}
              onReuse={onReuse}
              onEdit={() => setEditorOpen(true)}
              onReplaceFile={handleReplaceFile}
            />
            {replaceError && (
              <p role="alert" className="text-xs text-destructive">
                {replaceError}
              </p>
            )}
            <ImageDetailsFacts
              item={item}
              onOpenSet={onOpenSet}
              showPrompt={details.showPrompt}
              onTogglePrompt={details.togglePrompt}
            />
          </div>

          <div className="space-y-4">
            <ImageDetailsFields fields={fields} setField={details.setField} folders={folders} />
            <ImageDetailsActions
              state={state}
              busy={busy}
              onSave={() => onSave(item, fieldsToPatch(fields))}
              onRestore={() => onRestore(item)}
              onArchive={() => onArchive(item)}
              onTrash={() => onTrash(item)}
              onDeleteRequest={() => setConfirmDelete(true)}
            />
            <ImageDetailsUsage
              usage={details.usage}
              usageError={details.usageError}
              usedBy={usedBy}
              onOpenContent={onOpenContent}
            />
            <ImageDetailsVariants variants={variants} onOpenVariant={onOpenVariant} />
          </div>
        </div>

        <ImageEditorModal
          open={editorOpen}
          onOpenChange={setEditorOpen}
          item={item}
          onTransformed={(res) => onReplaced?.(item, res, 'edited')}
        />

        <ConfirmModal
          open={confirmDelete}
          title={
            usedBy.length > 0 ? 'Force delete in-use image?' : 'Delete this image permanently?'
          }
          description={deletePrompt}
          confirmLabel="Delete permanently"
          onConfirm={() => {
            setConfirmDelete(false);
            onDelete(item, { force: usedBy.length > 0 });
          }}
          onCancel={() => setConfirmDelete(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
