/**
 * PickRecordButton, the "pick it instead of pasting it" button beside a form
 * field (#1951). What must hold:
 *
 *   - the button shows one word, is named in full for a screen reader, and
 *     is a plain button;
 *   - pressing a row hands the row back, closes the dialog and returns focus
 *     to the button;
 *   - for a link field, a row with no usable link is shown, says why, and
 *     cannot be picked;
 *   - a list that cannot be read is an alert, and the dialog still closes;
 *   - nothing in the dialog can send the form the button sits in, not Enter
 *     in the search box, not a button, and not a form of the dialog's own.
 */
import React from 'react';
import { createPortal } from 'react-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const loadRecords = vi.fn();
// The real module's list, limits and link rule, with only the request replaced.
vi.mock('@/lib/api', () => ({ getJSON: vi.fn() }));
vi.mock('@/lib/recordSources', async (importOriginal) => ({
  ...(await importOriginal()),
  loadRecords: (...args) => loadRecords(...args),
}));

const {
  default: PickRecordButton,
  PickDialogButton,
  PickRow,
  PICK_WORD,
} = await import('./PickRecordButton');

const WITH_LINK = {
  id: 'piece-1',
  title: 'Example Piece',
  date: '2026-08-14',
  url: 'https://example.com/example-piece',
  technology: '',
};
const NO_LINK = {
  id: 'piece-2',
  title: 'Piece Without A Link',
  date: '2026-09-01',
  url: null,
  technology: '',
};
// A path on the site is not a whole address, so a link field cannot take it.
const SITE_PATH = {
  id: 'piece-3',
  title: 'Piece With A Site Path',
  date: '2026-09-02',
  url: '/blog/a-site-path',
  technology: '',
};
const PIECES = [WITH_LINK, NO_LINK, SITE_PATH];

const answer = (rows = PIECES) => ({ rows, total: rows.length, technologies: [] });

const LABEL = 'Pick a live piece';
const pickButton = () => screen.getByRole('button', { name: LABEL });
const dialog = () => within(screen.getByRole('dialog', { name: LABEL }));
const row = (title) => dialog().findByRole('button', { name: new RegExp(`^${title}`) });

/** Render the button, press it and wait for the dialog. Answers the button and `onPick`. */
async function openPicker(props = {}) {
  const onPick = vi.fn();
  render(<PickRecordButton source="content" label={LABEL} needsLink onPick={onPick} {...props} />);
  const button = pickButton();
  fireEvent.click(button);
  await screen.findByRole('dialog', { name: LABEL });
  return { button, onPick };
}

beforeEach(() => {
  loadRecords.mockReset().mockResolvedValue(answer());
});

