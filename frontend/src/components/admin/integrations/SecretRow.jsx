/**
 * One key on the Keys tab. Folded, it says what the key is, where it stands
 * and when it was last checked, with its buttons. Opened, it has the box for
 * a new value and everything else the site knows about the key.
 *
 * ## What this row will not show you
 *
 * A credential value. Not masked, not the last four characters. No answer of
 * the API carries one, so there is nothing here to render even if someone
 * tried. What you get is a light. The dots on a key kept elsewhere are drawn,
 * not derived: they are the same for every key.
 */

import React, { useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ChevronDown, FlaskConical, Loader2, Save, Wand2, Zap } from 'lucide-react';
import { StateDot, presentationOf, relativeTime } from './StateDot';
import { ReplaceElsewhere, SecretDetails } from './SecretDetails';

/** Long enough that a stuck save is noticed; the row says the word, not only a spinner. */
function Working({ children }) {
  return (
    <span className="inline-flex items-center gap-2 font-medium text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" />
      {children}
    </span>
  );
}

/**
 * The state line under a credential's name.
 *
 * A WRITE IS SLOW AND THE PAGE MUST SAY SO. While `busy` or `activating`, the
 * state is replaced by what is happening: the old status is about to stop
 * being true, and beside a spinner it reads as the new one.
 */
function SecretStateLine({ item, busy, activating, validation }) {
  if (busy) return <Working>Saving…</Working>;
  if (activating) return <Working>Checking the key…</Working>;
  const presentation = presentationOf(item.state);
  return (
    <>
      <span className="font-medium">{presentation.label}</span>
      {item.state === 'failing' && item.lastFailStatus ? (
        <span className="text-muted-foreground"> · HTTP {item.lastFailStatus}</span>
      ) : null}
      {item.state === 'failing' && item.lastFailDetail ? (
        // The reason. `HTTP 401` alone sent two days into reminting a key
        // that a sentence would have exonerated or condemned (#463, #358).
        <span className="text-muted-foreground"> — {item.lastFailDetail}</span>
      ) : null}
      <span className="text-muted-foreground">
        {' '}
        · {validationWords(validation, item.reference)}
      </span>
    </>
  );
}

/** "Checked 2 h ago: passed", or that nothing has checked it. */
function validationWords(validation, reference) {
  if (!validation) return reference ? 'the Agent Vault has not been tested' : 'never checked';
  if (reference) {
    // The test asks the vault, not this key: say what was tested, not more.
    return `the Agent Vault ${validation.ok ? 'answered' : 'failed its test'} ${relativeTime(validation.at)}`;
  }
  return `checked ${relativeTime(validation.at)}: ${validation.ok ? 'passed' : 'failed'}`;
}

/** The box a new value is pasted into, with Save and, for our own keys, Generate. */
function PasteForm({ item, busy, onSubmit, helpId, inputRef }) {
  const [value, setValue] = useState('');

  const submit = async (payload) => {
    const ok = await onSubmit(item.secret, payload);
    // Clear on success only. On a rejection the operator usually wants to see
    // what they pasted: it is their own input in their own field.
    if (ok) {
      setValue('');
      inputRef.current?.blur();
    }
  };

  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        // The SAME guard the Save button carries: Enter reaches this handler too.
        if (!value.trim()) return;
        submit({ value });
      }}
    >
      <Input
        ref={inputRef}
        type="password"
        value={value}
        autoComplete="off"
        spellCheck={false}
        disabled={busy}
        placeholder={item.state === 'never' ? 'Paste key' : 'Paste to rotate'}
        onChange={(event) => setValue(event.target.value)}
        className="w-full font-mono sm:w-80"
        aria-label={`New value for ${item.label}`}
        aria-describedby={helpId}
      />
      {/* A real submit button, because Enter is not a control on a phone. */}
      <Button
        type="submit"
        size="sm"
        disabled={busy || !value.trim()}
        aria-label={busy ? `Saving ${item.label}` : `Save ${item.label}`}
        title={busy ? 'Saving…' : `Save this value to ${item.secret}`}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
      </Button>
      {item.generatable ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => submit({ generate: true })}
          aria-label={`Generate a value for ${item.label}`}
          title="Make a random value. This key is made here and comes from no service."
        >
          <Wand2 className="h-4 w-4" />
        </Button>
      ) : null}
    </form>
  );
}

