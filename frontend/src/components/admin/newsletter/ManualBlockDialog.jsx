/**
 * ManualBlockDialog: put a block of your own into an issue (ADR 0033 Amplify
 * slice: "an issue can pull a chosen article").
 *
 *   Section   [ New v ]
 *   Title     [ Example piece one                 ]
 *   Link      [ https://example.com/a-piece       ] [ Pick ]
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
 * Title, Link and Summary; the owner can then change any of them before
 * pressing "Use this block". Until #1984 this dialog read and listed the
 * pieces itself.
 *
 * WHAT A PICK FILLS (formWithPickedPiece):
 *
 *   - Link: the piece's address.
 *   - Title: the piece's title. A piece with no title of its own arrives
 *     named "Article <id>" (the server's stand-in); that is not written.
 *   - Summary: the piece's summary, when its row carries one. A row without
 *     one (the piece has none, or the server is older than the field) leaves
 *     the box for the owner. lib/pickedText.js has the rule in full: the
 *     owner's own typing is kept, and what an earlier pick wrote is not left
 *     beside this one.
 *   - Two things with no box of their own: the piece's id (`contentId`) and
 *     its technology as the block's label ("Azure"), both as the server
 *     stores them for a block. They go with the block only while Link is
 *     still the picked piece's address (pickStillHolds). Change the link and
 *     the block is the owner's own, with neither. The line under Link says
 *     which it is.
 *
 * A PIECE WHOSE LINK DOES NOT START WITH https:// CANNOT BE PICKED. The
 * server takes only an https link for a block, so such a row is shown in the
 * picker with the reason and cannot be pressed (pieceBlocker), and a save
 * never fails on it.
 *
 * The image is picked from the Image Gallery with the shared button
 * (PickImageButton), whose gallery opens in a dialog of its own. Until #1984
 * the gallery was drawn inside this form, where Enter in its search box
 * could send the form.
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
import PickRecordButton, { PickRow } from '@/components/admin/shared/PickRecordButton';
import { resolveMediaUrl } from '@/lib/functionsBase';
import { textAfterPick } from '@/lib/pickedText';
import { recordField, recordLink, recordTitle } from '@/lib/recordSources';

export const NEW_SECTION = { id: 'manual-editor', title: 'From the editor' };

/** The longest title, summary and label a block keeps; the server cuts at the same lengths. */
export const BLOCK_LIMITS = Object.freeze({ title: 160, summary: 280, label: 40 });

/** What a live piece's row is asked to carry besides its title, date, link and technology. */
const PIECE_FIELDS = Object.freeze(['summary']);

const PICK_DESCRIPTION = 'Press one to fill the block from it. You can still type in every box.';

/** Why a live piece cannot be a block, in words that read after a count in the picker. */
export const NOT_HTTPS = 'without an https link';

const EMPTY_FORM = Object.freeze({ title: '', url: '', summary: '', imageUrl: '', pick: null });

const isHttps = (link) => /^https:\/\//i.test(link);

/**
 * The picker's rule for this form: a piece can be picked only when its link
 * starts with https://, which is the only kind the server takes for a block.
 * A piece with an http:// link, or with none, says why and cannot be pressed.
 */
export const pieceBlocker = (row) => (isHttps(recordLink(row)) ? '' : NOT_HTTPS);

/**
 * The form after a live piece is picked (the header of this file says what
 * goes where).
 *
 * `pick` is the note that goes with it: the piece's id, its link and label,
 * and what the pick wrote in Title and Summary. It is kept in the form,
 * beside the boxes, and is never sent as it is (blockFromForm reads it).
 *
 * @param {object} form the form as it is now
 * @param {object} row the picked row, `{ id, title, url, technology, summary? }`
 */
export function formWithPickedPiece(form, row) {
  const wrote = form.pick || {};
  const url = recordLink(row);
  const title = recordTitle(row).slice(0, BLOCK_LIMITS.title);
  const summary = recordField(row, 'summary').slice(0, BLOCK_LIMITS.summary);
  return {
    ...form,
    url,
    title: textAfterPick(form.title, wrote.title, title),
    summary: textAfterPick(form.summary, wrote.summary, summary),
    pick: {
      contentId: row.id,
      url,
      label: recordField(row, 'technology').slice(0, BLOCK_LIMITS.label),
      title,
      summary,
    },
  };
}

/** Whether Link is still the address of the piece that was picked, so the block is still that piece. */
export function pickStillHolds(form) {
  return Boolean(form.pick) && form.url.trim() === form.pick.url;
}

/** Why the form cannot be a block yet, as a sentence for the owner, or '' when it can. */
export function blockError(form) {
  if (!form.title.trim()) return 'Give the block a title.';
  const url = form.url.trim();
  if (!isHttps(url) && !url.startsWith('/')) {
    return 'The link must start with https:// (or be a site path starting with /).';
  }
  return '';
}

/**
 * The form as the block the issue keeps. A box left empty is left out, and
 * the picked piece's id and label go along only while the link is still that
 * piece's.
 */
export function blockFromForm(form) {
  const block = {
    manual: true,
    title: form.title.trim().slice(0, BLOCK_LIMITS.title),
    url: form.url.trim(),
  };
  const summary = form.summary.trim().slice(0, BLOCK_LIMITS.summary);
  if (summary) block.summary = summary;
  if (form.imageUrl) block.imageUrl = form.imageUrl;
  if (!pickStillHolds(form)) return block;
  if (form.pick.label) block.label = form.pick.label;
  return { ...block, contentId: form.pick.contentId };
}

/** The line under Link: that the block is a picked live piece, and the label it will carry. */
function pickNote(form) {
  if (!pickStillHolds(form)) return '';
  return form.pick.label ? `A live piece, labelled ${form.pick.label}` : 'A live piece';
}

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

/** Link, with the button that fills the block from a live piece, and the line that says when it has. */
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
          aria-describedby="nl-block-pick-note"
          required
        />
      </PickRow>
      {/* Always there, so a screen reader is told when its words change. While
          it is empty it takes back the gap above it, so the form is spaced as
          it was before the line existed. */}
      <p
        id="nl-block-pick-note"
        role="status"
        className="text-xs text-muted-foreground empty:-mt-1.5"
      >
        {pickNote(form)}
      </p>
    </div>
  );
}

function BlockForm({ onUse }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState('');
  const set = (name) => (value) => setForm((was) => ({ ...was, [name]: value }));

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
          onChange={(event) => set('title')(event.target.value)}
          required
        />
      </div>
      <LinkField
        form={form}
        onChange={set('url')}
        onPick={(row) => {
          setError('');
          setForm((was) => formWithPickedPiece(was, row));
        }}
      />
      <div className="space-y-1.5">
        <Label htmlFor="nl-block-summary">Summary (optional)</Label>
        <Textarea
          id="nl-block-summary"
          rows={2}
          maxLength={BLOCK_LIMITS.summary}
          value={form.summary}
          onChange={(event) => set('summary')(event.target.value)}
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
