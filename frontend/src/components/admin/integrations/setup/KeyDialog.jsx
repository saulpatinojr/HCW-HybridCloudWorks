/**
 * One paste for a service that works with a key: the way to the company's
 * key page, a box for each value it needs, and one button. Saving goes to Key
 * Vault by the same route as the Keys tab. With immediate activation on, the
 * saved key is also checked with its company and put to work at once; without
 * it, the box says that the key waits, and never that it works.
 */
import React, { useState } from 'react';
import { ExternalLink, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import AdminField from '@/components/admin/shared/AdminField';

const how = (name, tool) =>
  tool
    ? `${name} gives its key only through its own program on a computer. The guide has the lines to run. Paste the key here.`
    : `${name} shows its key on its own page. Open it, copy the key and paste it here.`;

const what = (activationOn) =>
  activationOn
    ? 'Saving checks the key and puts it to work. Nobody can read it back.'
    : 'Saving keeps the key safe. The site starts using it when its server restarts, within a day. Nobody can read it back.';

/** Save each value given, then put a pair to work together: one half alone can't be checked. */
async function saveAll(items, values, actions, activationOn) {
  const given = items.filter((item) => values[item.secret]?.trim());
  for (const item of given) {
    if (!(await actions.save(item, { value: values[item.secret].trim() }))) return false;
  }
  const half = given.find(
    (item) => item.activation?.available && item.activation.checkedWith?.length
  );
  if (activationOn && half) await actions.activate(half);
  return true;
}

function PasteBoxes({ row, actions, activationOn, onClose }) {
  const { items, service, tool } = row;
  const [values, setValues] = useState({});
  const [busy, setBusy] = useState(false);
  const ready = items.some((item) => values[item.secret]?.trim());
  const submit = async (event) => {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    const saved = await saveAll(items, values, actions, activationOn);
    setBusy(false);
    // On a refusal the box stays, with what was pasted: it is the owner's own.
    if (saved) onClose();
  };
  return (
    <form onSubmit={submit} className="min-w-0 space-y-4">
      <Button asChild variant="outline" size="sm">
        <a href={service.url} target="_blank" rel="noreferrer">
          <ExternalLink className="mr-2 h-4 w-4" aria-hidden="true" />
          {tool ? 'Open the guide' : 'Open key page'}
        </a>
      </Button>
      {items.map((item) => (
        <AdminField
          key={item.secret}
          id={`setup-key-${item.secret}`}
          label={items.length === 1 ? 'Key' : item.label.replace(/^.*\s[—–]\s/, '')}
          hint={item.help}
          className="space-y-2"
        >
          <Input
            id={`setup-key-${item.secret}`}
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder="Paste it here"
            className="font-mono"
            value={values[item.secret] ?? ''}
            disabled={busy}
            onChange={(event) => setValues({ ...values, [item.secret]: event.target.value })}
          />
        </AdminField>
      ))}
      <p className="m-0 text-sm text-muted-foreground">{what(activationOn)}</p>
      <DialogFooter className="gap-2 pt-2 sm:gap-0">
        <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={!ready || busy} aria-busy={busy || undefined}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
          {activationOn ? 'Save and check' : 'Save'}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** @param {{ row: object | null }} props the service whose key is pasted, or null when shut */
export default function KeyDialog({ row, actions, activationOn, onClose }) {
  const busy = Boolean(actions.doing);
  return (
    <Dialog open={Boolean(row)} onOpenChange={(next) => !next && !busy && onClose()}>
      {row && (
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{`${row.empty ? 'Add' : 'Replace'} the ${row.name} key`}</DialogTitle>
            <DialogDescription>{how(row.name, row.tool)}</DialogDescription>
          </DialogHeader>
          <PasteBoxes row={row} actions={actions} activationOn={activationOn} onClose={onClose} />
        </DialogContent>
      )}
    </Dialog>
  );
}
