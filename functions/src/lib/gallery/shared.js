/**
 * What the gallery modules share: the JSON reply, the refusal shape, the two
 * image containers, and the small field cleaners every record writer uses
 * (PR #841 split of gallery-images.js).
 */
export const json = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/** A refusal on its way to `json(status, { error })`. */
export const refuse = (status, error) => ({ ok: false, status, error });

export const GALLERY_COLLECTIONS = Object.freeze([
  'generated_content_images',
  'curated_article_images',
]);

export const cleanTagList = (value) =>
  Array.isArray(value)
    ? [
        ...new Set(
          value
            .map((tag) =>
              String(tag || '')
                .trim()
                .toLowerCase()
            )
            .filter(Boolean)
        ),
      ]
    : [];

export const cleanFolder = (value) =>
  String(value || 'default')
    .trim()
    .toLowerCase() || 'default';

export const optionalInt = (value) => {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
};

export const lower = (value) =>
  String(value || '')
    .trim()
    .toLowerCase();

export const trimmed = (value, max, fallback = '') =>
  String(value || '')
    .trim()
    .slice(0, max) || fallback;

/**
 * Said when something is refused because the row carries `pendingReplace`:
 * an edit or replace of its file that has not finished (replace-commit.js).
 * Deleting the row, or moving it to the trash, would lose the marker that
 * job is resumed from, so those wait until it has been run again.
 */
export const REPLACEMENT_NOT_FINISHED =
  'A file replacement on this image has not finished. Run the edit or replace again to finish it, then try again.';

/**
 * The flags a delete answers with when it kept the row's file, one per
 * reason: a page uses it, an older record does, or another screen's record
 * does (picked-image-stores.js). Every answer that passes the reason on
 * reads this list, so a new reason reaches all of them.
 */
export const KEPT_FLAGS = Object.freeze(['keptForPage', 'keptForOlderRecord', 'keptForOtherRecord']);

/** The kept flags a delete's result carries, as answer fields. */
export const keptFlagsOf = (result) =>
  Object.fromEntries(KEPT_FLAGS.filter((flag) => result?.[flag]).map((flag) => [flag, true]));

/** Whether a gallery row carries an unfinished file replacement. */
export const hasPendingReplace = (row) => Boolean(row?.pendingReplace?.newUrl);