describe('the button', () => {
  it('shows one word, and is named in full for a screen reader and in its tooltip', () => {
    render(<PickRecordButton source="content" label={LABEL} onPick={vi.fn()} />);
    const button = pickButton();
    expect(button).toHaveTextContent(PICK_WORD);
    // A visible label is three words at most (admin design system).
    expect(button.textContent.trim().split(/\s+/).length).toBeLessThanOrEqual(3);
    // The full name starts with the word on screen, so someone who speaks
    // the word they see to a voice-control tool reaches this button.
    expect(LABEL.startsWith(button.textContent.trim())).toBe(true);
    expect(button).toHaveAttribute('title', LABEL);
  });

  it('is a plain button that says it opens a dialog, and reads nothing until it is pressed', () => {
    render(<PickRecordButton source="content" label={LABEL} onPick={vi.fn()} />);
    const button = pickButton();
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveAttribute('aria-haspopup', 'dialog');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(loadRecords).not.toHaveBeenCalled();
  });

  it('has no description unless the form names a line that describes it', () => {
    render(<PickRecordButton source="content" label={LABEL} onPick={vi.fn()} />);
    expect(pickButton()).not.toHaveAttribute('aria-describedby');
  });

  it('is described by the line the form names, so that line is read when focus comes back', () => {
    render(
      <>
        <PickRecordButton
          source="content"
          label={LABEL}
          describedBy="what-the-pick-did"
          onPick={vi.fn()}
        />
        <p id="what-the-pick-did">Filled from a live piece: link.</p>
      </>
    );
    expect(pickButton()).toHaveAttribute('aria-describedby', 'what-the-pick-did');
    expect(pickButton()).toHaveAccessibleDescription('Filled from a live piece: link.');
    // The name is still the label alone.
    expect(pickButton()).toHaveAccessibleName(LABEL);
  });

  it('can be switched off', () => {
    render(<PickRecordButton source="content" label={LABEL} onPick={vi.fn()} disabled />);
    expect(pickButton()).toBeDisabled();
  });

  it('shows a longer word when the form gives one, and is still named by its label', () => {
    render(<PickRecordButton source="content" label={LABEL} word={LABEL} onPick={vi.fn()} />);
    expect(pickButton()).toHaveTextContent(LABEL);
    expect(pickButton()).toHaveAccessibleName(LABEL);
  });

  it('while the form is busy with the last pick: keeps its focus, says it cannot be used, and opens nothing', async () => {
    const example = (busy) => (
      <PickRecordButton source="content" label={LABEL} busy={busy} onPick={vi.fn()} />
    );
    const { rerender } = render(example(true));
    const button = pickButton();
    // Not switched off: a switched-off button cannot hold the focus a
    // closing dialog hands back, and its description would go unread.
    expect(button).not.toBeDisabled();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    button.focus();
    expect(button).toHaveFocus();
    fireEvent.click(button);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(loadRecords).not.toHaveBeenCalled();

    // Once the form is done, the same button opens the list again.
    rerender(example(false));
    expect(button).not.toHaveAttribute('aria-disabled');
    fireEvent.click(button);
    expect(await screen.findByRole('dialog', { name: LABEL })).toBeInTheDocument();
  });
});

describe('a pick', () => {
  it('opens a dialog headed by the button’s name, listing the source it was given', async () => {
    await openPicker();
    expect(loadRecords).toHaveBeenCalledWith('content', { q: '', technology: '', limit: 50 });
    expect(dialog().getByRole('heading', { name: LABEL })).toBeInTheDocument();
    expect(await row('Example Piece')).toBeInTheDocument();
    // The list is named for a screen reader after what it holds.
    expect(dialog().getByRole('group', { name: 'Live pieces' })).toBeInTheDocument();
  });

  it('hands back the row that was pressed, closes the dialog and returns focus to the button', async () => {
    const { button, onPick } = await openPicker();
    fireEvent.click(await row('Example Piece'));
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith(WITH_LINK, 'content');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(button).toHaveFocus());
  });

  it('reads the list afresh each time the dialog is opened', async () => {
    const { button } = await openPicker();
    fireEvent.click(await row('Example Piece'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    fireEvent.click(button);
    expect(await row('Example Piece')).toBeInTheDocument();
    expect(loadRecords).toHaveBeenCalledTimes(2);
  });

  it('returns focus to the button when the dialog is closed by Escape or by its close button', async () => {
    const { button, onPick } = await openPicker();
    await row('Example Piece');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(button).toHaveFocus());

    fireEvent.click(button);
    await row('Example Piece');
    fireEvent.click(dialog().getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(button).toHaveFocus());
    expect(onPick).not.toHaveBeenCalled();
  });
});

