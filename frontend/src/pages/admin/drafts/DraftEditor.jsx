/**
 * The right column of /admin/drafts: the front-matter fields the repository
 * drafts carry (docs/content/blog-template.md, "Front matter"), the markdown
 * body, and a live preview through the renderer the published article uses
 * (BlogArticleBody, as BlogDetailTemplate does), so a content block is drawn
 * here as readers will see it. "Add a block" puts one in at the cursor, and
 * "Place the pictures" puts in the mini pictures made with the cover.
 * The AI button beside Title and Subtitle offers new ones to pick from, and a
 * caret on the body and on the preview shows that one alone.
 *
 * An article that is In Review or further on is shown read-only: it is saved
 * from the review board now, and Back to Drafts is how it comes back here.
 */
import React, { useDeferredValue, useRef } from 'react';
import { Link } from 'react-router';
import { Loader2, Save, Send, Trash2, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardSize } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import BlogArticleBody from '@/components/templates/BlogArticleBody';
import AdminField from '@/components/admin/shared/AdminField';
import TaxonomyPicker from '@/components/admin/shared/TaxonomyPicker';
import OriginChip from '@/components/admin/shared/OriginChip';
import ArticleTopicSelect from '@/components/admin/shared/ArticleTopicSelect';
import { toneClasses } from '@/lib/status';
import AddBlockButton from './AddBlockButton';
import PlacePicturesButton from './PlacePicturesButton';
import { SuggestButton, SuggestionList } from './LineSuggestions';
import ViewCaret from './ViewCaret';
import { useBodyView } from './useBodyView';
import { useLineSuggestions } from './useLineSuggestions';
import PreviewGuard from '@/components/admin/shared/PreviewGuard';
import { StageBadge } from './DraftList';
import { TRACK_SUGGESTIONS, reviewPath } from './draftForm';

const SAVE_STATE_CLASS = {
  saved: 'text-ok',
  new: 'text-muted-foreground',
  unsaved: 'text-warn',
  saving: 'text-muted-foreground',
  error: 'text-destructive',
};

/**
 * The note above an article that has left the Drafts stage: where it is now and
 * how to bring it back, since it is read-only here.
 */
function StageNote({ draft }) {
  if (draft.stage === 'in_review') {
    return (
      <p className={`last:mb-0 rounded-md border px-3 py-2 text-sm ${toneClasses('warn').box}`}>
        In Review on the Review Queue, where the provider is set and it goes on to the Publish
        Queue. It is read-only here; use <strong>Back to Drafts</strong> to edit it again.{' '}
        <Link to={reviewPath(draft.id)} className="underline">
          Open it in review
        </Link>
        .
      </p>
    );
  }
  if (draft.stage === 'live') {
    return (
      <p className={`last:mb-0 rounded-md border px-3 py-2 text-sm ${toneClasses('ok').box}`}>
        Live on the site. A published article is never changed or deleted from Drafts.
      </p>
    );
  }
  if (draft.stage === 'past_review') {
    return (
      <p className={`last:mb-0 rounded-md border px-3 py-2 text-sm ${toneClasses('neutral').box}`}>
        Past review ({draft.contentStatus}). It is edited from the review board now, not here.
      </p>
    );
  }
  return null;
}

/**
 * The shared admin field (`AdminField`), in this form's look. It draws the
 * label, the box and the hint under it, and gives the box the hint as its
 * description (`aria-describedby`), so a screen reader reads the hint with
 * the box. A box with something beside it (the Track box and its list of
 * suggestions) is given as a function, which is handed the description.
 */
function Field({ id, label, beside, hint, className = '', children }) {
  return (
    <AdminField
      id={id}
      label={label}
      beside={beside}
      hint={hint}
      className={`space-y-1 ${className}`}
      hintClassName="last:mb-0 text-xs text-muted-foreground"
    >
      {children}
    </AdminField>
  );
}

/**
 * Save, Send to In Review, Back to Drafts and Delete, as the stage allows.
 * Delete stays visible on a live or past-review article so pressing it can
 * say why it is refused, rather than the button silently not being there.
 */
