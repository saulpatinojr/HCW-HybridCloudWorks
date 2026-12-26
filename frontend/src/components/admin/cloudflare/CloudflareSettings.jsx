/**
 * The Networking page's Settings tab (#1905): every zone setting Cloudflare
 * reports, one row each, saved one at a time. An on/off setting is a switch,
 * a setting with a known list of values is a choice, a number is a number
 * box, and anything else is edited as JSON. A setting Cloudflare marks as not
 * editable (often because the plan does not include it) is shown and not
 * offered for change.
 *
 * Saving needs the super admin role (RoleGate). The Save button is disabled
 * while its request is out, and a setting that can lock visitors out asks
 * first (CAREFUL_SETTINGS). A setting only the owner changes
 * (OWNER_ONLY_SETTINGS, from the status answer) says so beside it: the server
 * refuses it to an agent key, while a super admin may still change it here.
 */
import React, { useId, useMemo, useState } from 'react';
import { AlertTriangle, Loader2, Lock, Save } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading from '@/components/admin/shared/CardHeading';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import RoleGate from '@/components/admin/RoleGate';
import ConfirmModal from '@/components/admin/ConfirmModal';
import EmptyState from '@/components/admin/shared/EmptyState';
import { readCloudflareSettings, saveCloudflareSetting } from '@/lib/cloudflare';
import { whenText } from '@/components/admin/ai-engine/kodaView';
import {
  ReadGate,
  WRITE_REASON,
  useCloudflareWrite,
  useCloudflareZone,
  useZoneRead,
} from './CloudflareParts';
import useCanWrite from './useCanWrite';
import {
  CAREFUL_SETTINGS,
  SETTING_CHOICES,
  ownerOnlyReason,
  parseSettingDraft,
  settingControl,
  settingDraft,
  settingLabel,
  settingMatches,
} from './cloudflareView';

const EMPTY = Object.freeze({ settings: [] });

const SELECT_CLASS =
  'h-9 rounded-md border border-input bg-background px-2 text-sm disabled:cursor-not-allowed disabled:opacity-50';

function Control({ setting, control, draft, onDraft, disabled, describedBy }) {
  const label = settingLabel(setting.id);
  if (control === 'readonly') {
    return (
      <code className="block max-w-full whitespace-pre-wrap break-words text-xs text-muted-foreground">
        {draft}
      </code>
    );
  }
  if (control === 'switch') {
    return (
      <span className="inline-flex items-center gap-2 text-sm">
        <Switch
          checked={draft === 'on'}
          disabled={disabled}
          aria-label={label}
          aria-describedby={describedBy}
          onCheckedChange={(on) => onDraft(on ? 'on' : 'off')}
        />
        {draft}
      </span>
    );
  }
  if (control === 'select') {
    return (
      <select
        aria-label={label}
        aria-describedby={describedBy}
        className={SELECT_CLASS}
        value={draft}
        disabled={disabled}
        onChange={(event) => onDraft(event.target.value)}
      >
        {SETTING_CHOICES[setting.id].map((choice) => (
          <option key={choice} value={choice}>
            {choice}
          </option>
        ))}
      </select>
    );
  }
  if (control === 'number') {
    return (
      <Input
        aria-label={label}
        aria-describedby={describedBy}
        inputMode="numeric"
        className="h-9 w-40"
        value={draft}
        disabled={disabled}
        onChange={(event) => onDraft(event.target.value)}
      />
    );
  }
  return (
    <Textarea
      aria-label={label}
      aria-describedby={describedBy}
      className="font-mono text-xs min-h-[4.5rem]"
      value={draft}
      disabled={disabled}
      onChange={(event) => onDraft(event.target.value)}
    />
  );
}

/** The notes under a setting's name. The setting's control names each one drawn. */
function SettingNotes({ careful, ownerOnly, carefulId, ownerOnlyId }) {
  return (
    <>
      {careful && (
        <p id={carefulId} className="mt-1 flex items-start gap-1 text-xs text-warn">
          <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden="true" />
          {careful}
        </p>
      )}
      {ownerOnly && (
        <p id={ownerOnlyId} className="mt-1 flex items-start gap-1 text-xs text-muted-foreground">
          <Lock className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            <span className="font-medium text-foreground">Owner only.</span> {ownerOnly}
          </span>
        </p>
      )}
    </>
  );
}

