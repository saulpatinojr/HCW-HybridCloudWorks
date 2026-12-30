/**
 * Presets — switch the AI choices in one action, see what will change first,
 * and go back.
 *
 * A preset is a named set of the choices the Tasks tab already offers. This
 * tab lists the built-in ones and the ones the owner saved, shows a preview
 * of any of them (for each task: the order today and the order after, as the
 * server's resolver answers both), and stores the change in one save of the
 * same document the Tasks tab saves. Every change, from here or from the
 * Tasks tab, keeps the version it replaced under "Earlier versions", where
 * it can be previewed and put back.
 *
 * Nothing here can do what the Tasks tab cannot: the server holds a preset
 * to the same rules as a hand edit, and the locks are shown in the preview.
 *
 * The routes are newer than the rest of the page. Against a server that
 * does not have them yet the tab says so in one line and offers nothing
 * (usePresets.js).
 */
import React, { useState } from 'react';
import { History, Layers, Loader2, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import CardHeading, { SectionHeading } from '@/components/admin/shared/CardHeading';
import EmptyState from '@/components/admin/shared/EmptyState';
import usePresets from './usePresets';
import {
  canStore,
  changeSummary,
  historyWords,
  previewGroups,
  removesSummary,
  removesWords,
  rowNote,
  whenWords,
} from './presetsModel';
import { chainInWords } from './providerLabels';
import { tabHref } from './tabs';

const NOTICE_TONE = {
  ok: 'border-border bg-muted/40 text-foreground',
  error: 'border-destructive/40 bg-destructive/10 text-destructive',
};

/** One task of a preview: the order today, the order after, and what holds it. */
function PreviewRow({ row, providers }) {
  const note = rowNote(row, providers);
  const loses = removesWords(row, providers);
  return (
    <li
      className="min-w-0 space-y-1 rounded-lg border border-border/60 p-3"
      data-preview-task={row.task}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{row.label}</span>
        <span className="rounded-md border border-border px-2 py-0.5 text-sm text-muted-foreground">
          {row.changed ? 'changes' : 'stays the same'}
        </span>
      </div>
      {row.changed ? (
        <p className="break-words text-sm last:mb-0">
          <span className="text-muted-foreground">Today:</span>{' '}
          {chainInWords(row.before, providers)}
          <br />
          <span className="text-muted-foreground">After:</span> {chainInWords(row.after, providers)}
        </p>
      ) : (
        <p className="break-words text-sm text-muted-foreground last:mb-0">
          {chainInWords(row.after, providers)}
        </p>
      )}
      {note && <p className="text-sm text-muted-foreground last:mb-0">{note}</p>}
      {loses && (
        <p className="text-sm text-warn last:mb-0" data-testid={`removes-${row.task}`}>
          {loses}
        </p>
      )}
    </li>
  );
}

/** The Priority list's own line of a preview, when the change touches it. */
function PriorityChange({ priority, providers }) {
  if (!priority?.changed) return null;
  return (
    <p className="break-words rounded-lg border border-border/60 p-3 text-sm last:mb-0">
      <span className="font-medium">The Priority list</span>
      <br />
      <span className="text-muted-foreground">Today:</span>{' '}
      {chainInWords(priority.before, providers)}
      <br />
      <span className="text-muted-foreground">After:</span>{' '}
      {chainInWords(priority.after, providers)}
    </p>
  );
}

/** A preview that has answered: the summary, what would refuse it, and every task under its heading. */
function PreviewAnswer({ preview, undo, providers }) {
  return (
    <>
      <p className="text-sm last:mb-0" data-testid="preview-summary">
        {changeSummary(preview)} Nothing is stored until you press {undo ? 'Put it back' : 'Apply'}.
      </p>
      {preview.errors?.length > 0 && (
        <div
          className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
          role="alert"
        >
          <p className="font-medium">This cannot be stored as it is:</p>
          <ul className="list-disc pl-4">
            {preview.errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        </div>
      )}
      {removesSummary(preview) && (
        <p
          className="rounded-md border border-warn-border bg-warn-soft p-3 text-sm text-warn last:mb-0"
          role="status"
          data-testid="preview-removes"
        >
          {removesSummary(preview)}
        </p>
      )}
      <PriorityChange priority={preview.priority} providers={providers} />
      {previewGroups(preview.tasks).map((group) => (
        <section key={group.id} className="space-y-2" aria-label={group.label}>
          <h4 className="text-sm font-medium text-muted-foreground">{group.label}</h4>
          <ul className="space-y-2">
            {group.rows.map((row) => (
              <PreviewRow key={row.task} row={row} providers={providers} />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

/** What the preview panel holds while it waits, when the read failed, and once it has answered. */
const PREVIEW_BODY = {
  loading: () => (
    <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
      <Loader2 className="h-4 w-4 animate-spin" /> Working out what would change…
    </p>
  ),
  error: ({ open }) => (
    <p className="text-sm text-destructive" role="alert">
      {open.error}
    </p>
  ),
  ready: ({ open, undo, providers }) => (
    <PreviewAnswer preview={open.preview} undo={undo} providers={providers} />
  ),
};

/** The preview of one preset or earlier version, with the one button that stores it. */
function PreviewPanel({ open, providers, busy, onStore, onClose }) {
  const undo = open.source === 'history';
  const title = undo ? 'Preview: put this version back' : `Preview: ${open.name}`;
  const body = PREVIEW_BODY[open.status]({ open, undo, providers });
  return (
    <Card data-testid="preset-preview">
      <CardHeading
        title={title}
        titleClassName="text-base"
        actions={
          <>
            <Button size="sm" disabled={busy || !canStore(open.preview)} onClick={onStore}>
              {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
              {undo ? 'Put it back' : 'Apply'}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>
              Close
            </Button>
          </>
        }
      >
        For each task: who is asked first today, and who would be after. The server works both out
        with the same rules it uses for a real call, so a locked task is shown staying where it is.
      </CardHeading>
      <CardContent className="space-y-4">{body}</CardContent>
    </Card>
  );
}

/**
 * One preset: its name, what it does, and its buttons. Delete cannot be
 * undone, so it asks once more before it goes.
 */
function PresetRow({ preset, busy, onPreview, onDelete }) {
  const [sure, setSure] = useState(false);
  const made = !preset.builtIn && whenWords(preset.createdAt);
  return (
    <li
      className="flex min-w-0 flex-wrap items-start justify-between gap-3 rounded-lg border border-border/60 p-3"
      data-preset={preset.id}
    >
      <div className="min-w-0 space-y-1">
        <p className="text-sm font-medium last:mb-0">
          {preset.name}{' '}
          <span className="font-normal text-muted-foreground">
            · {preset.builtIn ? 'built in' : 'saved by you'}
          </span>
        </p>
        <p className="break-words text-sm text-muted-foreground last:mb-0">
          {preset.builtIn
            ? preset.about
            : `The choices as they were${made ? ` on ${made}` : ''}${preset.createdBy ? `, saved by ${preset.createdBy}` : ''}.`}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => onPreview(preset)}
          aria-label={`Preview ${preset.name}`}
        >
          Preview
        </Button>
        {!preset.builtIn && (
          <Button
            size="sm"
            variant={sure ? 'destructive' : 'ghost'}
            disabled={busy}
            onClick={() => (sure ? onDelete(preset) : setSure(true))}
            onBlur={() => setSure(false)}
            aria-label={sure ? `Delete ${preset.name} for good` : `Delete ${preset.name}`}
          >
            {sure ? 'Delete for good?' : 'Delete'}
          </Button>
        )}
      </div>
    </li>
  );
}

/** Keep the choices in force under a name. */
function SavePresetForm({ busy, onSave }) {
  const [name, setName] = useState('');
  const submit = async (event) => {
    event.preventDefault();
    if (await onSave(name.trim())) setName('');
  };
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={submit}>
      <div className="min-w-0 space-y-1">
        <label htmlFor="preset-name" className="block text-sm text-muted-foreground">
          Save today’s choices as a preset
        </label>
        <Input
          id="preset-name"
          className="w-64 max-w-full"
          value={name}
          maxLength={60}
          placeholder="A name, such as My usual"
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <Button type="submit" size="sm" variant="outline" disabled={busy || !name.trim()}>
        Save preset
      </Button>
    </form>
  );
}

/** One earlier version: when it was replaced, by whom and by what. */
function HistoryRow({ row, busy, onPreview }) {
  const when = whenWords(row.at);
  return (
    <li
      className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 p-3"
      data-history={row.id}
    >
      <p className="min-w-0 break-words text-sm last:mb-0">
        The choices {historyWords(row)}
        <span className="text-muted-foreground">
          {when ? ` · ${when}` : ''}
          {row.by ? ` · changed by ${row.by}` : ''}
        </span>
      </p>
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() => onPreview({ id: row.id, name: historyWords(row) })}
        aria-label={`Preview putting back the choices ${historyWords(row)}${when ? `, ${when}` : ''}`}
      >
        <Undo2 className="mr-1 h-4 w-4" aria-hidden="true" /> Preview undo
      </Button>
    </li>
  );
}

/** The line shown when the server that is live does not have these routes yet. */
function NotYet() {
  return (
    <p
      className="rounded-md border border-warn-border bg-warn-soft p-3 text-sm text-warn"
      role="status"
      data-testid="presets-not-yet"
    >
      Presets and undo arrive with the next server update, so there is nothing to press here yet.
      Until then, set a single task or a whole group on the{' '}
      <a className="underline" href={tabHref('routing')}>
        Tasks tab
      </a>
      , which works as before.
    </p>
  );
}

/**
 * @param {{ providers: Array<{id: string, name?: string}> }} props
 */
export default function PresetsTab({ providers = [] }) {
  const {
    state,
    open,
    busy,
    notice,
    reload,
    preview,
    closePreview,
    store,
    savePreset,
    removePreset,
  } = usePresets();

  let body;
  if (state.status === 'loading') {
    body = (
      <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground" role="status">
        <Loader2 className="h-4 w-4 animate-spin" /> Reading the presets…
      </p>
    );
  } else if (state.status === 'unavailable') {
    body = <NotYet />;
  } else if (state.status === 'error') {
    body = (
      <EmptyState
        variant="error"
        title="The presets could not be read"
        description={state.error}
        onRetry={reload}
      />
    );
  } else {
    body = (
      <>
        <Card>
          <CardHeading icon={Layers} title="Presets" titleClassName="text-base">
            Preview shows what a preset would change and stores nothing. A preset sets who is asked
            first, second and so on for the tasks it names; it never changes a task’s “Never use”
            ticks, and it cannot move a locked task off its own providers.
          </CardHeading>
          <CardContent className="space-y-4">
            <ul className="space-y-2">
              {state.presets.map((preset) => (
                <PresetRow
                  key={preset.id}
                  preset={preset}
                  busy={busy}
                  onPreview={(item) => preview('presets', item)}
                  onDelete={removePreset}
                />
              ))}
            </ul>
            <SavePresetForm busy={busy} onSave={savePreset} />
          </CardContent>
        </Card>

        {open && (
          <PreviewPanel
            open={open}
            providers={providers}
            busy={busy}
            onStore={store}
            onClose={closePreview}
          />
        )}

        <Card>
          <CardHeading icon={History} title="Earlier versions" titleClassName="text-base">
            Each time the AI choices are saved, here or on the Tasks tab, the version that was
            replaced is kept, newest first, up to twenty. Preview one to see what putting it back
            would change, then put it back. Putting one back is itself kept, so it can be undone.
          </CardHeading>
          <CardContent>
            {state.history.length === 0 ? (
              <p className="text-sm text-muted-foreground last:mb-0">
                No earlier version yet. The next change to the AI choices is kept here.
              </p>
            ) : (
              <ul className="space-y-2">
                {state.history.map((row) => (
                  <HistoryRow
                    key={row.id}
                    row={row}
                    busy={busy}
                    onPreview={(item) => preview('history', item)}
                  />
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </>
    );
  }

  return (
    <div className="space-y-4">
      <SectionHeading
        as="h2"
        className="flex items-center gap-2 text-lg"
        about="Presets"
        title={
          <>
            <Layers className="h-5 w-5 text-primary" aria-hidden="true" /> Presets
          </>
        }
      >
        Switch the AI choices in one action: preview a preset, apply it, and go back if you change
        your mind. No deploy is needed; the next AI call uses the new choices.
      </SectionHeading>
      {notice && (
        <p
          className={`rounded-md border p-3 text-sm ${NOTICE_TONE[notice.tone]}`}
          role={notice.tone === 'error' ? 'alert' : 'status'}
          data-testid="presets-notice"
        >
          {notice.text}
        </p>
      )}
      {body}
    </div>
  );
}
