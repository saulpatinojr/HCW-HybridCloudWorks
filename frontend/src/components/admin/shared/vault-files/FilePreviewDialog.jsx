/** One stored file in a dialog of its own: its name, what is in it, and Download. */
import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import FilePreview from './FilePreview';

/**
 * @param {object} props
 * @param {object|null} props.file the file to show, or null for no dialog
 * @param {(file: object) => Promise<Blob>} props.read
 * @param {(file: object) => void} props.onDownload
 * @param {() => void} props.onClose
 */
export default function FilePreviewDialog({ file, read, onDownload, onClose }) {
  if (!file) return null;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[calc(100%-2rem)] min-w-0 [&>*]:min-w-0 max-h-[90vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="break-words pr-6">{file.name}</DialogTitle>
          <DialogDescription>Private. Read from storage with your sign-in.</DialogDescription>
        </DialogHeader>
        <FilePreview file={file} read={read} onDownload={onDownload} />
      </DialogContent>
    </Dialog>
  );
}
