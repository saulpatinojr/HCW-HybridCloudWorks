/**
 * The draft as it is beside the version the writer suggests, each drawn as
 * readers would see it. Nothing changes until "Use this version" is pressed.
 */
import React from 'react';
import { Button } from '@/components/ui/button';
import { CardSize } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import BlogArticleBody from '@/components/templates/BlogArticleBody';
import PreviewGuard from '@/components/admin/shared/PreviewGuard';

function Version({ label, version }) {
  return (
    <section aria-label={label} className="min-w-0 space-y-1">
      <h3 className="mb-0 text-sm font-semibold">{label}</h3>
      <div className="overflow-auto rounded-md border bg-background p-4 lg:max-h-[55vh]">
        <p className="mb-2 text-xl font-semibold [overflow-wrap:anywhere]">{version.title}</p>
        {version.subtitle && (
          <p className="mb-4 text-muted-foreground [overflow-wrap:anywhere]">{version.subtitle}</p>
        )}
        {version.tags?.length > 0 && (
          <p className="mb-4 text-sm text-muted-foreground [overflow-wrap:anywhere]">
            Tags: {version.tags.join(', ')}
          </p>
        )}
        <PreviewGuard body={version.body}>
          <CardSize size="site">
            <BlogArticleBody body={version.body || ''} />
          </CardSize>
        </PreviewGuard>
      </div>
    </section>
  );
}

export function IssueList({ issues }) {
  if (!issues?.length) return null;
  return (
    <div className="text-sm text-warn">
      <p className="mb-1">Check these before you publish:</p>
      <ul className="mb-0 list-disc pl-4">
        {issues.map((issue) => (
          <li key={issue}>{issue}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * @param {{
 *   open: boolean, onClose: () => void,
 *   current: object, suggestion: object,
 *   busy: boolean, onAccept: () => void, onDismiss: () => void,
 * }} props
 */
export default function CompareDialog({
  open,
  onClose,
  current,
  suggestion,
  busy,
  onAccept,
  onDismiss,
}) {
  // A suggestion with no title, subtitle or tags of its own leaves the draft's.
  const next = {
    ...suggestion,
    title: suggestion.title || current.title,
    subtitle: suggestion.subtitle || current.subtitle,
    tags: suggestion.tags?.length ? suggestion.tags : current.tags,
  };
  return (
    <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-6xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Compare versions</DialogTitle>
          <DialogDescription>
            Your draft has not changed. If you use the suggested version, yours is kept and you can
            go back to it.
          </DialogDescription>
        </DialogHeader>
        <IssueList issues={suggestion.issues} />
        <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
          <Version label="Your draft now" version={current} />
          <Version label="Suggested version" version={next} />
        </div>
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onDismiss} disabled={busy}>
            Discard the suggestion
          </Button>
          <Button type="button" onClick={onAccept} disabled={busy}>
            Use this version
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
