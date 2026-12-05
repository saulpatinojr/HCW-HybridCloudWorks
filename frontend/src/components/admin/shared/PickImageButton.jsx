/**
 * PickImageButton: pick an image link from the Image Gallery instead of
 * pasting it (#1951).
 *
 *   Event Image URL
 *   [ https://example.com/an-image.png   ] [ Pick ]
 *
 * The same button and dialog as PickRecordButton (PickDialogButton, which
 * says how it behaves inside a form), with the gallery's own picker
 * (ImageGalleryPicker) in it. Pressing "Use image" on a picture closes the
 * dialog and hands that picture's link to `onPick`; the form fills its field
 * with it, through the same `onChange` typing uses.
 *
 * WHICH FORM OF THE LINK. The gallery stores most links without the site's
 * name in front ("/api/public/media/covers/an-image.png"), so they keep
 * working if the site moves.
 *
 *   - By default the link is handed over as the gallery stores it. That is
 *     what a field wants when it accepts such a path and shows it through
 *     `resolveMediaUrl`, as the certification editor's Image URL does.
 *   - With `absolute`, it is handed over as a whole web address starting
 *     with http:// or https://, the one that would be pasted by hand. That
 *     is what a URL field wants when its checks accept nothing else, as the
 *     talk form's Event Image URL does.
 *
 * A picture with no link that fits is not handed over: the dialog says so,
 * naming the picture, and stays open, so another one can be picked.
 *
 * WHICH PICTURES. Every active picture in the gallery, unless the form gives
 * `provider`: then only those filed under that provider are listed, as a
 * book's cover picker lists the covers of the book's own provider (#1984).
 */
import React, { useState } from 'react';
import { Images } from 'lucide-react';
import { ImageGalleryPicker } from '@/components/admin/ImageGalleryPicker';
import { PickDialogButton } from '@/components/admin/shared/PickRecordButton';
import { resolveMediaUrl } from '@/lib/functionsBase';

/** What each picture's button says in this dialog, which tells the reader to "press one to use it". */
const USE_LABEL = 'Use image';

/** The sentence for a picture that cannot be used, naming it so two refusals in a row read differently. */
function noLinkWords(item) {
  const name = item?.title ? `"${item.title}"` : 'That image';
  return `${name} has no link this field can take. Pick another one.`;
}

/**
 * A stored image link as a whole web address, or '' when it is not one.
 * `resolveMediaUrl` puts the API's own address in front of a stored path
 * when the API is on another address than the site; a path that is still
 * without one gets `origin`, the address the admin portal is open on.
 */
export function absoluteImageLink(url, origin = window.location.origin) {
  const resolved = resolveMediaUrl(url);
  const sitePath = resolved.startsWith('/') && !resolved.startsWith('//');
  const whole = sitePath ? `${String(origin).replace(/\/+$/, '')}${resolved}` : resolved;
  return /^https?:\/\/\S+$/i.test(whole) ? whole : '';
}

/** The link as the gallery stores it, with the spaces around it removed. */
const storedImageLink = (url) => (typeof url === 'string' ? url.trim() : '');

/**
 * The gallery, and above it the sentence for a picture that could not be
 * used. A screen reader announces an alert when it appears, not when it is
 * simply still there, so each refusal draws the alert afresh (`key` counts
 * the refusals): pressing the same unusable picture twice is said twice.
 */
function GalleryChoice({ absolute, provider, onPick, close }) {
  const [refusal, setRefusal] = useState({ count: 0, words: '' });
  const select = (item) => {
    const link = absolute ? absoluteImageLink(item?.imageUrl) : storedImageLink(item?.imageUrl);
    if (!link) {
      setRefusal((was) => ({ count: was.count + 1, words: noLinkWords(item) }));
      return;
    }
    onPick(link, item);
    close();
  };
  return (
    <>
      {refusal.words && (
        <p key={refusal.count} role="alert" className="mb-0 text-sm text-destructive">
          {refusal.words}
        </p>
      )}
      <ImageGalleryPicker
        title="Image Gallery"
        provider={provider}
        selectLabel={USE_LABEL}
        onSelect={select}
      />
    </>
  );
}

/**
 * @param {object} props
 * @param {(link: string, item: object) => void} props.onPick called with the picked image's link, and the gallery row it came from
 * @param {boolean} [props.absolute] hand the link over as a whole http(s) address (see the header)
 * @param {string} [props.provider] list only the images filed under this provider (the gallery's `provider`); every image when not given
 * @param {string} [props.label] the button's full name and the dialog's heading
 * @param {string} [props.description] one line under the dialog's heading. When not given it is the shared one, which says the field can still be typed into; a form whose image has no box to type in gives its own
 * @param {string} [props.describedBy] the id of a line on the form that the button is described by (PickDialogButton's `describedBy`); none when not given
 * @param {boolean} [props.disabled]
 */
export default function PickImageButton({
  onPick,
  absolute = false,
  provider = '',
  label = 'Pick an image',
  description,
  describedBy,
  disabled = false,
}) {
  return (
    <PickDialogButton
      label={label}
      description={description}
      describedBy={describedBy}
      icon={Images}
      disabled={disabled}
    >
      {(close) => (
        <GalleryChoice absolute={absolute} provider={provider} onPick={onPick} close={close} />
      )}
    </PickDialogButton>
  );
}
