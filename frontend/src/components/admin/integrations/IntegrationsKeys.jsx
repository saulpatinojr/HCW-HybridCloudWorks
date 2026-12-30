/**
 * Keys tab — every Key Vault credential in the catalogue, in one place (#570),
 * with the Agent Vault's lab-host keys listed beside the site's own.
 *
 * A row is folded to its name, vendor, service, type, light and last check,
 * and opens for the rest (SecretRow). The filters above are keysModel.js's.
 * Saving is a PUT to `cms/secrets` with `{ secret, value }` or
 * `{ secret, generate: true }`, as it always was. "Activate now" is a second
 * step the server offers only while its switch is on (ADR 0059); a server
 * that does not know it sends no `activation`, and the tab then has neither
 * the switch nor the button.
 *
 * ## What this tab will not show you
 *
 * A credential value. No answer carries one, so there is nothing to render. A
 * row renders the fields it names and nothing else, so even a value that
 * somehow arrived in the response would not reach the screen.
 *
 * ## Race-safety
 *
 * The status read is generation-guarded (useSecretStatus) and a failed refresh
 * clears the rows rather than leaving lights that are no longer true. One
 * change at a time (useKeyActions).
 */

import React, { useEffect, useId, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading, { SectionHeading } from '@/components/admin/shared/CardHeading';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { RefreshCw } from 'lucide-react';
import { EMPTY_FILTERS, buildKeyRows, lastValidation, matches } from './keysModel';
import KeysFilters from './KeysFilters';
import { SecretRow } from './SecretRow';
import useKeyActions from './useKeyActions';
import useSecretStatus from './useSecretStatus';
import { TabError, TabLoading } from './TabNotice';

function KeyGroup({ group, renderRow }) {
  const rows = group.items.map(renderRow);
  if (group.other) {
    return (
      <Card>
        <CardHeading title={group.title}>{group.blurb}</CardHeading>
        <CardContent className="pt-0">{rows}</CardContent>
      </Card>
    );
  }
  return (
    <section className="space-y-2" aria-label={group.title}>
      <SectionHeading as="h2" className="text-lg" title={group.title}>
        {group.blurb}
      </SectionHeading>
      <Card className="px-4">{rows}</Card>
    </section>
  );
}

function OtherCredentials({ groups, renderRow }) {
  if (!groups.length) return null;
  return (
    <section className="space-y-3">
      <SectionHeading as="h2" className="text-lg" title="Other credentials">
        Keys whose group this page does not know about yet.
      </SectionHeading>
      {groups.map((group) => (
        <KeyGroup key={group.id} group={group} renderRow={renderRow} />
      ))}
    </section>
  );
}

/**
 * What the Keys tab does with a value, where the names come from and what
 * "not set" means, behind the question mark beside the heading (#1951). Kept
 * short on purpose: the card must fit a small phone (360 by 740) without
 * scrolling inside itself.
 */
function KeysExplanation() {
  return (
    <>
      <p className="mb-2">
        Paste a key and save it. It goes straight to Key Vault, and nobody can read it back here.
      </p>
      <p className="mb-2">
        The names come from the server’s settings in <code>infra/functionapp.tf</code>. To add one,
        add its reference there in the same change that teaches the code to read it.
      </p>
      <p className="mb-0">
        <strong>Disabled (not set)</strong> means nobody has saved a key, or the server can’t read
        it from Key Vault. The site can’t tell which, so both look the same.
      </p>
    </>
  );
}

/** The switch for "Activate now". What it lets the server do is said beside it, not hidden. */
function ActivationSwitch({ activation, busy, onChange }) {
  const id = useId();
  if (!activation) return null;
  return (
    <Card className="flex items-start gap-4 p-4">
      <Switch
        id={id}
        checked={activation.enabled}
        disabled={busy}
        onCheckedChange={onChange}
        aria-describedby={`${id}-help`}
      />
      <div className="min-w-0 text-sm">
        <label htmlFor={id} className="font-medium">
          Immediate activation: {activation.enabled ? 'on' : 'off'}
        </label>
        <p id={`${id}-help`} className="mb-0 mt-1 text-muted-foreground">
          {activation.enabled
            ? 'A saved key is checked with its service and used at once. Turn this off to go back to waiting for the server to restart. Keys in use stay in use.'
            : 'A saved key waits until the server next restarts. Turn this on to check and use it at once. The server then reads that one key from Key Vault itself; the key is still never shown.'}
        </p>
      </div>
    </Card>
  );
}

export default function IntegrationsKeys({ tests = null }) {
  const { data, loading, error, reload } = useSecretStatus();
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const activation = data?.activation ?? null;
  const actions = useKeyActions({ reload, tests, activationOn: activation?.enabled === true });
  const { doing } = actions;

  const ensurePersisted = tests?.ensurePersisted;
  useEffect(() => ensurePersisted?.(), [ensurePersisted]);

  const groups = buildKeyRows({ sections: data?.sections ?? [], secrets: data?.secrets ?? [] });
  const rows = groups.flatMap((group) => group.items);
  const visible = groups
    .map((group) => ({ ...group, items: group.items.filter((row) => matches(row, filters)) }))
    .filter((group) => group.items.length > 0);
  const shown = visible.reduce((total, group) => total + group.items.length, 0);

  const isDoing = (kind, item) => doing?.kind === kind && doing.secret === item.secret;
  const renderRow = (item) => (
    <SecretRow
      key={item.secret}
      item={item}
      onSubmit={(_secret, payload) => actions.save(item, payload)}
      busy={isDoing('save', item)}
      activating={isDoing('activate', item)}
      testing={Boolean(item.testedByIds?.some((id) => tests?.testing.has(id)))}
      onActivate={activation?.enabled ? actions.activate : null}
      onTest={actions.test}
      validation={lastValidation(item, tests?.persisted)}
    />
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <SectionHeading as="h2" className="text-lg" title="Key Vault keys">
          <KeysExplanation />
        </SectionHeading>
        <Button variant="outline" size="sm" onClick={reload}>
          <RefreshCw className="mr-2 h-4 w-4" /> Refresh
        </Button>
      </div>

      {loading && !data ? <TabLoading>Reading key status…</TabLoading> : null}
      <TabError message={error} onRetry={reload} />

      <ActivationSwitch
        activation={activation}
        busy={Boolean(doing)}
        onChange={actions.setActivation}
      />
      {data ? (
        <KeysFilters rows={rows} shown={shown} filters={filters} onChange={setFilters} />
      ) : null}

      {data && rows.length > 0 && shown === 0 ? (
        <p className="py-6 text-center text-muted-foreground">
          No key matches all of these filters. Untick one, or clear them all.
        </p>
      ) : null}
      {visible
        .filter((group) => !group.other)
        .map((group) => (
          <KeyGroup key={group.id} group={group} renderRow={renderRow} />
        ))}
      <OtherCredentials groups={visible.filter((group) => group.other)} renderRow={renderRow} />
    </div>
  );
}
