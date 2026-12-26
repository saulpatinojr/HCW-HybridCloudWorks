/**
 * The left column of ImageDetailsDialog (ADR 0033): the picture and the
 * actions on it — copy its URL or a Markdown embed, open the file, use it in
 * new content.
 */
import React, { useRef } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Crop,
  ExternalLink,
  Loader2,
  RefreshCw,
  Wand2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import MediaImage from '@/components/shared/MediaImage';
import { toneClasses } from '@/lib/status';
import { safeUrl } from '@/lib/safeUrl';
import { GALLERY_ACCEPT } from '../uploadPanelModel';

/**
 * The statuses that are shown. `unknown` (storage could not be asked) and
 * anything a newer server may add are not: nothing is claimed about the file,
 * and Edit / Crop stays on.
 */
const SHOWN_STORAGE_STATUSES = new Set(['healthy', 'missing', 'external']);

/**
 * Why Edit / Crop is off, by storage status. The server edits only a file
 * the site stores and can read, so the button follows that: off for a file
 * that is missing and for an image kept somewhere else. It stays on when the
 * status is absent or unknown (an older server, or storage could not be
 * asked). Replace file is not in this list: the server takes a new file for
 * any gallery image.
 */
const EDIT_BLOCKED_REASON = Object.freeze({
  missing: 'The file is missing from storage, so there is nothing to edit. Use Replace file.',
  external: 'This image is not stored by the site, so it cannot be edited here.',
});

function StorageStatusBadge({ storageHealth }) {
  if (!storageHealth || !SHOWN_STORAGE_STATUSES.has(storageHealth.status)) return null;
  if (storageHealth.status === 'healthy') {
    return (
      <Badge variant="outline" className={`gap-1 text-xs ${toneClasses('good')}`}>
        <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> Storage healthy
      </Badge>
    );
  }
  if (storageHealth.status === 'missing') {
    return (
      <Badge variant="destructive" className="gap-1 text-xs">
        <AlertTriangle className="h-3 w-3" aria-hidden="true" /> Missing blob in storage
      </Badge>
    );
  }
  return (
    <Badge variant="secondary" className="text-xs">
      External URL
    </Badge>
  );
}

export default function ImageDetailsPreview({
  item,
  state,
  resolved,
  altText,
  copied,
  storageHealth,
  replacing,
  onCopy,
  onReuse,
  onEdit,
  onReplaceFile,
}) {
  const replaceInputRef = useRef(null);
  const editBlocked = EDIT_BLOCKED_REASON[storageHealth?.status] || '';
  const editBlockedId = `edit-blocked-${item.id}-hint`;
  const urlKey = `url-${item.id}`;
  const markdownKey = `md-${item.id}`;
  return (
    <>
      <div className="relative overflow-hidden rounded-xl border border-border bg-muted/30">
        {item.imageUrl ? (
          <MediaImage
            src={item.imageUrl}
            alt={item.altText || item.title}
            className="max-h-[420px] min-h-48 w-full object-contain"
            showMissingBadge
          />
        ) : (
          <div className="flex h-48 items-center justify-center text-sm text-muted-foreground">
            No file recorded
          </div>
        )}
      </div>
      {storageHealth && SHOWN_STORAGE_STATUSES.has(storageHealth.status) && (
        <div className="flex items-center gap-2">
          <StorageStatusBadge storageHealth={storageHealth} />
        </div>
      )}
      {/* Why Edit / Crop is switched off. The button names this line. */}
      {onEdit && editBlocked && (
        <p id={editBlockedId} className="text-xs text-muted-foreground">
          {editBlocked}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {onEdit && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="gap-1"
            onClick={onEdit}
            disabled={!item.imageUrl || Boolean(editBlocked)}
            aria-describedby={editBlocked ? editBlockedId : undefined}
          >
            <Crop className="h-3.5 w-3.5" aria-hidden="true" /> Edit / Crop
          </Button>
        )}
        {onReplaceFile && (
          <>
            <input
              ref={replaceInputRef}
              type="file"
              accept={GALLERY_ACCEPT}
              className="hidden"
              aria-label="Choose replacement image file"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) onReplaceFile(file);
              }}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1"
              onClick={() => replaceInputRef.current?.click()}
              disabled={replacing}
            >
              {replacing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {replacing ? 'Replacing…' : 'Replace file'}
            </Button>
          </>
        )}
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="gap-1"
          onClick={() => onCopy(item.imageUrl, urlKey)}
          disabled={!item.imageUrl}
        >
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />{' '}
          {copied === urlKey ? 'Copied' : 'Copy URL'}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="gap-1"
          onClick={() => onCopy(`![${altText || item.title}](${item.imageUrl})`, markdownKey)}
          disabled={!item.imageUrl}
        >
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />{' '}
          {copied === markdownKey ? 'Copied' : 'Copy Markdown'}
        </Button>
        {item.imageUrl && (
          <Button asChild type="button" size="sm" variant="outline" className="gap-1">
            <a href={safeUrl(resolved)} target="_blank" rel="noreferrer">
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> Open file
            </a>
          </Button>
        )}
        {!state && (
          <Button
            type="button"
            size="sm"
            className="gap-1"
            onClick={() => onReuse(item)}
            disabled={!item.imageUrl}
          >
            <Wand2 className="h-3.5 w-3.5" aria-hidden="true" /> Use in new content
          </Button>
        )}
      </div>
    </>
  );
}