describe('a link field (needsLink)', () => {
  it('shows a row with no link as one that cannot be picked, and says why', async () => {
    const { onPick } = await openPicker();
    const without = await row('Piece Without A Link');
    // Marked, not switched off: the keyboard still reaches it and the reason is read.
    expect(without).toHaveAttribute('aria-disabled', 'true');
    expect(without).not.toBeDisabled();
    expect(without).toHaveAccessibleName(/without a link$/);
    fireEvent.click(without);
    expect(onPick).not.toHaveBeenCalled();
    // The dialog stays open, so another row can be picked.
    expect(screen.getByRole('dialog', { name: LABEL })).toBeInTheDocument();
  });

  it('treats a link that is not a whole web address as no link', async () => {
    const { onPick } = await openPicker();
    const sitePath = await row('Piece With A Site Path');
    expect(sitePath).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(sitePath);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('says how many rows can be picked and how many have no link, where a screen reader is told', async () => {
    await openPicker();
    await row('Example Piece');
    expect(dialog().getByRole('status')).toHaveTextContent('1 available · 2 without a link');
  });

  it('leaves a row with a link as it was', async () => {
    await openPicker();
    const withLink = await row('Example Piece');
    expect(withLink).not.toHaveAttribute('aria-disabled');
    expect(withLink).not.toHaveAccessibleName(/without a link/);
  });
});

describe('a field that is not a link', () => {
  it('lets any row be picked, with or without a link', async () => {
    const { onPick } = await openPicker({ needsLink: false });
    const without = await row('Piece Without A Link');
    expect(without).not.toHaveAttribute('aria-disabled');
    fireEvent.click(without);
    expect(onPick).toHaveBeenCalledWith(NO_LINK, 'content');
  });
});

describe('a list that cannot be read', () => {
  it('says so in the dialog, reads again on Try again, and still closes with focus on the button', async () => {
    loadRecords.mockRejectedValue(new Error('the service is not there yet'));
    const { button, onPick } = await openPicker();
    const alert = await dialog().findByRole('alert');
    expect(alert).toHaveTextContent('Could not read the list: the service is not there yet');
    expect(dialog().queryByRole('listitem')).not.toBeInTheDocument();

    fireEvent.click(within(alert).getByRole('button', { name: /Try again/ }));
    await waitFor(() => expect(loadRecords).toHaveBeenCalledTimes(2));
    expect(await dialog().findByRole('alert')).toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(button).toHaveFocus());
    expect(onPick).not.toHaveBeenCalled();
  });
});

describe('inside a form', () => {
  /** A form with one field, the Pick button and a Save button, as a Page would have. */
  function renderInForm(children) {
    const onSubmit = vi.fn((event) => event.preventDefault());
    render(
      <form aria-label="A form" onSubmit={onSubmit}>
        <input aria-label="A field" defaultValue="" />
        {children}
        <button type="submit">Save</button>
      </form>
    );
    return onSubmit;
  }

  it('does not send the form when the button is pressed', async () => {
    const onSubmit = renderInForm(
      <PickRecordButton source="content" label={LABEL} needsLink onPick={vi.fn()} />
    );
    fireEvent.click(pickButton());
    await screen.findByRole('dialog', { name: LABEL });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('draws the dialog outside the form, so Enter in its search box has no form to send', async () => {
    const onSubmit = renderInForm(
      <PickRecordButton source="content" label={LABEL} needsLink onPick={vi.fn()} />
    );
    fireEvent.click(pickButton());
    await row('Example Piece');
    const search = dialog().getByRole('searchbox', { name: 'Search titles' });
    // A browser sends a form on Enter only from a field that belongs to one.
    expect(search.form).toBeNull();
    expect(screen.getByRole('dialog').closest('form')).toBeNull();
    fireEvent.keyDown(search, { key: 'Enter', code: 'Enter' });
    fireEvent.keyPress(search, { key: 'Enter', code: 'Enter', charCode: 13 });
    fireEvent.keyUp(search, { key: 'Enter', code: 'Enter' });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('does not send the form when a row, a row that cannot be picked, or the close button is pressed', async () => {
    const onPick = vi.fn();
    const onSubmit = renderInForm(
      <PickRecordButton source="content" label={LABEL} needsLink onPick={onPick} />
    );
    const button = pickButton();
    fireEvent.click(button);
    fireEvent.click(await row('Piece Without A Link'));
    // Every button in the dialog belongs to no form.
    for (const each of dialog().getAllByRole('button')) expect(each.form).toBeNull();
    fireEvent.click(dialog().getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(button);
    fireEvent.click(await row('Example Piece'));
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('does not send the form when Try again is pressed after a failed read', async () => {
    loadRecords.mockRejectedValue(new Error('the service is not there yet'));
    const onSubmit = renderInForm(
      <PickRecordButton source="content" label={LABEL} needsLink onPick={vi.fn()} />
    );
    fireEvent.click(pickButton());
    const alert = await dialog().findByRole('alert');
    fireEvent.click(within(alert).getByRole('button', { name: /Try again/ }));
    await waitFor(() => expect(loadRecords).toHaveBeenCalledTimes(2));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  describe('a form of the dialog’s own', () => {
    const innerForm = (onSubmit) => (
      <form aria-label="Inside the dialog" onSubmit={onSubmit}>
        <input aria-label="A title" defaultValue="Example" />
        <button type="submit">Go</button>
      </form>
    );

    it('the reason this matters: React hands a submit up through a portal to the form around it', () => {
      // No PickDialogButton here: a form drawn at the end of the page from
      // inside another form, which is what a dialog is. This is the fault
      // the next test shows the button does not have.
      const outer = vi.fn((event) => event.preventDefault());
      const inner = vi.fn((event) => event.preventDefault());
      render(
        <form aria-label="A form" onSubmit={outer}>
          {createPortal(innerForm(inner), document.body)}
        </form>
      );
      fireEvent.click(screen.getByRole('button', { name: 'Go' }));
      expect(inner).toHaveBeenCalledTimes(1);
      expect(outer).toHaveBeenCalledTimes(1);
    });

    it('keeps its submit to itself, by its button and by Enter, and never sends the form around the Pick button', async () => {
      const inner = vi.fn((event) => event.preventDefault());
      const onSubmit = renderInForm(
        <PickDialogButton label="Pick an example">{() => innerForm(inner)}</PickDialogButton>
      );
      fireEvent.click(screen.getByRole('button', { name: 'Pick an example' }));
      const opened = within(await screen.findByRole('dialog', { name: 'Pick an example' }));
      fireEvent.click(opened.getByRole('button', { name: 'Go' }));
      expect(inner).toHaveBeenCalledTimes(1);
      // What a browser does for Enter in a field of that inner form.
      fireEvent.submit(opened.getByRole('form', { name: 'Inside the dialog' }));
      expect(inner).toHaveBeenCalledTimes(2);
      expect(onSubmit).not.toHaveBeenCalled();
    });

    it('cancels the submit of an inner form that has no handler of its own, so the page is never reloaded', async () => {
      // A form that forgets to cancel its submit makes the browser load the
      // page again, which would throw away the unsaved form around the button.
      const onSubmit = renderInForm(
        <PickDialogButton label="Pick an example">{() => innerForm(undefined)}</PickDialogButton>
      );
      fireEvent.click(screen.getByRole('button', { name: 'Pick an example' }));
      const opened = within(await screen.findByRole('dialog', { name: 'Pick an example' }));
      const form = opened.getByRole('form', { name: 'Inside the dialog' });
      const submit = createEvent.submit(form);
      fireEvent(form, submit);
      expect(submit.defaultPrevented).toBe(true);
      expect(onSubmit).not.toHaveBeenCalled();
      // The same by its own button.
      const seen = [];
      const watch = (event) => seen.push(event.defaultPrevented);
      // Listened for on <body>, where the dialog is drawn and where React has
      // already handled the event by the time this listener, added later, runs.
      document.body.addEventListener('submit', watch);
      fireEvent.click(opened.getByRole('button', { name: 'Go' }));
      document.body.removeEventListener('submit', watch);
      expect(seen).toEqual([true]);
      expect(onSubmit).not.toHaveBeenCalled();
    });

    it('still runs the inner form’s own handler before the submit is stopped', async () => {
      const inner = vi.fn();
      renderInForm(
        <PickDialogButton label="Pick an example">{() => innerForm(inner)}</PickDialogButton>
      );
      fireEvent.click(screen.getByRole('button', { name: 'Pick an example' }));
      const opened = within(await screen.findByRole('dialog', { name: 'Pick an example' }));
      const form = opened.getByRole('form', { name: 'Inside the dialog' });
      const submit = createEvent.submit(form);
      fireEvent(form, submit);
      expect(inner).toHaveBeenCalledTimes(1);
      expect(submit.defaultPrevented).toBe(true);
    });
  });
});

describe('a further rule of the form’s own (blockedReason)', () => {
  const OTHER = {
    id: 'piece-4',
    title: 'Another Example Piece',
    date: '2026-09-03',
    url: 'https://example.com/another-piece',
    technology: '',
  };
  // The form's rule here: one address is already in use.
  const alreadyUsed = (picked) => (picked.url === WITH_LINK.url ? 'already posted' : '');

  beforeEach(() => {
    loadRecords.mockResolvedValue(answer([WITH_LINK, NO_LINK, OTHER]));
  });

  it('marks a row the form refuses with the form’s words, beside the rows with no link', async () => {
    const { onPick } = await openPicker({ blockedReason: alreadyUsed });
    const used = await row('Example Piece');
    expect(used).toHaveAttribute('aria-disabled', 'true');
    expect(used).toHaveAccessibleName(/already posted$/);
    fireEvent.click(used);
    expect(onPick).not.toHaveBeenCalled();
    expect(await row('Piece Without A Link')).toHaveAccessibleName(/without a link$/);
    expect(dialog().getByRole('status')).toHaveTextContent(
      '1 available · 1 already posted · 1 without a link'
    );
    fireEvent.click(await row('Another Example Piece'));
    expect(onPick).toHaveBeenCalledWith(OTHER, 'content');
  });

  it('asks the form’s rule only about rows that have a link', async () => {
    const rule = vi.fn(() => '');
    await openPicker({ blockedReason: rule });
    await row('Example Piece');
    const asked = new Set(rule.mock.calls.map(([picked]) => picked.id));
    expect([...asked].sort()).toEqual(['piece-1', 'piece-4']);
  });

  it('applies the form’s rule on its own for a field that is not a link', async () => {
    const { onPick } = await openPicker({ needsLink: false, blockedReason: alreadyUsed });
    expect(await row('Example Piece')).toHaveAttribute('aria-disabled', 'true');
    const without = await row('Piece Without A Link');
    expect(without).not.toHaveAttribute('aria-disabled');
    fireEvent.click(without);
    expect(onPick).toHaveBeenCalledWith(NO_LINK, 'content');
  });

  it('follows the rule when the form changes it while the dialog is open', async () => {
    // As when the list the form checks against arrives after the dialog opened.
    function Harness() {
      const [checking, setChecking] = React.useState(true);
      return (
        <>
          <PickRecordButton
            source="content"
            label={LABEL}
            needsLink
            blockedReason={() => (checking ? 'not checked yet' : '')}
            onPick={vi.fn()}
          />
          <button type="button" data-testid="landed" onClick={() => setChecking(false)}>
            landed
          </button>
        </>
      );
    }
    render(<Harness />);
    fireEvent.click(pickButton());
    expect(await row('Example Piece')).toHaveAccessibleName(/not checked yet$/);
    fireEvent.click(screen.getByTestId('landed'));
    await waitFor(async () =>
      expect(await row('Example Piece')).not.toHaveAttribute('aria-disabled')
    );
  });
});

describe('a form that fills more than a link (fields, detailField)', () => {
  const SUMMARY = 'What the example piece is about.';
  const WITH_SUMMARY = { ...WITH_LINK, summary: SUMMARY };

  it('asks for nothing extra when the form names no field, as every form did before', async () => {
    await openPicker();
    await row('Example Piece');
    expect(Object.keys(loadRecords.mock.calls[0][1])).toEqual(['q', 'technology', 'limit']);
    expect(dialog().getByRole('searchbox', { name: 'Search titles' })).toBeInTheDocument();
  });

  it('asks for the fields the form names, and hands back the row with them', async () => {
    loadRecords.mockResolvedValue(answer([WITH_SUMMARY]));
    const { onPick } = await openPicker({ fields: ['summary'] });
    expect(loadRecords).toHaveBeenCalledWith('content', {
      q: '',
      technology: '',
      limit: 50,
      fields: ['summary'],
    });
    fireEvent.click(await row('Example Piece'));
    expect(onPick).toHaveBeenCalledWith(WITH_SUMMARY, 'content');
  });

  it('shows the field the form names on each row, and says the search looks there too', async () => {
    loadRecords.mockResolvedValue(answer([WITH_SUMMARY]));
    await openPicker({ detailField: 'summary' });
    await row('Example Piece');
    expect(dialog().getByText(SUMMARY)).toBeInTheDocument();
    expect(
      dialog().getByRole('searchbox', { name: 'Search titles and summaries' })
    ).toBeInTheDocument();
  });

  it('asks each of several sources only for the fields that source has', async () => {
    await openPicker({
      source: undefined,
      sources: ['content', 'certifications'],
      fields: ['summary', 'examCode'],
    });
    await row('Example Piece');
    expect(loadRecords.mock.calls[0]).toEqual([
      'content',
      { q: '', technology: '', limit: 50, fields: ['summary'] },
    ]);
    fireEvent.change(dialog().getByRole('combobox', { name: 'From' }), {
      target: { value: 'certifications' },
    });
    await waitFor(() =>
      expect(loadRecords).toHaveBeenLastCalledWith('certifications', {
        q: '',
        technology: '',
        limit: 50,
        fields: ['examCode'],
      })
    );
  });
});

describe('PickDialogButton', () => {
  it('puts the line a form names on its button as the description, and none when it names none', () => {
    render(
      <>
        <PickDialogButton label="Pick an example" describedBy="a-note">
          {() => <p>Something</p>}
        </PickDialogButton>
        <PickDialogButton label="Pick another example">{() => <p>Something</p>}</PickDialogButton>
        <p id="a-note">What the last pick did.</p>
      </>
    );
    expect(screen.getByRole('button', { name: 'Pick an example' })).toHaveAccessibleDescription(
      'What the last pick did.'
    );
    expect(screen.getByRole('button', { name: 'Pick another example' })).not.toHaveAttribute(
      'aria-describedby'
    );
  });

  it('gives what it shows a way to close the dialog, and returns focus to the button', async () => {
    render(
      <PickDialogButton label="Pick an example" description="One line about it.">
        {(close) => (
          <button type="button" onClick={close}>
            Use this one
          </button>
        )}
      </PickDialogButton>
    );
    const button = screen.getByRole('button', { name: 'Pick an example' });
    fireEvent.click(button);
    const opened = within(await screen.findByRole('dialog', { name: 'Pick an example' }));
    expect(opened.getByText('One line about it.')).toBeInTheDocument();
    fireEvent.click(opened.getByRole('button', { name: 'Use this one' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(button).toHaveFocus());
  });

  it('keeps the dialog inside a phone’s screen: never wider than it, scrolling inside itself', async () => {
    render(<PickDialogButton label="Pick an example">{() => <p>Something</p>}</PickDialogButton>);
    fireEvent.click(screen.getByRole('button', { name: 'Pick an example' }));
    const opened = await screen.findByRole('dialog', { name: 'Pick an example' });
    // The classes that do it; a browser test would measure the result.
    expect(opened).toHaveClass('w-[calc(100%-2rem)]', 'min-w-0', 'max-h-[90vh]', 'overflow-y-auto');
  });

  it('caps the dialog at 36rem on a wider screen, not at the width this site gives `max-w-2xl`', async () => {
    render(<PickDialogButton label="Pick an example">{() => <p>Something</p>}</PickDialogButton>);
    fireEvent.click(screen.getByRole('button', { name: 'Pick an example' }));
    const opened = await screen.findByRole('dialog', { name: 'Pick an example' });
    expect(opened).toHaveClass('sm:max-w-xl');
    // In this site's theme `max-w-2xl` is 1400px (index.css), a whole desktop screen.
    expect(opened).not.toHaveClass('sm:max-w-2xl');
  });

  it('shows the word it is given in place of "Pick", and is named by its label', () => {
    render(
      <PickDialogButton label="Attach from Pages" word="Attach from Pages">
        {() => <p>Something</p>}
      </PickDialogButton>
    );
    const button = screen.getByRole('button', { name: 'Attach from Pages' });
    expect(button).toHaveTextContent('Attach from Pages');
    expect(button.textContent.trim().split(/\s+/).length).toBeLessThanOrEqual(3);
  });

  it('cannot be closed while it is locked, except by what it shows, and can again once unlocked', async () => {
    const example = (locked) => (
      <PickDialogButton label="Pick an example" locked={locked}>
        {(close) => (
          <button type="button" onClick={close}>
            Done
          </button>
        )}
      </PickDialogButton>
    );
    const { rerender } = render(example(false));
    const button = screen.getByRole('button', { name: 'Pick an example' });
    const opened = () => screen.queryByRole('dialog', { name: 'Pick an example' });
    const pressEscape = () => fireEvent.keyDown(opened(), { key: 'Escape' });

    // Locked while open: Escape and the close button do nothing.
    fireEvent.click(button);
    rerender(example(true));
    pressEscape();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(opened()).toBeInTheDocument();

    // What the dialog shows can still close it: that is how a finished request does.
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(opened()).not.toBeInTheDocument());

    // A lock never stops the dialog opening, and once it is lifted Escape closes it.
    fireEvent.click(button);
    expect(opened()).toBeInTheDocument();
    rerender(example(false));
    pressEscape();
    await waitFor(() => expect(opened()).not.toBeInTheDocument());
    await waitFor(() => expect(button).toHaveFocus());
  });
});

describe('several sources', () => {
  const TALK = {
    id: 'event-1',
    title: 'Example Talk',
    date: '2026-07-01',
    url: 'https://example.com/example-talk',
    technology: 'Example Cloud',
    technologies: ['Example Cloud'],
  };

  beforeEach(() => {
    loadRecords.mockImplementation((source) =>
      Promise.resolve(
        source === 'speaking'
          ? { rows: [TALK], total: 1, technologies: ['Example Cloud'] }
          : answer([WITH_LINK, NO_LINK])
      )
    );
  });

  /** Open a picker that offers talks, then live pieces. */
  const openSeveral = (props = {}) =>
    openPicker({ source: undefined, sources: ['speaking', 'content'], ...props });
  const from = () => dialog().getByRole('combobox', { name: 'From' });

  it('offers them in a "From" pull-down by their own labels, and starts on the first', async () => {
    await openSeveral();
    expect(
      within(from())
        .getAllByRole('option')
        .map((option) => option.textContent)
    ).toEqual(['Talks', 'Live pieces']);
    expect(from()).toHaveValue('speaking');
    expect(await row('Example Talk')).toBeInTheDocument();
    expect(loadRecords).toHaveBeenCalledWith('speaking', { q: '', technology: '', limit: 50 });
    expect(dialog().getByRole('group', { name: 'Talks' })).toBeInTheDocument();
  });

  it('lists the other source when it is chosen, starting from an empty search', async () => {
    await openSeveral();
    await row('Example Talk');
    fireEvent.change(dialog().getByRole('searchbox', { name: 'Search titles' }), {
      target: { value: 'example' },
    });
    fireEvent.change(from(), { target: { value: 'content' } });
    expect(await row('Example Piece')).toBeInTheDocument();
    expect(dialog().queryByRole('button', { name: /^Example Talk/ })).not.toBeInTheDocument();
    expect(dialog().getByRole('searchbox', { name: 'Search titles' })).toHaveValue('');
    expect(loadRecords).toHaveBeenLastCalledWith('content', { q: '', technology: '', limit: 50 });
    expect(dialog().getByRole('group', { name: 'Live pieces' })).toBeInTheDocument();
  });

  it('tells the form which source the picked row came from', async () => {
    const { onPick } = await openSeveral();
    fireEvent.change(from(), { target: { value: 'content' } });
    fireEvent.click(await row('Example Piece'));
    expect(onPick).toHaveBeenCalledWith(WITH_LINK, 'content');
  });

  it('applies the link rule and the rule of the form in every source', async () => {
    await openSeveral({
      blockedReason: (picked) => (picked.id === 'event-1' ? 'already added' : ''),
    });
    expect(await row('Example Talk')).toHaveAccessibleName(/already added$/);
    fireEvent.change(from(), { target: { value: 'content' } });
    expect(await row('Piece Without A Link')).toHaveAccessibleName(/without a link$/);
  });

  it('starts again on the first source each time the dialog is opened', async () => {
    const { button } = await openSeveral();
    fireEvent.change(from(), { target: { value: 'content' } });
    fireEvent.click(await row('Example Piece'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    fireEvent.click(button);
    expect(await row('Example Talk')).toBeInTheDocument();
    expect(from()).toHaveValue('speaking');
  });

  it('shows no pull-down for a single source', async () => {
    await openPicker();
    await row('Example Piece');
    expect(dialog().queryByRole('combobox', { name: 'From' })).not.toBeInTheDocument();
  });

  it('starts the technology filter on the preferred technology when the source names it', async () => {
    await openSeveral({ preferredTechnology: 'Example Cloud' });
    await waitFor(() =>
      expect(loadRecords).toHaveBeenLastCalledWith('speaking', {
        q: '',
        technology: 'Example Cloud',
        limit: 50,
      })
    );
    expect(dialog().getByRole('combobox', { name: 'Technology' })).toHaveValue('Example Cloud');
  });

  it('takes several preferred technologies and works the start out again when another source is chosen (#1985)', async () => {
    // Talks name the second of the form's two; live pieces name the first.
    loadRecords.mockImplementation((source) =>
      Promise.resolve(
        source === 'speaking'
          ? { rows: [TALK], total: 1, technologies: ['Example Cloud'] }
          : { ...answer([WITH_LINK, NO_LINK]), technologies: ['Another Vendor', 'Example Cloud'] }
      )
    );
    await openSeveral({ preferredTechnology: ['Another Vendor', 'Example Cloud'] });
    const technology = () => dialog().getByRole('combobox', { name: 'Technology' });
    await waitFor(() => expect(technology()).toHaveValue('Example Cloud'));
    fireEvent.change(from(), { target: { value: 'content' } });
    await waitFor(() =>
      expect(loadRecords).toHaveBeenLastCalledWith('content', {
        q: '',
        technology: 'Another Vendor',
        limit: 50,
      })
    );
    expect(technology()).toHaveValue('Another Vendor');
  });
});

describe('PickRow', () => {
  it('draws the input and then the button in one row, and lets the input shrink to make room', () => {
    render(
      <PickRow action={<button type="button">Pick</button>}>
        <input aria-label="A field" />
      </PickRow>
    );
    const field = screen.getByRole('textbox', { name: 'A field' });
    const row = field.parentElement;
    expect(row).toHaveClass('flex', '[&>*]:min-w-0');
    expect([...row.children]).toEqual([field, screen.getByRole('button', { name: 'Pick' })]);
  });

  it('is the input alone, with nothing around it, for a field that has no button', () => {
    const { container } = render(
      <PickRow>
        <input aria-label="A field" />
      </PickRow>
    );
    expect(container.firstElementChild).toBe(screen.getByRole('textbox', { name: 'A field' }));
  });

  it('gives the button its own width and the input’s height', () => {
    render(
      <PickRow action={<PickRecordButton source="content" label={LABEL} onPick={vi.fn()} />}>
        <input aria-label="A field" />
      </PickRow>
    );
    // It does not shrink, and it stretches to the row's height.
    expect(pickButton()).toHaveClass('shrink-0', 'self-stretch', 'h-auto');
  });
});