function ActionBar({ draft, dirty, busy, onSave, onSendToReview, onDelete, onBackToDrafts }) {
  const actions = draft.actions || {};
  const canSend = Boolean(draft.id && actions.sendToReview);
  const showDelete = actions.delete || draft.stage === 'live' || draft.stage === 'past_review';
  const icon = (name, Icon) =>
    busy === name ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />;
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {actions.save && (
          <Button size="sm" onClick={onSave} disabled={Boolean(busy) || !dirty} className="gap-1">
            {icon('save', Save)}
            Save
          </Button>
        )}
        {canSend && (
          <Button
            size="sm"
            variant="outline"
            onClick={onSendToReview}
            disabled={Boolean(busy) || dirty}
            title={dirty ? 'Save your changes first' : undefined}
            className="gap-1"
          >
            {icon('send', Send)}
            Send to In Review
          </Button>
        )}
        {actions.backToDrafts && (
          <Button
            size="sm"
            variant="outline"
            onClick={onBackToDrafts}
            disabled={Boolean(busy)}
            className="gap-1"
          >
            {icon('back', Undo2)}
            Back to Drafts
          </Button>
        )}
        {showDelete && (
          <Button
            size="sm"
            variant="outline"
            onClick={onDelete}
            disabled={Boolean(busy)}
            className="gap-1 text-destructive hover:text-destructive"
          >
            {icon('delete', Trash2)}
            Delete
          </Button>
        )}
      </div>
      {canSend && dirty && (
        <p className="last:mb-0 text-xs text-muted-foreground">
          Save your changes first; Send to In Review sends the saved version.
        </p>
      )}
    </>
  );
}

/**
 * @param {{
 *   draft: object,                 the API view, or a new draft's stand-in
 *   form: Record<string, string>,
 *   onChange: (key: string, value: string) => void,
 *   saveState: { key: string, label: string },
 *   dirty: boolean,
 *   busy: string|null,             'save' | 'send' | 'delete' | 'back' while one runs
 *   onSave: () => void,
 *   onSendToReview: () => void,
 *   onDelete: () => void,
 *   onBackToDrafts: () => void,
 * }} props
 */
