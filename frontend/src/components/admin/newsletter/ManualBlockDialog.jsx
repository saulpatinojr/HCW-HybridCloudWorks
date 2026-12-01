/**
 * ManualBlockDialog: put a block of your own into an issue (ADR 0033 Amplify
 * slice: "an issue can pull a chosen article").
 *
 *   Section   [ New v ]
 *   Title     [ Example piece one                 ]
 *   Link      [ https://example.com/a-piece       ] [ Pick ]
 *             Filled from a live piece: link, title, summary. Label: Azure.
 *   Summary   [ What the piece is about           ]
 *   Image     [ Pick ]
 *   [ Use this block ]
 *
 * A block is a title, a link, an optional summary and an optional image. It
 * lands in a section of the issue, or in a new "From the editor" section,
 * and carries `manual: true`, which is what the server accepts as an
 * addition (everything else in a section must be a stored item).
 *
 * EVERY BOX IS TYPED BY HAND, AND A LIVE PIECE CAN FILL THEM (#1984). The
 * Pick button beside Link lists the live pieces (the published pages
 * visitors can open) in the shared picker
 * (components/admin/shared/PickRecordButton.jsx). The one pressed fills
 * Link, and Title and Summary where the owner has not typed their own; the
 * line under Link says what it filled and what it left as typed. Any box
 * can then be changed before pressing "Use this block". Until #1984 this
 * dialog read and listed the pieces itself. The rules are in
 * manualBlockForm.js.
 *
 * THE IMAGE is picked from the Image Gallery with the shared button
 * (PickImageButton), whose gallery opens in a dialog of its own. Until #1984
 * the gallery was drawn inside this form, where Enter in its search box
 * could send the form. The picture's link goes with the block exactly as the
 * gallery stores it, which is what this dialog has always sent.
 */
import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import PickImageButton from '@/components/admin/shared/PickImageButton';
import PickNote from '@/components/admin/shared/PickNote';
import PickRecordButton, { PickRow } from '@/components/admin/shared/PickRecordButton';
import { resolveMediaUrl } from '@/lib/functionsBase';
import {
  BLOCK_LIMITS,
  EMPTY_BLOCK_FORM,
  PIECE_FIELDS,
  blockError,
  blockFormWithPickedPiece,
  blockFormWithTypedText,
  blockFromForm,
  blockPickNote,
  pieceBlocker,
} from './manualBlockForm';

export const NEW_SECTION = { id: 'manual-editor', title: 'From the editor' };

const PICK_DESCRIPTION =
  'Press one to fill the block from it. What you have typed is kept, and every box can still be typed in.';

/** The id of the line under Link, which the Pick button is described by. */
const PICK_NOTE_ID = 'nl-block-pick-note';

/**
 * The block's picture: the one chosen, the button that picks one from the
 * Image Gallery, and a button to take the picture away.
 *
 * The Pick button stays where it is once a picture is chosen. Focus goes
 * back to it when the gallery closes, so it must still be there, and the
 * picture can then be changed without taking it away first.
 */
function ImageField({ imageUrl, onChange }) {
  return (
    <div className="space-y-1.5" role="group" aria-labelledby="nl-block-image-label">
      <Label id="nl-block-image-label">Image (optional)</Label>
      <div className="flex flex-wrap items-center gap-2">
        {imageUrl && (
          <img src={resolveMediaUrl(imageUrl)} alt="" className="h-12 w-20 rounded object-cover" />
        )}
        {/* In a box of its own: the button grows to its row's height, and this row is as tall as the picture. */}
        <div>
          {/* Its own line under the heading: this image has no box to type a link in. */}
          <PickImageButton
            description="Press one to use it as the block's image."
            onPick={onChange}
          />
        </div>
        {imageUrl && (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange('')}>
            Remove image
          </Button>
        )}
      </div>
    </div>
  );
}

/** Link, with the button that fills the block from a live piece, and the line that says what it filled. */
function LinkField({ form, onChange, onPick }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor="nl-block-url">Link</Label>
      <PickRow
        action={
          <PickRecordButton
            source="content"
            label="Pick a live piece"
            description={PICK_DESCRIPTION}
            describedBy={PICK_NOTE_ID}
            fields={PIECE_FIELDS}
            detailField="summary"
            blockedReason={pieceBlocker}
            onPick={onPick}
          />
        }
      >
        {/* Named here as well as by its label: the shared Input otherwise takes
            its name from the placeholder, and would be read out as "https://". */}
        <Input
          id="nl-block-url"
          type="url"
          aria-label="Link"
          placeholder="https://"
          value={form.url}
          onChange={(event) => onChange(event.target.value)}
          aria-describedby={PICK_NOTE_ID}
          required
        />
      </PickRow>
      {/* While it is empty it takes back the gap above it, so the form is
          spaced as it was before the line existed. */}
      <PickNote id={PICK_NOTE_ID} className="empty:-mt-1.5">
        {blockPickNote(form)}
      </PickNote>
    </div>
  );
}

function BlockForm({ onUse }) {
  const [form, setForm] = useState(EMPTY_BLOCK_FORM);
  const [error, setError] = useState('');
  const set = (name) => (value) => setForm((was) => ({ ...was, [name]: value }));
  const type = (name) => (event) =>
    setForm((was) => blockFormWithTypedText(was, name, event.target.value));

  const submit = (event) => {
    event.preventDefault();
    const problem = blockError(form);
    setError(problem);
    if (!problem) onUse(blockFromForm(form));
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="nl-block-title">Title</Label>
        <Input
          id="nl-block-title"
          maxLength={BLOCK_LIMITS.title}
          value={form.title}
          onChange={type('title')}
          required
        />
      </div>
      <LinkField
        form={form}
        onChange={set('url')}
        onPick={(row) => {
          setError('');
          setForm((was) => blockFormWithPickedPiece(was, row));
        }}
      />
      <div className="space-y-1.5">
        <Label htmlFor="nl-block-summary">Summary (optional)</Label>
        <Textarea
          id="nl-block-summary"
          rows={2}
          maxLength={BLOCK_LIMITS.summary}
          value={form.summary}
          onChange={type('summary')}
        />
      </div>
      <ImageField imageUrl={form.imageUrl} onChange={set('imageUrl')} />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" size="sm">
        Use this block
      </Button>
    </form>
  );
}

/**
 * @param {{ sections: Array<{id, title}>, onAdd: (sectionId: string, sectionTitle: string|null, item: object) => void, onClose: () => void }} props
 */
export default function ManualBlockDialog({ sections, onAdd, onClose }) {
  const [target, setTarget] = useState(sections[0]?.id || NEW_SECTION.id);
  const hasNew = !sections.some((section) => section.id === NEW_SECTION.id);

  const use = (item) => {
    const existing = sections.find((section) => section.id === target);
    onAdd(target, existing ? null : NEW_SECTION.title, item);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Add a block</DialogTitle>
          <DialogDescription>
            Pick a live piece, or type a block of your own. It goes into the section you choose;
            save the issue afterwards.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="nl-block-section">Section</Label>
          <select
            id="nl-block-section"
            value={target}
            onChange={(event) => setTarget(event.target.value)}
            className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
          >
            {sections.map((section) => (
              <option key={section.id} value={section.id}>
                {section.title || section.id}
              </option>
            ))}
            {hasNew && <option value={NEW_SECTION.id}>New section: {NEW_SECTION.title}</option>}
          </select>
        </div>
        <BlockForm onUse={use} />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
