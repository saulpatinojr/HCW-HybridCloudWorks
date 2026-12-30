/**
 * "New framework": start a framework from the admin Frameworks page.
 *
 * Until this button a framework could only arrive from another page (Submit
 * URLs with the Framework type, the public template form, or a piece
 * reclassified on the review page). It asks for the three things a framework
 * starts with, a title, a provider and optionally how it is organised,
 * creates a draft through the usual create route and opens it on the board.
 * No provider is chosen for the owner.
 *
 * One framework per press: see newFramework.js.
 */
import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Loader2, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import FrameworkChoice from './FrameworkChoice';
import { FRAMEWORK_PROVIDER_OPTIONS, FRAMEWORK_STRUCTURE_OPTIONS } from './frameworkChoices';
import { FRAMEWORK_WORDS as WORDS } from './frameworkWords';
import { canCreateFramework, createFramework, frameworkBoardPath } from './newFramework';

const EMPTY = { title: '', provider: '', structure: '' };

/** The box's state and its one action. `busy` also covers the moment before the board opens. */
function useNewFramework(navigate) {
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [existingId, setExistingId] = useState('');
  // A ref as well as state: two presses in one tick both see `busy` false.
  const sending = useRef(false);

  const set = (field) => (value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setExistingId('');
  };

  const submit = async (event) => {
    event.preventDefault();
    if (sending.current || !canCreateFramework(form)) return;
    sending.current = true;
    setBusy(true);
    setError('');
    setExistingId('');
    try {
      const made = await createFramework(form);
      if (made.id) {
        // Stays busy: the board is opening, and a press now must not create again.
        navigate(frameworkBoardPath(made.id));
        return;
      }
      setExistingId(made.existingId);
    } catch (err) {
      setError(err?.message || WORDS.notCreated);
    }
    sending.current = false;
    setBusy(false);
  };

  /** What the last try said is not shown again when the box is opened afresh. */
  const forget = () => {
    setError('');
    setExistingId('');
  };

  return { form, set, busy, error, existingId, submit, forget };
}

/** What went wrong, or that a piece with this title is already there, with the way to it. */
function Outcome({ error, existingId, onOpen }) {
  if (existingId) {
    return (
      <p className="text-sm" role="alert">
        {WORDS.alreadyThere}{' '}
        <Button type="button" variant="link" className="h-auto p-0" onClick={onOpen}>
          {WORDS.openIt}
        </Button>
      </p>
    );
  }
  if (!error) return null;
  return (
    <p className="text-sm text-destructive" role="alert">
      {error}
    </p>
  );
}

export default function NewFrameworkButton() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const { form, set, busy, error, existingId, submit, forget } = useNewFramework(navigate);
  const openBox = () => {
    forget();
    setOpen(true);
  };

  return (
    <>
      <Button size="sm" onClick={openBox} className="gap-1">
        <Plus className="h-4 w-4" aria-hidden="true" />
        {WORDS.newFramework}
      </Button>
      {/* Not closed while the request is out, so its answer is always seen. */}
      <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <DialogContent className="w-[calc(100%-2rem)] sm:max-w-md">
          <form onSubmit={submit} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{WORDS.newFramework}</DialogTitle>
              {/* What the box asks for, in the labels' own words, for a screen reader. */}
              <DialogDescription className="sr-only">
                {WORDS.title}, {WORDS.provider}, {WORDS.structure}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1">
              <Label htmlFor="new-framework-title">{WORDS.title}</Label>
              <Input
                id="new-framework-title"
                value={form.title}
                onChange={(event) => set('title')(event.target.value)}
                maxLength={200}
                required
              />
            </div>
            <FrameworkChoice
              id="new-framework-provider"
              label={WORDS.provider}
              value={form.provider}
              onChange={set('provider')}
              options={FRAMEWORK_PROVIDER_OPTIONS}
              emptyLabel={WORDS.noProvider}
              required
            />
            <FrameworkChoice
              id="new-framework-structure"
              label={WORDS.structure}
              value={form.structure}
              onChange={set('structure')}
              options={FRAMEWORK_STRUCTURE_OPTIONS}
              emptyLabel={WORDS.noStructure}
            />
            <Outcome
              error={error}
              existingId={existingId}
              onOpen={() => navigate(frameworkBoardPath(existingId))}
            />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
                {WORDS.cancel}
              </Button>
              <Button type="submit" disabled={busy || !canCreateFramework(form)}>
                {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden="true" />}
                {WORDS.create}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
