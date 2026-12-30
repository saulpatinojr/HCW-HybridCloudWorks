/**
 * Starting a framework from the admin Frameworks page: what the create
 * sends, and what its answer means.
 *
 * It goes through the same create route every other piece does
 * (createContentItem), as a draft, so the usual review, editing and publish
 * steps apply and nothing here can publish. Kept apart from the button so
 * the exact record sent can be tested as plain data; the server's own test
 * (functions/src/lib/cms/framework-new.test.js) runs that same record
 * through the create.
 *
 * A SECOND TRY DOES NOT MAKE A SECOND RECORD. The button is disabled while
 * the request is out. If the answer was lost and the owner tries again, the
 * server finds the first record by its title (its duplicate check, within
 * seven days) and refuses with that record's id, which the box then offers
 * to open.
 */
import { ADMIN_ROUTES } from '@/config/admin';
import { postJSON } from '@/lib/api';
import { FRAMEWORK_WORDS } from './frameworkWords';

/** The review board's address for a piece in the content store. */
export const frameworkBoardPath = (id) =>
  `${ADMIN_ROUTES.REVIEW.replace(':id', id)}?source=content`;

/**
 * The record a new framework starts as. Both spellings of the title and the
 * provider are the stored schema's (older readers use the capitalised ones).
 * A structure is sent only when one was chosen.
 *
 * @param {{ title: string, provider: string, structure?: string }} choice
 */
export function newFrameworkPayload({ title, provider, structure = '' }) {
  const name = String(title || '').trim();
  return {
    type: 'framework',
    publishTarget: 'framework',
    contentStatus: 'draft',
    title: name,
    Title: name,
    cloudProvider: provider,
    'Cloud Provider': provider,
    ...(structure && { structure }),
  };
}

/** True when the form holds what a framework needs to start: a title and a provider. */
export const canCreateFramework = ({ title, provider }) =>
  Boolean(String(title || '').trim() && provider);

/**
 * Creates the draft. Answers `{ id }` when it was made, or `{ existingId }`
 * when the server already holds a piece with this title. Throws on any other
 * failure, with the server's sentence.
 *
 * @param {{ title: string, provider: string, structure?: string }} choice
 * @returns {Promise<{ id: string } | { existingId: string }>}
 */
export async function createFramework(choice) {
  try {
    const answer = await postJSON('createContentItem', { data: newFrameworkPayload(choice) });
    if (!answer?.contentId) throw new Error(FRAMEWORK_WORDS.noRecordId);
    return { id: answer.contentId };
  } catch (error) {
    if (error?.status === 409 && error.existingId) return { existingId: error.existingId };
    throw error;
  }
}
