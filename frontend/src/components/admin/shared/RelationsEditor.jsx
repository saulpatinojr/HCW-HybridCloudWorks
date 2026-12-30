/**
 * RelationsEditor: a piece's related records, with their own Save.
 *
 * The review page shows it under the board for every kind of piece (an
 * article, a framework, a design, a Coder Corner entry), so what a piece
 * covers is edited in one place whatever its board. It is the shared field
 * (RelationsField) and one save through `updateContentItem`, the route the
 * boards and the classification editor already save through, so the change
 * is in the piece's version history like any other.
 *
 * WHAT IS SENT. The references only, `{ source, id }` (lib/relations.js
 * relationsToSave). The names and links on screen are never sent.
 *
 * AFTER A SAVE the page reads the piece again, and the server names each
 * record from the record. A server older than this field stores the list
 * and answers it without names; the names this editor already knows (from
 * a pick, or from an earlier answer) are kept on screen until the page is
 * left, and the entry otherwise shows its id and says its name was not
 * read.
 *
 * IF THE PIECE CHANGED ELSEWHERE. The server writes the list only if the
 * piece is still as this page read it. When it is not (another tab, or an
 * agent, saved in between) the save is refused, nothing is written, the
 * editor says so, and the page reads the piece again so the list on screen
 * is the current one. The edit has to be made again on that list.
 *
 * Nothing is saved until the button is pressed, and the button is off
 * until something changed.
 */
import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import RelationsField from '@/components/admin/shared/RelationsField';
import { postJSON } from '@/lib/api';
import { relationKey, relationsOf, relationsToSave } from '@/lib/relations';

export const SAVE_LABEL = 'Save related records';
export const SAVED_TEXT = 'Related records saved.';
export const SAVE_FAILED = 'The related records could not be saved.';
export const CHANGED_ELSEWHERE =
  'The related records were changed somewhere else, so nothing was saved. The list has been read again: make your change again.';

/** Whether a failed save is the server saying the piece changed after this page read it (HTTP 409 or 412). */
const changedElsewhere = (err) => err?.status === 409 || err?.status === 412;
const INTRO =
  'What this piece covers: designs, labs, certifications, talks and live pieces. Each one is a link to the record, so its name and address are always the record’s own.';

/**
 * A newly answered list, with the name and link this editor already knew
 * for any entry the answer left unnamed.
 */
export function withKnownNames(answered, known) {
  const byKey = new Map(known.map((ref) => [relationKey(ref), ref]));
  return answered.map((ref) => {
    const before = byKey.get(relationKey(ref));
    const unnamed = ref.found === undefined && before?.title;
    return unnamed ? { ...ref, title: before.title, url: before.url ?? null, found: true } : ref;
  });
}

/**
 * @param {object} props
 * @param {string} props.contentId the piece's id
 * @param {unknown} props.relations the piece's `relations` as the server answered them
 * @param {() => void} [props.onSaved] called after a save has landed, and after one refused because the piece changed elsewhere, so the page can read the piece again
 * @param {string|string[]} [props.preferredTechnology] the piece's own provider, to start the picker's filter on (RelationsField's `preferredTechnology`)
 */
export default function RelationsEditor({ contentId, relations, onSaved, preferredTechnology }) {
  const [answered, setAnswered] = useState(relations);
  const [draft, setDraft] = useState(() => relationsOf(relations));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState({ kind: '', text: '' });

  // A new answer for the piece replaces the list on screen, unless the owner
  // has unsaved changes. Adjusted during render, as React recommends for
  // state that follows a prop.
  if (relations !== answered) {
    setAnswered(relations);
    if (!dirty) setDraft(withKnownNames(relationsOf(relations), draft));
  }

  const change = (next) => {
    setDraft(next);
    setDirty(true);
    setStatus({ kind: '', text: '' });
  };

  const save = async () => {
    setSaving(true);
    setStatus({ kind: '', text: '' });
    try {
      await postJSON('updateContentItem', {
        contentId,
        updates: { relations: relationsToSave(draft) },
      });
      setDirty(false);
      setStatus({ kind: 'saved', text: SAVED_TEXT });
      onSaved?.();
    } catch (err) {
      if (changedElsewhere(err)) {
        // The list on screen is out of date. The edit is given up, the page
        // reads the piece again, and the new answer replaces the list.
        setDirty(false);
        setStatus({ kind: 'error', text: CHANGED_ELSEWHERE });
        onSaved?.();
      } else setStatus({ kind: 'error', text: err?.message || SAVE_FAILED });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card data-testid="relations-editor">
      <CardContent className="space-y-3 pt-6">
        <RelationsField
          value={draft}
          onChange={change}
          ownId={contentId}
          disabled={saving}
          preferredTechnology={preferredTechnology}
        />
        <p className="mb-0 text-sm text-muted-foreground">{INTRO}</p>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" size="sm" onClick={save} disabled={saving || !dirty}>
            {saving && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden="true" />}
            {SAVE_LABEL}
          </Button>
          {status.kind === 'saved' && (
            <p role="status" className="mb-0 text-sm text-muted-foreground">
              {status.text}
            </p>
          )}
          {status.kind === 'error' && (
            <p role="alert" className="mb-0 text-sm text-destructive">
              {status.text}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
