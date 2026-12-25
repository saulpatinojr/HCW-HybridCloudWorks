/**
 * What the owner typed for the AI writer: one story a draft (a link, answers,
 * picked notes), in this page's memory only. A refused request, a closed
 * dialog or a look at another draft must not lose it.
 */
import { useCallback, useState } from 'react';
import { hasStory, storyFrom } from './writerModel';

/** The story typed in New draft, before there is a draft. */
export const NEW_STORY = 'new';

export const without = (map, id) => {
  const { [id]: _gone, ...rest } = map;
  return rest;
};

/** @param {Array<{ id: string }>} drafts the drafts that exist */
export function useWriterStories(drafts) {
  const [stories, setStories] = useState({});
  // Links pasted for the reference search, by draft.
  const [pasted, setPastedLinks] = useState({});

  /** Keep what was typed; null forgets it. */
  const setStory = useCallback(
    (id, story) =>
      setStories((prev) =>
        story ? { ...prev, [id]: { ...story, sent: false } } : without(prev, id)
      ),
    []
  );
  const setPasted = useCallback(
    (id, text) => setPastedLinks((prev) => ({ ...prev, [id]: text })),
    []
  );
  /** A run in this mode finished, so what was typed for it is used up. */
  const forget = useCallback((id, mode) => {
    const drop = mode === 'references' ? setPastedLinks : setStories;
    drop((prev) => without(prev, id));
  }, []);
  /** The server holds the story now, so leaving the page would not lose it. */
  const markSent = useCallback(
    (id) =>
      setStories((prev) => (prev[id] ? { ...prev, [id]: { ...prev[id], sent: true } } : prev)),
    []
  );
  const exists = (id) => id === NEW_STORY || drafts.some((draft) => draft.id === id);

  return {
    setStory,
    markSent,
    forget,
    setPasted,
    pastedOn: (id) => pasted[id] || '',
    storyOf: (draft) => stories[draft.id] || storyFrom(draft.draftWriter),
    newStory: stories[NEW_STORY] || storyFrom(null),
    /** Something typed for the writer that the server does not have yet. */
    hasUnsent: Object.entries(stories).some(
      ([id, story]) => !story.sent && hasStory(story) && exists(id)
    ),
  };
}
