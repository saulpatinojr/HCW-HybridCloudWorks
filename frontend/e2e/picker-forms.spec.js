import { test, expect } from './fixtures/entra.js';

/**
 * The Pick buttons of three forms (#1984): the newsletter's "Add a block",
 * the Listen & Learn book dialog, and the new-interview form.
 *
 * The first two are dialogs that hold a form and open a second dialog over
 * themselves: a list of records, or the Image Gallery. The unit tests show
 * the second dialog is drawn outside the form. Only a real browser shows
 * what a person meets: that Enter in the gallery's search box sends nothing,
 * that Escape and a press outside close the dialog on top and leave the one
 * under it open with what was typed, and that focus comes back to the Pick
 * button.
 *
 * The interview form is a page, not a dialog. Its Pick button lists stored
 * recordings and then reads the one picked, so the browser test is about
 * that second step: the transcript arrives in the box, a transcript the
 * owner pasted is kept on a later pick, and focus is on the button again
 * while and after the recording is read.
 *
 * Signed in through the credential-free identity in fixtures/entra.js, with
 * the API answered at the network boundary. Every title here is made up.
 *
 * Each test names, in a comment, the change to the product that makes it
 * fail.
 */

const ISSUE = 'issue-2026-09-14';
const ISSUE_DETAIL = {
  ok: true,
  issue: {
    id: ISSUE,
    status: 'draft',
    subject: 'Example issue',
    customNote: '',
    itemCount: 1,
    intro: 'An example introduction.',
    introError: null,
    sections: [
      {
        id: 'articles',
        title: 'New',
        items: [{ title: 'Example stored item', url: 'https://example.com/stored' }],
      },
    ],
    etag: 'e1',
  },
  preview: { subject: 'Example issue', html: '<p>Example email body</p>', text: 'Example' },
  readyToSend: true,
  sendingEnabled: true,
  missingSettings: [],
  sendPlan: { sendNow: false, scheduledAt: '2026-09-15T14:00:00.000Z' },
};

const PIECES = {
  rows: [
    {
      id: 'piece-1',
      title: 'Example piece one',
      date: '2026-08-14',
      url: 'https://example.com/pieces/one',
      technology: 'Azure',
      summary: 'What the first example piece is about.',
    },
    {
      id: 'piece-2',
      title: 'Example piece two',
      date: '2026-09-01',
      url: 'http://example.com/pieces/two',
      technology: '',
      summary: '',
    },
  ],
  total: 2,
  technologies: ['Azure'],
};

const IMAGES = {
  items: [
    {
      id: 'image-1',
      title: 'Example cover one',
      imageUrl: '/api/public/media/covers/example-cover-one.svg',
      provider: 'azure',
      source: 'upload',
    },
  ],
};

/** Two stored recordings as the picker lists them: a title and a day, no link, no technology. */
const RECORDINGS = {
  rows: [
    { id: 'rec-1', title: 'Example recording one', date: '2026-11-20', url: null, technology: '' },
    { id: 'rec-2', title: 'Example recording two', date: '2026-11-21', url: null, technology: '' },
  ],
  total: 2,
  technologies: [],
};

const TRANSCRIPT_ONE =
  'Speaker 1: Why did the example team start there?\nSpeaker 2: Because every example needed it first.';
const TRANSCRIPT_TWO = 'Speaker 1: And what came next in the example?';

/** One stored recording as the Recording Hub's own route answers it. */
const recording = (id, title, transcript) => ({
  success: true,
  item: { id, title, date: '2026-11-20', transcript },
});

const PICTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#71717a"/></svg>';

/**
 * Answer the gallery's picture, and keep a list of what the page asked the
 * records route for, of each single recording it read, and of every request
 * that would change something.
 */
async function watch(page) {
  const seen = { records: [], recordings: [], writes: [] };
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/cms/records/')) seen.records.push(url.pathname + url.search);
    if (url.pathname.startsWith('/api/cms/recordings/')) {
      seen.recordings.push(url.pathname + url.search);
    }
    if (request.method() !== 'GET' && url.pathname.startsWith('/api/cms/')) {
      seen.writes.push(`${request.method()} ${url.pathname}`);
    }
  });
  await page.route('**/api/public/media/covers/*.svg', (route) =>
    route.fulfill({ status: 200, contentType: 'image/svg+xml', body: PICTURE })
  );
  return seen;
}

