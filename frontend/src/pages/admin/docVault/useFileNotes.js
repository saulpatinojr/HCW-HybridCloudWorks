/**
 * The state behind "Write notes with AI" in the Edit form (fileNotesModel.js has
 * the request and the rules). One press, one request: the button is off
 * while the answer is awaited, and the rest of the form stays usable.
 *
 * The owner may type in the Notes box while the request is out, so where the
 * notes go is decided against what the box holds when the answer arrives,
 * not when the button was pressed.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  NOTES_FILLED,
  NOTES_OFFERED,
  notesAddedBelow,
  notesFailure,
  notesPlacement,
  requestFileNotes,
} from './fileNotesModel';

/**
 * @param {{ documentId: string|null, body: string, onBody: (text: string) => void }} props
 *   `documentId` is null when the form has no stored file to read: the button is then not shown.
 */
export function useFileNotes({ documentId, body, onBody }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [suggestion, setSuggestion] = useState(null);
  // What the last press put in the box; '' once the owner's own text is there.
  const [wrote, setWrote] = useState('');
  const held = useRef(body);
  const mounted = useRef(true);
  useEffect(() => {
    held.current = body;
  }, [body]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const write = useCallback(
    (text, own) => {
      onBody(text);
      setWrote(own);
      setSuggestion(null);
    },
    [onBody]
  );

  const press = useCallback(async () => {
    if (!documentId || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const notes = await requestFileNotes(documentId);
      // The form was closed while the request was out: nothing is left to fill.
      if (!mounted.current) return;
      if (notesPlacement(held.current, wrote) === 'fill') {
        write(notes, notes);
        setMessage({ tone: 'done', words: NOTES_FILLED });
      } else {
        setSuggestion(notes);
        setMessage({ tone: 'done', words: NOTES_OFFERED });
      }
    } catch (error) {
      if (mounted.current) setMessage({ tone: 'failed', words: notesFailure(error) });
    } finally {
      if (mounted.current) setBusy(false);
    }
  }, [documentId, busy, wrote, write]);

  /** Put the suggested notes in place of what the box holds. */
  const replace = useCallback(() => {
    write(suggestion, suggestion);
    setMessage({ tone: 'done', words: NOTES_FILLED });
  }, [suggestion, write]);

  /** Keep what the box holds and put the suggested notes under it. */
  const addBelow = useCallback(() => {
    // The box now holds the owner's text as well, so a later press asks again.
    write(notesAddedBelow(held.current, suggestion), '');
    setMessage({ tone: 'done', words: NOTES_FILLED });
  }, [suggestion, write]);

  const dismiss = useCallback(() => {
    setSuggestion(null);
    setMessage(null);
  }, []);

  return {
    available: Boolean(documentId),
    busy,
    message,
    suggestion,
    press,
    replace,
    addBelow,
    dismiss,
  };
}
