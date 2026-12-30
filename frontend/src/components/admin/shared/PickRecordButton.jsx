/**
 * PickRecordButton: "pick it instead of pasting it" (#1951).
 *
 *   Presentation URL
 *   [ https://example.com/a-piece        ] [ Pick ]
 *
 * A small button beside a form field. Pressing it opens a dialog (a window
 * drawn over the page) that lists what another admin Page already holds, in
 * the shared `RecordPicker`. Pressing a row closes the dialog and hands the
 * row to `onPick`, and the form fills its field from it.
 *
 * THE FIELD STAYS AN ORDINARY FIELD. The form's own `onChange` is what the
 * pick goes through, so a pick marks the form changed and is checked on save
 * exactly as typed text is. If the list cannot be read, the dialog says so
 * and closes like any other, and the field is still there to type into.
 *
 * WHAT A FORM KEEPS FROM A PICK. A field that is a link by nature (a talk's
 * slides link, a post's address) is filled with the row's link: pass
 * `needsLink`, and read the link with `recordLink(row)` (lib/recordSources.js).
 * A row with no link is then shown, marked "without a link", and cannot be
 * picked. A form with a further rule of its own (the Link hub refuses a
 * piece that is already a post) passes it as `blockedReason`. For a link
 * field nothing else about the record is copied. A field that names a
 * record (which talk, which certification) keeps a reference instead, the
 * source and the row's id, as RecordPicker.jsx says.
 *
 * A FORM THAT FILLS MORE THAN A LINK (#1984). Some forms fill several boxes
 * from one pick: a newsletter block takes a live piece's title, link and
 * summary; the study guide form takes a certification's exam code, study
 * guide link and title.
 * Such a form asks for the extra fields by name with `fields` (RecordPicker's
 * `fields`), reads each with `recordField(row, name)`, and may show one of
 * them on every row with `detailField`. What it fills are still ordinary
 * boxes of the form, typed into as before; a pick only saves the typing,
 * and it never replaces what the owner has typed (lib/pickedText.js has the
 * one rule). The form says what a pick filled in a line under the field
 * (`PickNote`, beside this file) and gives that line's id to the button as
 * `describedBy`, so a screen reader reads it when focus comes back.
 *
 * ONE SOURCE OR SEVERAL. Most fields are filled from one kind of record
 * (`source`). A field that fits more than one kind, such as a link in an
 * application, gives `sources`; the dialog then has a "From" pull-down
 * (RecordSourceSwitch) and `onPick` is told which source the row came from.
 *
 * THE BUTTON SHOWS ONE WORD, "Pick", and is named in full for a screen
 * reader by `label` ("Pick a live piece"), which is also the dialog's
 * heading and the button's tooltip.
 *
 * `PickDialogButton` is the button and its dialog without a list in them.
 * `PickImageButton`, beside this file, puts the image gallery in it, and a
 * Page with a dialog of its own to open the same way gives it its own word
 * for the button (`word`). It
 * looks after three things, so nothing built on it has to:
 *
 *   - It can sit inside a <form>. The button is a plain button, so pressing
 *     it does not send the form. The dialog is drawn at the end of the page,
 *     outside the form, so Enter in its search box sends nothing. And a form
 *     of the dialog's own, if a later picker has one, keeps its submit to
 *     itself: React hands an event up through the components that drew it,
 *     not through where it is on the page, so without the stop below that
 *     submit would reach the form around the button and save it. The stop
 *     also cancels the submit, so it can never reload the page.
 *   - Focus goes back to the button when the dialog closes, whether by a
 *     pick, Escape, the close button or a press outside.
 *   - The dialog is never wider than the screen, and scrolls inside itself.
 *
 * A dialog that sends something when its own button is pressed (the
 * application's "Attach from Pages") passes `locked` while that request is
 * out. Escape, the close button and a press outside then do nothing, so the
 * dialog cannot be closed on a request whose answer it still has to show.
 *
 * A FORM THAT READS MORE AFTER A PICK (#1984). The interview form picks a
 * stored recording and then reads that one recording's transcript, which
 * takes a moment. While it reads, the form passes `busy`. The button stays
 * on the page and keeps the focus the closing dialog gave back to it, so a
 * screen reader still reads the form's line ("Reading the transcript…")
 * as its description. It is marked `aria-disabled`, and a press does not
 * open the dialog, so a second pick cannot start before the first has
 * answered. `disabled` would not do: a switched-off button cannot hold
 * focus, and the focus coming back from the dialog would be lost.
 *
 * WHERE TO PUT IT. In a `PickRow` with the field's input: the input first,
 * the button as the row's `action`. The row lets the input shrink, and the
 * button keeps its own width and grows to the input's height, so the pair
 * lines up whichever input the form uses and fits a phone's screen.
 */