export default function DraftEditor({
  draft,
  form,
  onChange,
  saveState,
  dirty,
  busy,
  onSave,
  onSendToReview,
  onDelete,
  onBackToDrafts,
}) {
  const actions = draft.actions || {};
  const readOnly = !actions.edit;
  const previewBody = useDeferredValue(form.body);
  const bodyRef = useRef(null);
  const [view, setView] = useBodyView();
  const titles = useLineSuggestions({ field: 'title', form });
  const subtitles = useLineSuggestions({ field: 'subtitle', form });
  // Where the cursor was when the owner left the body, and in which draft, so
  // a block goes there and a place in one draft is never used in another.
  const cursor = useRef(null);
  // The id is written on each box rather than here, so the label check in
  // inputs-have-names.test.js can see that it matches its Field's label.
  const input = (key) => ({
    value: form[key],
    onChange: (event) => onChange(key, event.target.value),
    disabled: readOnly,
  });

  return (
    <Card>
      <CardContent className="space-y-4 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <StageBadge stage={draft.id ? draft.stage : 'new'} />
            <span className="truncate text-sm text-muted-foreground">
              {draft.id ? `id ${draft.id}` : 'New draft'}
            </span>
          </div>
          {!readOnly && (
            <span
              role="status"
              aria-live="polite"
              data-save-state={saveState.key}
              className={`text-sm font-medium ${SAVE_STATE_CLASS[saveState.key] || ''}`}
            >
              {saveState.label}
            </span>
          )}
        </div>

        <StageNote draft={draft} />
        {draft.previewUrl ? (
          <p className="last:mb-0 text-sm text-muted-foreground">
            <a href={draft.previewUrl} target="_blank" rel="noreferrer" className="underline">
              Preview as the public page would show it
            </a>{' '}
            (the link is signed and expires after 72 hours).
          </p>
        ) : null}

        <ActionBar
          draft={draft}
          dirty={dirty}
          busy={busy}
          onSave={onSave}
          onSendToReview={onSendToReview}
          onDelete={onDelete}
          onBackToDrafts={onBackToDrafts}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field
              id="draft-title"
              label="Title"
              beside={!readOnly && <SuggestButton field="title" suggestions={titles} />}
              hint="A claim or a number, not a topic."
            >
              <Input id="draft-title" {...input('title')} maxLength={300} required />
            </Field>
            {!readOnly && (
              <SuggestionList
                field="title"
                value={form.title}
                suggestions={titles}
                onPick={(line) => onChange('title', line)}
              />
            )}
          </div>
          <div className="sm:col-span-2">
            <Field
              id="draft-subtitle"
              label="Subtitle"
              beside={!readOnly && <SuggestButton field="subtitle" suggestions={subtitles} />}
            >
              <Input id="draft-subtitle" {...input('subtitle')} maxLength={500} />
            </Field>
            {!readOnly && (
              <SuggestionList
                field="subtitle"
                value={form.subtitle}
                suggestions={subtitles}
                onPick={(line) => onChange('subtitle', line)}
              />
            )}
          </div>
          <Field id="draft-date" label="Date">
            <Input id="draft-date" {...input('date')} type="date" />
          </Field>
          <Field id="draft-track" label="Track" hint="how-to or build-log">
            {({ describedBy }) => (
              <>
                <Input
                  id="draft-track"
                  aria-describedby={describedBy}
                  {...input('track')}
                  list="draft-track-options"
                  maxLength={40}
                />
                <datalist id="draft-track-options">
                  {TRACK_SUGGESTIONS.map((track) => (
                    <option key={track} value={track} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
          <Field id="draft-part" label="Part" hint="n of N">
            <Input id="draft-part" {...input('part')} maxLength={20} />
          </Field>
          <Field id="draft-reading" label="Reading (minutes)">
            <Input
              id="draft-reading"
              {...input('reading')}
              type="number"
              min={1}
              max={999}
              step={1}
            />
          </Field>
          <div className="sm:col-span-2">
            <Field id="draft-tags" label="Tags" hint="Comma-separated: azure, terraform, docker">
              <Input id="draft-tags" {...input('tags')} />
            </Field>
          </div>
          {/* `min-w-0`: on a phone a long chip would otherwise make this form,
              and the Page, wider than the screen; with it the chip is cut on
              this line (#2064). */}
          {draft.originRef && (
            <p
              className="mb-0 min-w-0 text-sm text-muted-foreground sm:col-span-2"
              data-testid="draft-started-for"
            >
              Started for <OriginChip originRef={draft.originRef} />
            </p>
          )}
          <div className="sm:col-span-2">
            <TaxonomyPicker
              kind={form.kind}
              ideaOrigin={form.ideaOrigin}
              disabled={readOnly}
              onChange={(next) => {
                if (next.kind !== form.kind) onChange('kind', next.kind);
                if (next.ideaOrigin !== form.ideaOrigin) onChange('ideaOrigin', next.ideaOrigin);
              }}
            />
          </div>
          <ArticleTopicSelect
            value={form.topic}
            onChange={(value) => onChange('topic', value)}
            disabled={readOnly}
          />
        </div>

        {/* The other column is hidden, not taken away, so the body keeps its
            cursor and undo, and each keeps its place. */}
        <div
          className={`grid grid-cols-1 gap-4 [&>*]:min-w-0 ${view === 'both' ? 'xl:grid-cols-2' : ''}`}
        >
          <Field
            id="draft-body"
            label="Body (markdown)"
            className={view === 'preview' ? 'hidden' : ''}
            beside={
              <>
                {!readOnly && (
                  <AddBlockButton
                    body={form.body}
                    textareaRef={bodyRef}
                    cursorIn={() => (cursor.current?.id === draft.id ? cursor.current.at : null)}
                    onChange={(body) => onChange('body', body)}
                  />
                )}
                {!readOnly && (
                  <PlacePicturesButton
                    body={form.body}
                    pictures={draft.pictures}
                    onChange={(body) => onChange('body', body)}
                  />
                )}
                <ViewCaret column="body" view={view} onView={setView} />
              </>
            }
          >
            <Textarea
              id="draft-body"
              ref={bodyRef}
              {...input('body')}
              onBlur={(event) => {
                cursor.current = { id: draft.id, at: event.target.selectionEnd };
              }}
              rows={28}
              spellCheck
              className="min-h-96 font-mono text-sm"
            />
          </Field>
          <section aria-label="Preview" className={`space-y-1 ${view === 'body' ? 'hidden' : ''}`}>
            <div className="flex items-center gap-2">
              <p className="mb-0 text-sm font-medium">Preview</p>
              <ViewCaret column="preview" view={view} onView={setView} />
            </div>
            <div className="min-h-96 overflow-auto rounded-md border bg-background p-4">
              {form.title && (
                <h1 className="mb-2 text-2xl font-semibold [overflow-wrap:anywhere]">
                  {form.title}
                </h1>
              )}
              {form.subtitle && (
                <p className="mb-4 text-muted-foreground [overflow-wrap:anywhere]">
                  {form.subtitle}
                </p>
              )}
              {previewBody.trim() ? (
                // The preview shows the public look, so a card inside it keeps
                // the public site's size, not the admin's (#2054).
                <PreviewGuard body={previewBody}>
                  <CardSize size="site">
                    <BlogArticleBody body={previewBody} />
                  </CardSize>
                </PreviewGuard>
              ) : (
                <p className="last:mb-0 text-sm text-muted-foreground">
                  The rendered article appears here.
                </p>
              )}
            </div>
          </section>
        </div>
      </CardContent>
    </Card>
  );
}
