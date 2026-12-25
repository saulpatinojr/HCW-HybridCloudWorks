/**
 * "Add a block" above a draft's body: a dialog with the Editor's own block
 * form, a preview of the block as readers will see it, and a button that puts
 * it in at the cursor. The body stays plain text; a block is a tag in it, and
 * nothing is saved until the owner presses Save.
 */
import React, { useState } from 'react';
import { Blocks } from 'lucide-react';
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
import { ModuleContainer } from '@/components/modules/InlineModules';
import { ModuleFields } from '@/features/editor/components/ModuleForm';
import { MAX_MODULES, parseModulesFromMarkdown } from '@/lib/moduleParser';
import { insertBlockAt } from '@/lib/insertBlock';
import { blockFromForm, didYouKnowForm, emptyBlockForm } from './blockForm';

function BlockPreview({ block }) {
  return (
    <section aria-label="Block preview" className="rounded-md border bg-background p-3">
      <CardSize size="site">
        <ModuleContainer type={block.type} data={block} align="all" />
      </CardSize>
    </section>
  );
}

/**
 * @param {{
 *   body: string,
 *   textareaRef: React.RefObject<HTMLTextAreaElement|null>,  the body's box, given focus again afterwards
 *   cursorIn: () => number|null,  where the cursor was last, or null when it was never in the body
 *   onChange: (body: string) => void,
 * }} props
 */
export default function AddBlockButton({ body, textareaRef, cursorIn, onChange }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(emptyBlockForm);
  // Where the cursor was when the dialog opened; the end when it was never placed.
  const [place, setPlace] = useState(0);
  const { block, missing } = blockFromForm(form);

  const start = () => {
    setPlace(cursorIn() ?? body.length);
    setForm(emptyBlockForm());
    setOpen(true);
  };

  const add = () => {
    const next = insertBlockAt(body, place, block);
    onChange(next.text);
    setOpen(false);
    // After the new text is in the box and the dialog has let go of focus.
    setTimeout(() => {
      const box = textareaRef.current;
      box?.focus();
      box?.setSelectionRange(next.cursor, next.cursor);
    }, 0);
  };

  const count = open ? parseModulesFromMarkdown(body).modules.length : 0;
  const full = count >= MAX_MODULES;
  const note = full ? `An article holds at most ${MAX_MODULES} blocks.` : missing;

  return (
    <>
      <Button type="button" size="sm" variant="outline" className="gap-1" onClick={start}>
        <Blocks className="h-4 w-4" /> Add a block
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Add a block</DialogTitle>
            <DialogDescription>
              A block is a box inside the article, such as a quote, a table or a tip. It goes after
              the paragraph your cursor was in, or at the end of the article.
            </DialogDescription>
          </DialogHeader>
          <div className="min-w-0 space-y-3">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setForm(didYouKnowForm())}
            >
              Start a &ldquo;Did you know?&rdquo; box
            </Button>
            <ModuleFields
              form={form}
              onField={(field, value) => setForm((prev) => ({ ...prev, [field]: value }))}
              onType={(type) => setForm(emptyBlockForm(type))}
            />
            {!missing && <BlockPreview block={block} />}
          </div>
          <DialogFooter className="items-center gap-2">
            <p role="status" className="mb-0 text-xs text-muted-foreground">
              {note}
            </p>
            <Button type="button" onClick={add} disabled={Boolean(note)}>
              Add to draft
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