import React, { useState } from 'react';
import { ListPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import RecordPicker from '@/components/admin/shared/RecordPicker';
import RecordSourceSwitch from '@/components/admin/shared/RecordSourceSwitch';
import { recordLink } from '@/lib/recordSources';

/** The one word the button shows; its full name is the `label` it is given. */
export const PICK_WORD = 'Pick';

const DESCRIPTION = 'Press one to use it. You can still type or paste into the field.';

/**
 * The dialog's box: the screen's width less a margin on a phone, 36rem
 * (576px) at most on anything wider, and never taller than the screen (it
 * scrolls inside itself). A list of rows reads better a little narrower than
 * the 42rem (`max-w-2xl`) the other dialogs use.
 */
const DIALOG = 'w-[calc(100%-2rem)] min-w-0 [&>*]:min-w-0 max-h-[90vh] overflow-y-auto sm:max-w-xl';

/**
 * A field's input with its Pick button beside it, or the input alone when
 * the field has no button (so a form's one text-field component can use this
 * for every field). The input may shrink to make room (`min-w-0` on what is
 * in the row), so the pair is never wider than the form it is in.
 *
 * @param {object} props
 * @param {React.ReactNode} [props.action] the button drawn after the input
 * @param {React.ReactNode} props.children the field's input
 */
export function PickRow({ action, children }) {
  if (!action) return children;
  return (
    <div className="flex gap-2 [&>*]:min-w-0">
      {children}
      {action}
    </div>
  );
}

/**
 * A submit inside the dialog stays inside it (see the header), and does
 * nothing else. A form of the dialog's own runs its handler first; by the
 * time the submit gets here that is done. Cancelling it here as well means a
 * form whose handler forgot to would not reload the page, which would throw
 * away whatever is unsaved in the form around the button.
 */
const keepSubmitInside = (event) => {
  event.stopPropagation();
  event.preventDefault();
};

/** The form's rule for a link field: a row can be picked only when it has a link. */
const noLinkReason = (row) => (recordLink(row) ? '' : 'without a link');

/**
 * The one rule the picker is given: the link rule first, when the field is a
 * link, then the form's own rule for the rows that pass it.
 */
function pickRule(needsLink, blockedReason) {
  if (!needsLink) return blockedReason;
  if (!blockedReason) return noLinkReason;
  return (row, source) => noLinkReason(row) || blockedReason(row, source);
}

/**
 * The button and its dialog. `children` is a function given `close`; it
 * returns what the dialog shows, and calls `close()` once something is picked.
 *
 * @param {object} props
 * @param {string} props.label the button's full name and the dialog's heading, such as "Pick a live piece"
 * @param {string} [props.description] one line under the heading
 * @param {string} [props.word] what the button shows, "Pick" when not given. Three words at most, and the `label` should start with it or be the same, so the name a screen reader says holds the words on screen
 * @param {React.ComponentType<{ className?: string }>} [props.icon] the icon beside the word
 * @param {boolean} [props.disabled]
 * @param {boolean} [props.locked] a request the dialog started is out: it cannot be closed until `close()` is called or this is false again
 * @param {boolean} [props.busy] the form is still working on the last pick (reading the record it named): the button keeps its place and its focus, is marked `aria-disabled`, and a press does not open the dialog
 * @param {string} [props.describedBy] the id of a line on the form that says what the last pick did (PickNote). It becomes the button's description, so a screen reader reads that line when focus comes back to the button. None when not given, and the button then has no description
 * @param {(close: () => void) => React.ReactNode} props.children
 */
export function PickDialogButton({
  label,
  description = DESCRIPTION,
  word = PICK_WORD,
  icon: Icon = ListPlus,
  disabled = false,
  locked = false,
  busy = false,
  describedBy,
  children,
}) {
  const [open, setOpen] = useState(false);
  // Opening waits while the form is busy with the last pick; closing waits
  // while the dialog is locked.
  const change = (next) => {
    const refused = next ? busy : locked;
    if (!refused) setOpen(next);
  };
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-auto shrink-0 gap-2 self-stretch aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          aria-label={label}
          aria-describedby={describedBy}
          aria-disabled={busy || undefined}
          title={label}
          disabled={disabled}
        >
          <Icon className="h-4 w-4" aria-hidden="true" />
          {word}
        </Button>
      </DialogTrigger>
      <DialogContent className={DIALOG} onSubmit={keepSubmitInside}>
        <DialogHeader>
          <DialogTitle>{label}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children(() => setOpen(false))}
      </DialogContent>
    </Dialog>
  );
}