/**
 * A dialog that has another one open over it is hidden from a screen reader
 * until the one on top closes, so it is looked for as hidden.
 */
const under = (page, name) => page.getByRole('dialog', { name, includeHidden: true });

/**
 * Wait until a dialog has stopped moving. A dialog slides and grows into
 * place for a fifth of a second, and on a phone it passes over the corner of
 * the screen on the way, so a press "outside" made too early lands on the
 * dialog itself and closes nothing.
 */
const settled = (dialog) =>
  dialog.evaluate((node) =>
    Promise.all(node.getAnimations().map((moving) => moving.finished)).then(() => true)
  );

/**
 * Press where no dialog is: the top left corner of the screen, on the dimmed
 * page, once the dialog on top has settled. A tap on a phone and a click on
 * a desktop, as a person would.
 */
async function pressOutside(page, dialog, hasTouch) {
  await settled(dialog);
  if (hasTouch) await page.touchscreen.tap(4, 4);
  else await page.mouse.click(4, 4);
}

test('newsletter block: the gallery and the list open over the dialog, and neither closes it or sends it', async ({
  page,
  identity,
  hasTouch,
}) => {
  const seen = await watch(page);
  identity.answerApi('cms/calendar-alerts', { alerts: [], today: '2026-10-27' });
  identity.answerApi('cms/newsletters', {
    ok: true,
    issues: [{ id: ISSUE, status: 'draft', etag: 'e1' }],
  });
  identity.answerApi(`cms/newsletters/${ISSUE}`, ISSUE_DETAIL);
  identity.answerApi('cms/records/content', PIECES);
  identity.answerApi('cms/images', IMAGES);
  await identity.signIn('/admin/newsletter-hub');

  await page.getByRole('button', { name: 'Add a block' }).click();
  const block = page.getByRole('dialog', { name: 'Add a block' });
  const title = block.getByRole('textbox', { name: 'Title' });
  const link = block.getByRole('textbox', { name: 'Link' });
  const pickImage = block.getByRole('button', { name: 'Pick an image' });
  const pickPiece = block.getByRole('button', { name: 'Pick a live piece' });
  // A block that is ready to be used, so a stray submit would add it and close the dialog.
  await title.fill('My own title');
  await link.fill('https://example.com/a-block');

  // Fails if: the gallery is drawn inside the form again (an embedded
  // ImageGalleryPicker in ManualBlockDialog.jsx). Enter in its search box
  // then sends the form, which adds the block and closes this dialog.
  await pickImage.click();
  const gallery = page.getByRole('dialog', { name: 'Pick an image' });
  await expect(gallery.getByRole('button', { name: /Use image/ })).toBeVisible();
  const search = gallery.getByRole('textbox', { name: 'Search the image gallery' });
  await search.fill('example');
  await search.press('Enter');
  await expect(gallery).toBeVisible();
  await expect(under(page, 'Add a block')).toHaveCount(1);

  // Fails if: Escape reaches the dialog underneath as well (the two dialogs
  // stop being stacked layers), or PickDialogButton stops returning focus.
  await page.keyboard.press('Escape');
  await expect(gallery).toHaveCount(0);
  await expect(block).toBeVisible();
  await expect(title).toHaveValue('My own title');
  await expect(pickImage).toBeFocused();

  // Fails if: a press outside the dialog on top also closes the one under it.
  await pickImage.click();
  await expect(gallery.getByRole('button', { name: /Use image/ })).toBeVisible();
  await pressOutside(page, gallery, hasTouch);
  await expect(gallery).toHaveCount(0);
  await expect(block).toBeVisible();
  await expect(title).toHaveValue('My own title');
  await expect(link).toHaveValue('https://example.com/a-block');

  // The list of live pieces. Fails if: the summary is no longer asked for,
  // a piece with an http:// link can be picked, a pick replaces the typed
  // title, or the line under Link stops saying what was filled.
  await pickPiece.click();
  const pieces = page.getByRole('dialog', { name: 'Pick a live piece' });
  await expect(
    pieces.getByRole('searchbox', { name: 'Search titles and summaries' })
  ).toBeVisible();
  await expect(pieces.getByRole('status')).toHaveText('1 available · 1 without an https link');
  await expect(pieces.getByRole('button', { name: /^Example piece two/ })).toHaveAttribute(
    'aria-disabled',
    'true'
  );
  await pieces.getByRole('searchbox').press('Enter');
  await expect(pieces).toBeVisible();
  await expect(under(page, 'Add a block')).toHaveCount(1);
  await pieces.getByRole('button', { name: /^Example piece one/ }).click();
  await expect(pieces).toHaveCount(0);
  await expect(pickPiece).toBeFocused();
  await expect(link).toHaveValue('https://example.com/pieces/one');
  await expect(title).toHaveValue('My own title');
  await expect(block.getByRole('textbox', { name: 'Summary (optional)' })).toHaveValue(
    'What the first example piece is about.'
  );
  await expect(block.getByRole('status')).toHaveText(
    'Filled from a live piece: link, summary. Left as you had it: title. Label: Azure.'
  );

  expect(seen.records).toEqual(['/api/cms/records/content?limit=50&fields=summary']);
  // Nothing was saved along the way: the block is still only in this dialog.
  expect(seen.writes).toEqual([]);
});

