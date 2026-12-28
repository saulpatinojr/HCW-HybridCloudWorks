/**
 * Host referral link — the owner's referral link for the server the Hybrid
 * Lab host is rented on, shown on the public labs pages (owner decision
 * 2026-12-05: anything unique to the owner is kept here, behind sign-in,
 * never in a public file).
 *
 * Reads and writes `cms/platform-settings/labs-public` through the shared
 * settings cycle (useSetting): a save names the version it replaces, so it
 * never writes over a newer one. The server stores an empty value (the line
 * is hidden) or a full https:// link, and the public labs pages read it from
 * GET public/labs/host-referral.
 *
 * Against a server from before this setting existed the read answers 404;
 * the card then says the setting is not available yet instead of showing
 * an error, and the rest of the Settings tab works as before.
 */
import React from 'react';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import {
  SETTING_LABELS,
  SaveRow,
  SettingSection,
  StoredState,
  useSetting,
} from '@/components/admin/platform-settings/settingShared';
import { useAuthReady } from '@/hooks/useAuthReady';
import { isHostReferralUrl } from '@/hooks/useHostReferralUrl';

export const LABS_PUBLIC_SETTING = 'labs-public';

/** What the card says while the server does not have the setting yet. */
export const NOT_AVAILABLE_YET =
  'This setting is not available yet: the server has not been updated with it. The labs pages show no referral line until it is, and nothing else on this tab is affected.';

/** Whether a typed value is one the server will take: empty, or a full https:// link. */
export const isSavableReferralUrl = (value) => {
  const link = value.trim();
  return link === '' || isHostReferralUrl(link);
};

const EXPLANATION = (
  <>
    <p>
      Your referral link for the company the lab host server is rented from. When it is set, the
      public labs pages (the labs list and each lab&apos;s own page, nowhere else) show one short
      line saying where the lab host runs, with this link. The line says plainly that it is a
      referral link and that the site earns a commission, and the link is marked as sponsored for
      search engines.
    </p>
    <p className="mb-0">
      Leave it empty to hide the line. A change reaches visitors within about five minutes.
    </p>
  </>
);

function ReferralForm({ setting }) {
  const { value, setValue, saving, meta, save } = setting;
  const typed = value?.hostReferralUrl ?? '';
  const savable = isSavableReferralUrl(typed);

  const onSubmit = (event) => {
    event.preventDefault();
    if (!savable) return;
    save({ hostReferralUrl: typed.trim() });
  };

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <StoredState meta={meta} />
      <div className="space-y-1">
        <Label htmlFor="labs-host-referral">Referral link</Label>
        <Input
          id="labs-host-referral"
          type="url"
          inputMode="url"
          placeholder="https://"
          value={typed}
          onChange={(event) => setValue({ ...(value ?? {}), hostReferralUrl: event.target.value })}
          disabled={saving}
          aria-describedby="labs-host-referral-help"
          aria-invalid={!savable}
        />
        <p
          id="labs-host-referral-help"
          className="mb-0 text-sm text-muted-foreground"
          aria-live="polite"
        >
          {savable
            ? 'A full link starting with https://, or empty to hide the line.'
            : 'This is not a link the site can show. Check it starts with https://, has no user name or password, no spaces or quotes, and is at most 2048 characters.'}
        </p>
      </div>
      <SaveRow saving={saving} disabled={!value || !savable} />
    </form>
  );
}

export default function HostReferralCard() {
  const { authReady } = useAuthReady();
  const setting = useSetting(LABS_PUBLIC_SETTING, authReady);
  const label = SETTING_LABELS[LABS_PUBLIC_SETTING];

  return (
    <Card className="space-y-3 p-4 md:p-6">
      <SectionHeading as="h2" title="Host referral link">
        {EXPLANATION}
      </SectionHeading>
      {setting.errorStatus === 404 ? (
        <p className="mb-0 text-sm text-muted-foreground" data-testid="host-referral-not-yet">
          {NOT_AVAILABLE_YET}
        </p>
      ) : (
        <SettingSection
          setting={setting}
          label={label}
          render={(loaded) => <ReferralForm setting={loaded} />}
        />
      )}
    </Card>
  );
}