/**
 * What the dialog shows: the pull-down that chooses among the sources, when
 * there is more than one, and the list of the source chosen. It starts on
 * the first source each time the dialog opens.
 */
function SourcePicker({ sources, rule, preferredTechnology, fields, detailField, onPick }) {
  const [source, setSource] = useState(sources[0]);
  return (
    <>
      <RecordSourceSwitch sources={sources} value={source} onChange={setSource} />
      <RecordPicker
        source={source}
        // The form's rule is also told which source the row is from.
        blockedReason={rule ? (row) => rule(row, source) : undefined}
        preferredTechnology={preferredTechnology}
        fields={fields}
        detailField={detailField}
        onSelect={(row) => onPick(row, source)}
      />
    </>
  );
}

/**
 * @param {object} props
 * @param {string} [props.source] a record source id (lib/recordSources.js RECORD_SOURCES), for a field filled from one kind of record
 * @param {string[]} [props.sources] several source ids, for a field that can be filled from more than one kind: the dialog then has a "From" pull-down and starts on the first. Give this or `source`
 * @param {string} props.label the button's full name and the dialog's heading, such as "Pick a live piece"
 * @param {(row: object, source: string) => void} props.onPick called with the row that was pressed, `{ id, title, date, url, technology }`, and the id of the source it came from
 * @param {boolean} [props.needsLink] the field is a link: only a row with a link can be picked
 * @param {(row: object, source: string) => string} [props.blockedReason] a further rule of the form's own (RecordPicker's `blockedReason`): why a row cannot be picked, in a few words, or '' when it can. It is also given the id of the source the row is from, for a form that picks from several. With `needsLink` it is asked only about rows that have a link
 * @param {string|string[]} [props.preferredTechnology] a technology to start the picker's filter on, or several in order of preference: the first one the chosen source names is used (RecordPicker's `preferredTechnology`)
 * @param {string[]} [props.fields] extra fields each row is to carry, by name (RecordPicker's `fields`); none when not given, and the request is then the one it always was
 * @param {string} [props.detailField] one extra field to show on each row under its title (RecordPicker's `detailField`); none when not given
 * @param {string} [props.description] one line under the dialog's heading
 * @param {string} [props.describedBy] the id of the form's line that says what the last pick did (PickDialogButton's `describedBy`); none when not given
 * @param {string} [props.word] what the button shows, "Pick" when not given (PickDialogButton's `word`): for a button that does not sit beside the box it fills, where one word would not say what is picked
 * @param {boolean} [props.busy] the form is still working on the last pick (PickDialogButton's `busy`)
 * @param {boolean} [props.disabled]
 */
export default function PickRecordButton({
  source,
  sources,
  label,
  onPick,
  needsLink = false,
  blockedReason,
  preferredTechnology,
  fields,
  detailField,
  description,
  describedBy,
  word,
  busy = false,
  disabled = false,
}) {
  const offered = sources?.length ? sources : [source];
  return (
    <PickDialogButton
      label={label}
      description={description}
      describedBy={describedBy}
      word={word}
      busy={busy}
      disabled={disabled}
    >
      {(close) => (
        <SourcePicker
          sources={offered}
          rule={pickRule(needsLink, blockedReason)}
          preferredTechnology={preferredTechnology}
          fields={fields}
          detailField={detailField}
          onPick={(row, from) => {
            onPick(row, from);
            close();
          }}
        />
      )}
    </PickDialogButton>
  );
}
