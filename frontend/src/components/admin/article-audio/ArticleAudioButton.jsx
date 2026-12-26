/**
 * The Audio button of a live article, on Live Pages and in the Editor, and the
 * window it opens. Drawn only for a kind of article that is read aloud: not an
 * interview (it would put a guest's words in the owner's voice) and not an
 * architecture page. The server holds the same rule (article-audio/model.js).
 */
import React, { useState } from 'react';
import { Headphones } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import RoleGate from '@/components/admin/RoleGate';
import { getCanonicalContentType } from '@/lib/contentModel';
import ArticleAudioPanel from './ArticleAudioPanel';

const NOT_READ = new Set(['interview', 'architecture']);

/** Whether this record is a kind of article that can have audio. */
export const canHaveAudio = (item) =>
  Boolean(item?.id) && !NOT_READ.has(getCanonicalContentType(item));

export default function ArticleAudioButton({ item, title }) {
  const [open, setOpen] = useState(false);
  if (!canHaveAudio(item)) return null;
  return (
    <>
      <RoleGate minRole="publisher" reason="Article audio needs the publisher role.">
        <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
          <Headphones className="mr-2 h-4 w-4" aria-hidden="true" />
          Audio
        </Button>
      </RoleGate>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Listen to this article</DialogTitle>
            <DialogDescription>
              {`${title}: make the audio, listen to it, then put it live. Readers get a player at the top of the article.`}
            </DialogDescription>
          </DialogHeader>
          {open ? <ArticleAudioPanel contentId={item.id} /> : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
