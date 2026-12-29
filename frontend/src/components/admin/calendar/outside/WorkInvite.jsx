/**
 * The optional invitation to the owner's work address
 * (functions/src/lib/outlook-calendar/invites.js). Off until it is switched
 * on here. The address is kept on the server as a setting and nowhere else.
 */
import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import AdminField from '@/components/admin/shared/AdminField';

export default function WorkInvite({ invite, busy, onSave }) {
  const [address, setAddress] = useState(invite.address);
  const changed = address.trim() !== invite.address;
  const save = (enabled) => onSave({ invite: { enabled, address: address.trim() } });
  return (
    <section aria-labelledby="work-invite" className="rounded-xl border bg-card p-6">
      <div className="flex items-start justify-between gap-6">
        <div>
          <h3 id="work-invite" className="type-card-title m-0">
            Invite my work address
          </h3>
          <p className="m-0 mt-1 text-muted-foreground">
            Coworkers can still book over a feed. An ordinary invitation for each talk and exam puts
            it on your main work calendar, where they see that you’re busy once you accept.
          </p>
        </div>
        <Switch
          checked={invite.enabled}
          onCheckedChange={save}
          disabled={busy || (!invite.enabled && !address.trim())}
          aria-labelledby="work-invite"
        />
      </div>
      <form
        className="mt-4 flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          save(invite.enabled);
        }}
      >
        <AdminField
          id="work-address"
          label="Work email address"
          hint="Type it before you switch this on. Outlook sends the invitations, from your own account."
          className="min-w-0 flex-1 space-y-2"
          plainLabel
          labelClassName="font-semibold"
        >
          <input
            id="work-address"
            type="email"
            autoComplete="off"
            className="site-field"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
          />
        </AdminField>
        <Button type="submit" variant="outline" disabled={busy || !changed}>
          Save the address
        </Button>
      </form>
    </section>
  );
}
