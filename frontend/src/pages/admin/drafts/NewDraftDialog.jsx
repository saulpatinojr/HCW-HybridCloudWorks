/**
 * What New draft opens: a blank draft in one press, or a web link the writer
 * turns into an article saved in Drafts.
 */
import React, { useState } from 'react';
import { FilePen, Loader2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import StoryFields from './StoryFields';
import { filledAnswers, webLink } from './writerModel';

function LinkForm({ story, onStory, saving, onSaving, onWrite }) {
  const [error, setError] = useState(null);
  const { url } = story;

  const submit = async (event) => {
    event.preventDefault();
    const link = webLink(url);
    if (!link) {
      setError('That is not a web link. It should start with https://.');
      return;
    }
    onSaving(true);
    setError(null);
    try {
      await onWrite({ url: link, answers: filledAnswers(story.answers), noteIds: story.noteIds });
    } catch (err) {
      setError(err.message || 'The draft could not be saved.');
    } finally {
      onSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="min-w-0 space-y-3" noValidate>
      {/* Off while it saves: a word typed then would be neither sent nor kept. */}
      <fieldset disabled={saving} className="min-w-0 space-y-3">
        <div className="space-y-1">
          <Label htmlFor="new-draft-link">Web link</Label>
          <Input
            aria-describedby="new-draft-link-hint"
            id="new-draft-link"
            type="url"
            inputMode="url"
            placeholder="https://"
            value={url}
            onChange={(event) => onStory({ ...story, url: event.target.value })}
          />
          <p id="new-draft-link-hint" className="mb-0 text-xs text-muted-foreground">
            The page to write from. The writer puts it in your own voice and adds content blocks.
          </p>
        </div>
        <details open className="rounded-md border p-3">
          <summary className="cursor-pointer text-sm font-medium">Your story</summary>
          <div className="mt-3">
            <StoryFields story={story} onStory={onStory} />
          </div>
        </details>
      </fieldset>
      {error && (
        <p role="alert" className="mb-0 text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={saving || !url.trim()} className="gap-1">
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
        Write the draft
      </Button>
    </form>
  );
}

/**
 * @param {{
 *   open: boolean,
 *   story: object, onStory: (story: object) => void,   what is typed, kept by the page
 *   onClose: () => void,
 *   onBlank: () => void,
 *   onWrite: (from: { url: string, answers: object, noteIds: string[] }) => Promise<void>,
 * }} props
 */
export default function NewDraftDialog({ open, story, onStory, onClose, onBlank, onWrite }) {
  // While the draft is being saved the dialog stays: its answer replaces what is
  // in the editor, and nothing may be typed there meanwhile.
  const [saving, setSaving] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !saving && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New draft</DialogTitle>
          <DialogDescription>
            Start with an empty page, or paste a web link and have a first version written.
          </DialogDescription>
        </DialogHeader>
        <div>
          <Button
            type="button"
            variant="outline"
            onClick={onBlank}
            disabled={saving}
            className="gap-1"
          >
            <FilePen className="h-4 w-4" /> Start blank
          </Button>
        </div>
        <h3 className="mb-0 text-base font-semibold">Or start from a web link</h3>
        <LinkForm
          story={story}
          onStory={onStory}
          saving={saving}
          onSaving={setSaving}
          onWrite={onWrite}
        />
      </DialogContent>
    </Dialog>
  );
}