test('book dialog: the cover gallery opens over the dialog, and neither closes it nor saves the book', async ({
  page,
  identity,
  hasTouch,
}) => {
  const seen = await watch(page);
  identity.answerApi('cms/calendar-alerts', { alerts: [], today: '2026-10-27' });
  identity.answerApi('cms/images', IMAGES);
  await identity.signIn('/admin/listen-and-learn');

  await page.getByRole('button', { name: 'New book or course' }).first().click();
  const book = page.getByRole('dialog', { name: 'New book or course' });
  const title = book.getByRole('textbox', { name: 'Title' });
  const pickCover = book.getByRole('button', { name: 'Pick a cover' });
  // A book that is ready to be saved, so a stray submit would create it.
  await title.fill('Example Book');

  // Fails if: the gallery is drawn inside the form again (an embedded
  // ImageGalleryPicker in BookDialog.jsx). Enter in its search box then
  // sends the form, and the book is created (a POST to cms/listen-and-learn).
  await pickCover.click();
  const gallery = page.getByRole('dialog', { name: 'Pick a cover' });
  await expect(gallery.getByRole('button', { name: /Use image/ })).toBeVisible();
  const search = gallery.getByRole('textbox', { name: 'Search the image gallery' });
  await search.fill('example');
  await search.press('Enter');
  await expect(gallery).toBeVisible();
  await expect(under(page, 'New book or course')).toHaveCount(1);
  expect(seen.writes).toEqual([]);

  // Fails if: Escape reaches the dialog underneath as well.
  await page.keyboard.press('Escape');
  await expect(gallery).toHaveCount(0);
  await expect(book).toBeVisible();
  await expect(title).toHaveValue('Example Book');
  await expect(pickCover).toBeFocused();

  // Fails if: a press outside the dialog on top also closes the one under it.
  await pickCover.click();
  await expect(gallery.getByRole('button', { name: /Use image/ })).toBeVisible();
  await pressOutside(page, gallery, hasTouch);
  await expect(gallery).toHaveCount(0);
  await expect(book).toBeVisible();
  await expect(title).toHaveValue('Example Book');

  // Fails if: choosing a cover saves the book, or focus is lost when the
  // gallery closes.
  await pickCover.click();
  await gallery.getByRole('button', { name: /Use image/ }).click();
  await expect(gallery).toHaveCount(0);
  await expect(pickCover).toBeFocused();
  await expect(book.getByRole('button', { name: /Remove cover/ })).toBeVisible();
  expect(seen.writes).toEqual([]);
});