export function SettingRow({ setting, status, busy, canWrite, onSave }) {
  const rowId = useId();
  const control = settingControl(setting);
  const original = settingDraft(control, setting.value);
  const [draft, setDraft] = useState(original);
  const [confirming, setConfirming] = useState(false);
  // A newer value from Cloudflare (after any save) starts the row afresh.
  const [seen, setSeen] = useState(original);
  if (seen !== original) {
    setSeen(original);
    setDraft(original);
  }

  let problem = '';
  let value;
  try {
    value = control === 'readonly' ? undefined : parseSettingDraft(control, draft);
  } catch (err) {
    problem = err.message;
  }
  const changed = draft !== original;
  const careful = CAREFUL_SETTINGS[setting.id];
  const ownerOnly = ownerOnlyReason(setting.id, status);
  // The control names each line that is drawn about it (the warning, the
  // owner-only reason, what is wrong with the typed value), so a screen
  // reader reads them with the control. A line that is not drawn is not named.
  const carefulId = `${rowId}-careful-hint`;
  const ownerOnlyId = `${rowId}-owner-hint`;
  const problemId = `${rowId}-error`;
  const describedBy =
    [careful && carefulId, ownerOnly && ownerOnlyId, changed && problem && problemId]
      .filter(Boolean)
      .join(' ') || undefined;

  const save = () => (careful ? setConfirming(true) : onSave(setting.id, value));

  return (
    <li
      className="py-3 grid gap-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto] sm:items-start"
      data-testid={`setting-${setting.id}`}
    >
      <div className="min-w-0">
        <p className="text-sm font-medium">{settingLabel(setting.id)}</p>
        <p className="text-xs text-muted-foreground">
          <code>{setting.id}</code>
          {setting.modifiedOn ? ` · changed ${whenText(setting.modifiedOn)}` : ''}
        </p>
        <SettingNotes
          careful={careful}
          ownerOnly={ownerOnly}
          carefulId={carefulId}
          ownerOnlyId={ownerOnlyId}
        />
      </div>
      <div className="min-w-0">
        <Control
          setting={setting}
          control={control}
          draft={draft}
          onDraft={setDraft}
          disabled={busy || !canWrite}
          describedBy={describedBy}
        />
        {control === 'readonly' && (
          <p className="mt-1 text-xs text-muted-foreground">
            Cloudflare does not allow this one to be changed on this zone’s plan.
          </p>
        )}
        {changed && problem && (
          <p id={problemId} className="mt-1 text-xs text-destructive">
            {problem}
          </p>
        )}
      </div>
      {control !== 'readonly' && (
        <RoleGate minRole="super_admin" reason={WRITE_REASON}>
          <Button
            size="sm"
            disabled={busy || !changed || Boolean(problem)}
            onClick={save}
            aria-label={`Save ${settingLabel(setting.id)}`}
          >
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
            )}
            Save
          </Button>
        </RoleGate>
      )}
      <ConfirmModal
        open={confirming}
        title={`Change ${settingLabel(setting.id)}?`}
        description={`${careful} It changes for every visitor as soon as you confirm.`}
        confirmLabel="Change it"
        busy={busy}
        onConfirm={async () => {
          await onSave(setting.id, value);
          setConfirming(false);
        }}
        onCancel={() => setConfirming(false)}
      />
    </li>
  );
}

export default function CloudflareSettings({ status = null }) {
  const zone = useCloudflareZone();
  const read = useZoneRead(readCloudflareSettings, EMPTY);
  const { busyIds, run } = useCloudflareWrite(read.refresh);
  const canWrite = useCanWrite();
  const [filter, setFilter] = useState('');
  const settings = useMemo(
    () =>
      [...(read.data?.settings ?? [])]
        .filter((setting) => typeof setting?.id === 'string')
        .sort((a, b) => a.id.localeCompare(b.id)),
    [read.data]
  );
  const shown = settings.filter((setting) => settingMatches(setting, filter));

  const onSave = (id, value) =>
    run(
      id,
      () => saveCloudflareSetting(id, value, zone),
      `${settingLabel(id)} is saved in Cloudflare.`
    );

  return (
    <ReadGate read={read} label="The zone settings" status={status}>
      <Card>
        <CardHeading title="Zone settings">
          Every setting Cloudflare reports for the zone. Change one, then press its Save; each
          setting is saved on its own, and a change reaches visitors within a minute or so. The ones
          marked with a warning can lock visitors out, so they ask first; the ones marked owner only
          are refused to an agent key. Each change is written to the audit log with its old and new
          value.
        </CardHeading>
        <CardContent className="pt-0">
          <Input
            aria-label="Filter settings"
            placeholder="Filter, for example https or cache"
            className="mb-2 max-w-sm"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
          {shown.length === 0 ? (
            <EmptyState
              compact
              variant={settings.length ? 'filtered' : 'empty'}
              title={
                settings.length
                  ? 'No setting matches that filter'
                  : 'Cloudflare reported no settings'
              }
            />
          ) : (
            <ul className="divide-y">
              {shown.map((setting) => (
                <SettingRow
                  key={setting.id}
                  setting={setting}
                  status={status}
                  busy={busyIds.has(setting.id)}
                  canWrite={canWrite}
                  onSave={onSave}
                />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </ReadGate>
  );
}