/** A saved key that is not in use yet, or was refused, can be activated. */
const canActivate = (item) =>
  item.activation?.available === true &&
  (['pending', 'failing'].includes(item.state) || (item.state === 'never' && item.lastWriteAt));

function RowActions({ item, busy, activating, testing, onActivate, onTest, onReplace }) {
  const blocked = busy || activating;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {onActivate && canActivate(item) ? (
        <Button
          size="sm"
          disabled={blocked}
          onClick={() => onActivate(item)}
          aria-label={`Activate ${item.label} now`}
          title="Check this key with its service, and use it at once if it is accepted"
        >
          {activating ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Zap className="mr-2 h-4 w-4" />
          )}
          Activate now
        </Button>
      ) : null}
      {onTest && item.testedByIds?.length ? (
        <Button
          size="sm"
          variant="outline"
          disabled={blocked || testing}
          onClick={() => onTest(item)}
          aria-label={`Test connection for ${item.label}`}
          title={`Runs the ${item.testedBy.join(' and ')} test with the key in use now`}
        >
          {testing ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <FlaskConical className="mr-2 h-4 w-4" />
          )}
          Test connection
        </Button>
      ) : null}
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={onReplace}
        aria-label={`${item.state === 'never' ? 'Add' : 'Replace'} ${item.label}`}
      >
        {item.state === 'never' ? 'Add key' : 'Replace key'}
      </Button>
    </div>
  );
}

/** One key: folded to what matters, with a chevron for the rest. */
export function SecretRow({
  item,
  onSubmit,
  busy = false,
  activating = false,
  testing = false,
  onActivate = null,
  onTest = null,
  validation = null,
  defaultOpen = false,
}) {
  const [open, setOpen] = useState(defaultOpen);
  const detailsId = useId();
  // The box for the new value names the line that says what the key is for.
  const helpId = useId();
  const inputRef = useRef(null);

  const replace = () => {
    setOpen(true);
    // After the box is drawn. A key kept elsewhere has no box to go to.
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  return (
    <div className="border-b border-border/60 py-3 last:border-0" data-key={item.secret}>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-4">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className="mt-2">
            <StateDot state={item.state} />
          </span>
          <div className="min-w-0">
            <h3 className="mb-0 text-base font-medium">{item.label}</h3>
            {item.type ? (
              <p className="mb-0 mt-0.5 text-sm text-muted-foreground">
                {[...new Set([item.vendor, item.service, item.type])].join(' · ')}
              </p>
            ) : null}
            <p className="mb-0 mt-1 text-sm">
              <SecretStateLine
                item={item}
                busy={busy}
                activating={activating}
                validation={validation}
              />
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center justify-between gap-2">
          <RowActions
            item={item}
            busy={busy}
            activating={activating}
            testing={testing}
            onActivate={onActivate}
            onTest={onTest}
            onReplace={replace}
          />
          <Button
            size="icon-sm"
            variant="ghost"
            aria-expanded={open}
            aria-controls={detailsId}
            aria-label={`Details of ${item.label}`}
            onClick={() => setOpen(!open)}
          >
            <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} />
          </Button>
        </div>
      </div>

      <div
        id={detailsId}
        hidden={!open}
        className="mt-3 space-y-3 text-sm text-muted-foreground sm:ml-6"
      >
        <p id={helpId} className="mb-0">
          {item.help}
        </p>
        {item.reference ? (
          <ReplaceElsewhere item={item} />
        ) : (
          <PasteForm
            item={item}
            busy={busy || activating}
            onSubmit={onSubmit}
            helpId={helpId}
            inputRef={inputRef}
          />
        )}
        <SecretDetails item={item} />
      </div>
    </div>
  );
}
