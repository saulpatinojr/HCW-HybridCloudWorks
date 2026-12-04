/**
 * Add a Post — the hand-written half of the Links tab (#577).
 *
 * Split out of LinksTab because a form's every field is a branch, and Qlty
 * counts them all into whichever function holds them: with this card inline the
 * tab measured 20.
 *
 * The post's address can be picked instead of pasted (#1951): the Pick button
 * beside URL lists the live pieces (the published pages visitors can open),
 * and the one pressed fills the field with its link. Nothing else about the
 * piece is kept, except that its title becomes the caption when the owner has
 * not written one. The button is shared
 * (components/admin/shared/PickRecordButton.jsx).
 *
 * THE CAPTION RULE, in full (postFormWithPickedPiece). It is the one rule
 * every form that fills a box from a pick follows, and lib/pickedText.js is
 * where it is written (`textAfterPick`); this form adds only what a caption
 * is:
 *
 *   - A caption the owner typed, or changed after a pick, is never replaced.
 *     Once the owner has typed in the field the caption is theirs, even if
 *     they type the same words a pick wrote.
 *   - An empty caption takes the picked piece's title.
 *   - A caption that is still exactly the title an earlier pick wrote is not
 *     the owner's words, so a second pick replaces it. Otherwise the post
 *     would carry the second piece's address under the first piece's title.
 *   - A piece with no title of its own arrives named "Article <id>" (the
 *     server's stand-in). That is never written as a caption: the caption is
 *     left empty, or emptied if it still held an earlier pick's title.
 *
 * A PIECE ALREADY ON THE PROFILE CANNOT BE PICKED. The Links tab hands this
 * form the profile's posts, the same list the push panel beside it reads, and
 * a piece whose address is already a post's is shown as "already posted"
 * (linkieView.js pickBlocker). No extra request is made for it. Until that
 * list has been read, and after a read of it that failed, no piece can be
 * picked: an empty list then does not mean "nothing is posted". The post
 * list under this form shows the failure and has Refresh to read again.
 */
import React from 'react';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading from '@/components/admin/shared/CardHeading';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2, Plus } from 'lucide-react';
import PickRecordButton, { PickRow } from '@/components/admin/shared/PickRecordButton';
import { LINKIE_POST_TYPES, LINKIE_PROVIDERS } from '@/lib/linkie';
import { textAfterPick, wroteAfterPick } from '@/lib/pickedText';
import { recordLink } from '@/lib/recordSources';
import PostImageField from './PostImageField';
import { pickBlocker } from './linkieView';

const NO_POSTS = Object.freeze([]);

/**
 * A picked piece's title as a caption, or '' when the piece has no title of
 * its own. The server names an untitled piece "Article <id>"
 * (functions/src/lib/ambassador/import-readers.js contentToEvidence); that
 * stand-in says nothing to a reader of the profile, so it is not a caption.
 */
export function captionFromPiece(row) {
  const title = String(row?.title ?? '').trim();
  return title === `Article ${row?.id}` ? '' : title;
}

/**
 * The form after a live piece is picked: its link as the post's address, and
 * its title as the caption unless the caption holds the owner's own words
 * (the header of this file has the rule in full).
 *
 * `pickedCaption` is the note that makes the rule work: the caption a pick
 * wrote, kept in the form beside `text` for as long as the caption is still
 * that pick's. It is in the form, and not in this component, so that
 * whatever replaces the form (the empty form after a post is added) takes
 * the note away with it. It is never sent: a post is built from the named
 * fields only (lib/linkie.js buildPostPayload).
 *
 * @param {object} form the form as it is now
 * @param {object} row the picked row
 */
export function postFormWithPickedPiece(form, row) {
  const picked = captionFromPiece(row);
  return {
    ...form,
    url: recordLink(row),
    text: textAfterPick(form.text, form.pickedCaption, picked),
    // Nothing when the owner's own words were kept: no pick's note stays with them.
    pickedCaption: wroteAfterPick(form.text, form.pickedCaption, picked),
  };
}

/**
 * The form after the owner types in the caption. Whatever is there now is
 * the owner's, so the note of what a pick wrote is dropped, even when the
 * owner types the very words a pick once put there.
 */
export function formWithTypedCaption(form, value) {
  return { ...form, text: value, pickedCaption: '' };
}

/**
 * One labelled `<select>` over a list of plain string values.
 *
 * Provider and Post Type were the same eighteen lines twice, which is what
 * Qlty flagged on #626 as 18 duplicated lines at mass 86.
 */
function FormSelect({ id, label, value, options, onChange }) {
  return (
    <div>
      <Label className="text-xs" htmlFor={id}>
        {label}
      </Label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full h-9 rounded-md border border-input bg-background px-2 text-sm"
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </div>
  );
}

export default function PostForm({
  form,
  setForm,
  busyId,
  canWrite,
  uploadingImage,
  onUploadingChange,
  onSubmit,
  posts = NO_POSTS,
  postsLoading = false,
  postsError = '',
}) {
  const setField = (field) => (value) => setForm((f) => ({ ...f, [field]: value }));

  return (
    <Card>
      <CardHeading title="Add a Post" titleClassName="text-base">
        A Linkie post has no title. Its caption is the nearest field, so that is where an article
        headline goes.
      </CardHeading>
      <CardContent className="space-y-3">
        <div>
          <Label className="text-xs" htmlFor="linkie-post-url">
            URL
          </Label>
          <PickRow
            action={
              <PickRecordButton
                source="content"
                label="Pick a live piece"
                needsLink
                blockedReason={(row) =>
                  pickBlocker({
                    url: recordLink(row),
                    loading: postsLoading,
                    error: postsError,
                    posts,
                  })
                }
                onPick={(row) => setForm((f) => postFormWithPickedPiece(f, row))}
              />
            }
          >
            <Input
              id="linkie-post-url"
              value={form.url}
              onChange={(e) => setField('url')(e.target.value)}
              placeholder="https://hybridcloudworks.com/…"
            />
          </PickRow>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <FormSelect
            id="linkie-post-provider"
            label="Provider"
            value={form.provider}
            options={LINKIE_PROVIDERS}
            onChange={setField('provider')}
          />
          <FormSelect
            id="linkie-post-type"
            label="Post Type"
            value={form.postType}
            options={LINKIE_POST_TYPES}
            onChange={setField('postType')}
          />
        </div>
        <div>
          <Label className="text-xs" htmlFor="linkie-post-account">
            Account Name
          </Label>
          <Input
            id="linkie-post-account"
            value={form.accountName}
            onChange={(e) => setField('accountName')(e.target.value)}
          />
        </div>
        <div>
          <Label className="text-xs" htmlFor="linkie-post-text">
            Text (caption)
          </Label>
          <Input
            id="linkie-post-text"
            value={form.text}
            onChange={(e) => setForm((f) => formWithTypedCaption(f, e.target.value))}
            placeholder="My latest article"
            aria-describedby="linkie-post-text-hint"
          />
          <p id="linkie-post-text-hint" className="mb-0 mt-1 text-xs text-muted-foreground">
            Put the article headline here; a Linkie post has no title.
          </p>
        </div>
        <PostImageField
          imageUrl={form.imageUrl}
          onImageChange={setField('imageUrl')}
          uploading={uploadingImage}
          onUploadingChange={onUploadingChange}
        />
        <Button
          size="sm"
          onClick={onSubmit}
          disabled={busyId !== null || !canWrite || uploadingImage}
          className="gap-1.5"
        >
          {busyId === 'new' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Plus className="h-4 w-4" />
          )}
          Add Post
        </Button>
      </CardContent>
    </Card>
  );
}
