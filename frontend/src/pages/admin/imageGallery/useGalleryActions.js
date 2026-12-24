/**
 * What the Image Gallery does to images (split out of ImageGalleryPage.jsx
 * for PR #841): bulk actions that patch each selected image against its own
 * document (POST cms/images/bulk), the per-image save and permanent delete,
 * copy, reuse, folders, and the one status sentence each of them leaves.
 */
import { useState } from 'react';
import { bulkDeleteImages } from '@/lib/bulkDeleteImages';
import {
  bulkGalleryImages,
  deleteGalleryImage,
  saveGalleryFolders,
  updateGalleryImage,
} from '@/lib/imageGallery';
import { resolveMediaUrl } from '@/lib/functionsBase';
import {
  DEFAULT_FILTERS,
  bulkClearsSelection,
  bulkMessage,
  deletionMessage,
  failedIds,
  reason,
  replacedMessage,
} from './galleryPageModel';
import { NOTHING_EARLIER, bulkDeleteMessage, sortDeleteResults } from './bulkDeleteModel';

/**
 * @param {ReturnType<import('./useGalleryListing').default>} listing
 * @param {ReturnType<import('./useGallerySelection').default>} selection
 * @param {(to: string) => void} navigate
 */
export default function useGalleryActions({ listing, selection, navigate }) {
  const { items, refresh, setError, setFilters, setPersistedFolders } = listing;
  const { clearSelection, deselect, withBusy, setCopiedId, detailsId, setDetailsId } = selection;
  const [bulkBusy, setBulkBusy] = useState(false);
  const [message, setMessage] = useState({ text: '', warning: false });
  // Pictures a bulk delete left because something uses them: `{ item, usedBy }`.
  const [inUse, setInUse] = useState([]);
  // What the run that found them did, for the message after the second box.
  const [earlier, setEarlier] = useState(NOTHING_EARLIER);

  const say = (text, { warning = false } = {}) => {
    setMessage({ text, warning });
    setError('');
  };
  const fail = (text) => setError(text);

  /**
   * The selection after a bulk action has landed. What failed stays selected, so it can be
   * looked at or tried again.
   */
  const settleAfterBulk = (targets, action, res) => {
    if (bulkClearsSelection(action)) {
      const failed = failedIds(res);
      if (failed.length === 0) clearSelection();
      else targets.filter((t) => !failed.includes(t.id)).forEach((t) => deselect(t.id));
    }
    refresh();
  };

  /** Delete pictures for good. Those still in use are left, and asked about in a second box. */
  const deleteMany = async (targets, { force = false, before = NOTHING_EARLIER } = {}) => {
    if (!targets.length) return;
    setBulkBusy(true);
    try {
      await withBusy(
        targets.map((t) => t.id),
        async () => {
          const { results, stopped } = await bulkDeleteImages(targets, { force });
          const sorted = sortDeleteResults(targets, results);
          say(bulkDeleteMessage(sorted, stopped, before), {
            warning:
              Boolean(stopped || before.stopped) ||
              before.failed.length > 0 ||
              sorted.deletedIds.length < targets.length,
          });
          sorted.deletedIds.forEach(deselect);
          if (sorted.deletedIds.includes(detailsId)) setDetailsId('');
          setInUse(sorted.inUse);
          setEarlier({
            deletedIds: [...before.deletedIds, ...sorted.deletedIds],
            failed: [...before.failed, ...sorted.failed],
            stopped: stopped || before.stopped,
          });
          refresh();
        }
      );
    } finally {
      setBulkBusy(false);
    }
  };

  const runBulk = async (targets, action, extra = {}) => {
    if (!targets.length) return;
    if (action === 'delete') {
      await deleteMany(targets);
      return;
    }
    setBulkBusy(true);
    try {
      await withBusy(
        targets.map((t) => t.id),
        async () => {
          const res = await bulkGalleryImages(targets, action, extra);
          say(bulkMessage(action, extra, res), { warning: res.failed > 0 });
          settleAfterBulk(targets, action, res);
        }
      );
    } catch (err) {
      fail(`${action} failed: ${reason(err)}`);
    } finally {
      setBulkBusy(false);
    }
  };

  const copyText = async (text, id) => {
    try {
      await navigator.clipboard.writeText(resolveMediaUrl(text));
      setCopiedId(id);
      setTimeout(() => setCopiedId(''), 2000);
    } catch (err) {
      fail(`Could not copy: ${reason(err)}`);
    }
  };

  /** Start new content with this image, through New Content's reuseImage parameter. */
  const reuse = (item) => {
    if (item?.imageUrl)
      navigate(`/admin/new-content?reuseImage=${encodeURIComponent(item.imageUrl)}`);
  };

  const saveDetails = async (item, fields) => {
    try {
      await withBusy([item.id], async () => {
        await updateGalleryImage(item, fields);
        say(`"${fields.title || item.title}" saved.`);
        refresh();
      });
    } catch (err) {
      fail(`Save failed: ${reason(err)}`);
    }
  };

  const deleteOne = async (item, { force = false } = {}) => {
    try {
      await withBusy([item.id], async () => {
        const res = await deleteGalleryImage(item, { force });
        say(deletionMessage(item, res));
        setDetailsId('');
        deselect(item.id);
        refresh();
      });
    } catch (err) {
      fail(`Delete failed: ${reason(err)}`);
    }
  };

  const handleImageReplaced = (item, res, verb = 'updated') => {
    say(replacedMessage(item, res, verb));
    refresh();
  };

  const changeFolders = async (next) => {
    try {
      setPersistedFolders(await saveGalleryFolders(next));
    } catch (err) {
      fail(`Folders could not be saved: ${reason(err)}`);
    }
  };

  /** A variant on screen opens in place; one on another page becomes the search. */
  const openVariant = (id) => {
    if (items.some((item) => item.id === id)) setDetailsId(id);
    else setFilters({ ...DEFAULT_FILTERS, state: 'all', q: id });
  };

  return {
    message,
    say,
    bulkBusy,
    runBulk,
    inUse,
    keepInUse: () => setInUse([]),
    deleteInUse: () =>
      deleteMany(
        inUse.map(({ item }) => item),
        { force: true, before: earlier }
      ),
    copyText,
    reuse,
    saveDetails,
    deleteOne,
    handleImageReplaced,
    changeFolders,
    openVariant,
  };
}