test('interview form: a picked recording fills the transcript, and a pasted transcript is kept on a second pick', async ({
  page,
  identity,
  hasTouch,
}) => {
  const seen = await watch(page);
  identity.answerApi('cms/calendar-alerts', { alerts: [], today: '2026-10-27' });
  identity.answerApi('cms/records/recordings', RECORDINGS);
  identity.answerApi(
    'cms/recordings/rec-1',
    recording('rec-1', 'Example recording one', TRANSCRIPT_ONE)
  );
  identity.answerApi(
    'cms/recordings/rec-2',
    recording('rec-2', 'Example recording two', TRANSCRIPT_TWO)
  );
  await identity.signIn('/admin/interviews/new');
  await expect(page.getByRole('heading', { name: 'New interview', exact: true })).toBeVisible();

  const source = page.getByRole('group', { name: 'Where the interview comes from' });
  const title = page.getByRole('textbox', { name: 'Title', exact: true });
  const transcript = source.getByRole('textbox', { name: 'Transcript' });
  const pick = source.getByRole('button', { name: 'Pick a recording' });
  const line = source.getByRole('status');
  const list = page.getByRole('dialog', { name: 'Pick a recording' });
  await title.fill('My own title');

  // Fails if: the list is drawn inside the page's form (Enter in its search
  // box would then create the interview), the recordings source asks for a
  // link (every row would say "without a link"), or the picker draws an
  // empty Technology pull-down for a source that names no technology.
  await pick.click();
  await expect(list.getByRole('status')).toHaveText('2 available');
  await expect(list.getByRole('searchbox', { name: 'Search titles' })).toBeVisible();
  await expect(list.getByRole('combobox')).toHaveCount(0);
  await list.getByRole('searchbox').press('Enter');
  await expect(list).toBeVisible();

  // Fails if: a press outside the list changes the form under it, or
  // PickDialogButton stops returning focus.
  await pressOutside(page, list, hasTouch);
  await expect(list).toHaveCount(0);
  await expect(title).toHaveValue('My own title');
  await expect(transcript).toHaveValue('');
  await expect(pick).toBeFocused();

  // Fails if: the form stops reading the picked recording by id
  // (useRecordingPick.js), fills the box from the list's row (which has no
  // transcript), replaces the typed title, or switches the button off while
  // it reads (focus would then be lost).
  await pick.click();
  await list.getByRole('button', { name: /^Example recording one/ }).click();
  await expect(list).toHaveCount(0);
  await expect(transcript).toHaveValue(TRANSCRIPT_ONE);
  await expect(pick).toBeFocused();
  await expect(title).toHaveValue('My own title');
  await expect(line).toHaveText(
    'Filled from the recording: transcript. Left as you had it: title.'
  );

  // Fails if: a pick replaces a transcript the owner pasted or edited
  // (textAfterPick in lib/pickedText.js), or the line stops saying how to
  // replace it.
  await transcript.fill('Speaker 1: My own pasted words.');
  await pick.click();
  await list.getByRole('button', { name: /^Example recording two/ }).click();
  await expect(list).toHaveCount(0);
  await expect(line).toHaveText(
    'Nothing was filled from the recording. Left as you had it: transcript, title. To use the recording’s transcript, clear the Transcript box and pick again.'
  );
  await expect(transcript).toHaveValue('Speaker 1: My own pasted words.');
  await expect(pick).toBeFocused();
  await expect(pick).not.toHaveAttribute('aria-disabled', 'true');

  // The list was read once each time it was opened, with no extra fields;
  // each picked recording was read once, by its id.
  expect(seen.records).toEqual([
    '/api/cms/records/recordings?limit=50',
    '/api/cms/records/recordings?limit=50',
    '/api/cms/records/recordings?limit=50',
  ]);
  expect(seen.recordings).toEqual(['/api/cms/recordings/rec-1', '/api/cms/recordings/rec-2']);
  // Nothing was saved along the way: no interview exists until Create is pressed.
  expect(seen.writes).toEqual([]);
});
