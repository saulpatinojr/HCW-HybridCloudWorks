/**
 * An agent key's tab on the Agents page (ADR 0037; it was on the AI Engine
 * until #1905): Koda's, and one more for each key the site can hold
 * (agentKeys.js). Every tab is this component,
 * over its own key's record, switches and audit trail; `agent` names the key
 * and Koda's is the default.
 *
 * Koda is the owner's content agent, run by the Muse service. It reaches the
 * site through the Agent Content API with one key. This tab is the only place
 * that key is made, switched and revoked, and the only place its value is
 * ever shown: once, right after Generate, for the owner to paste into Muse's
 * secure connector page. After that the site holds a hash and shows a hint.
 * Another key's tab (Claude Publisher's, Claude Network Guy's, Hermes's) says the
 * same with its own name and description, and says which switches its key
 * starts with. A key whose job is not drafts (Claude Network Guy's) is not
 * told about the Drafts page.
 *
 * Four cards:
 *   1. The key      state, Generate / Rotate, Revoke (super_admin), the
 *                   one-time reveal with Copy
 *   2. What Koda may do   one switch per capability (super_admin)
 *   3. Connect Muse       every value the connector form needs, none secret,
 *                         and the numbered steps
 *   4. What Koda can reach   the endpoints, grouped by capability
 *
 * Role gating is RoleGate's: an editor sees the tab and the state, and the
 * controls say they need super_admin instead of answering with a 403.
 */
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading from '@/components/admin/shared/CardHeading';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/use-toast';
import { Copy, KeyRound, Loader2, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import RoleGate from '@/components/admin/RoleGate';
import ConfirmModal from '@/components/admin/ConfirmModal';
import EmptyState from '@/components/admin/shared/EmptyState';
import useWriteGuard from '@/components/admin/shared/useWriteGuard';
import { MCP_BASE_PATH, kodaApiAddress } from '@/lib/agentContent';
import useKodaKey from './useKodaKey';
import { KODA_KEY_TAB } from './agentKeys';
import {
  agentWords,
  capabilityRows,
  connectorValues,
  endpointGroups,
  keyState,
  mcpConnectorValues,
  startingSwitches,
  whenText,
} from './kodaView';

const KODA_WORDS = agentWords(KODA_KEY_TAB);
const writeReason = (words) =>
  `Making, changing or revoking ${words.name}’s key needs the super_admin role.`;

const TONE = {
  ok: 'bg-ok-soft text-ok border-ok-border',
  danger: 'bg-bad-soft text-bad border-bad-border',
  muted: 'bg-muted text-muted-foreground border-border',
};

function StateBadge({ state }) {
  return (
    <span className={`text-xs font-medium px-2 py-0.5 rounded-full border ${TONE[state.tone]}`}>
      {state.label}
    </span>
  );
}

/**
 * The one-time reveal. The secret lives in the parent's state and nowhere
 * else; Dismiss drops it. There is no "show again".
 */
export function SecretReveal({ secret, onDismiss, words = KODA_WORDS }) {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
      toast({
        title: 'Key copied',
        description: `Paste it into ${words.secureField} now.`,
      });
    } catch {
      toast({
        title: 'Could not copy',
        description: 'Select the key and copy it by hand.',
        variant: 'destructive',
      });
    }
  };
  return (
    <div
      role="region"
      aria-label={`${words.name}'s new key`}
      className="rounded-xl border border-warn-border bg-warn-soft p-4 space-y-3"
    >
      <p className="flex items-start gap-2 text-sm font-medium text-warn">
        <ShieldAlert className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
        This is the only time the key is shown. {words.revealText}
      </p>
      <code
        data-testid="koda-secret"
        className="block break-all rounded bg-card px-3 py-2 text-sm font-mono text-foreground"
      >
        {secret}
      </code>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={copy}>
          <Copy className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
          {copied ? 'Copied' : 'Copy key'}
        </Button>
        <Button size="sm" variant="outline" onClick={onDismiss}>
          I have pasted it, hide the key
        </Button>
      </div>
    </div>
  );
}

function KeyCard({ data, busy, onGenerate, onRevoke, secret, onDismissSecret, words, intro }) {
  const state = keyState(data.key, words);
  const reason = writeReason(words);
  const [confirm, setConfirm] = useState(null); // 'rotate' | 'revoke' | null
  const generateLabel = data.key.active ? 'Rotate key' : 'Generate key';
  return (
    <Card>
      <CardHeading
        icon={KeyRound}
        title={`${words.name}’s key`}
        actions={<StateBadge state={state} />}
      >
        <p className="mb-2">{intro}</p>
        <p className="mb-0">
          Every refused call is written to the audit log without the key.{' '}
          {words.writesDrafts ? (
            <>
              Drafts {words.name} writes appear on the{' '}
              <Link to="/admin/drafts" className="underline">
                Drafts page
              </Link>{' '}
              with <code>{words.id} (agent)</code> as their author.
            </>
          ) : (
            <>
              Every change {words.name} makes is written to the audit log with{' '}
              <code>{words.id} (agent)</code> as the one who made it.
            </>
          )}
        </p>
      </CardHeading>
      <CardContent className="space-y-4 pt-0">
        {/* The key's state in one line: which key, when it was rotated and last used. */}
        <p className="text-sm text-muted-foreground">{state.sentence}</p>
        {secret && <SecretReveal secret={secret} onDismiss={onDismissSecret} words={words} />}
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
          <div>
            <dt className="text-muted-foreground">Made by</dt>
            <dd>{data.key.createdBy || '—'}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Made</dt>
            <dd>{whenText(data.key.createdAt)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Last rotated</dt>
            <dd>{whenText(data.key.rotatedAt)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Last used</dt>
            <dd>{whenText(data.key.lastUsedAt)}</dd>
          </div>
        </dl>
        <div className="flex flex-wrap gap-2">
          <RoleGate minRole="super_admin" reason={reason}>
            <Button
              size="sm"
              disabled={busy}
              onClick={() => (data.key.active ? setConfirm('rotate') : onGenerate())}
            >
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
              )}
              {generateLabel}
            </Button>
          </RoleGate>
          {data.key.active && (
            <RoleGate minRole="super_admin" reason={reason}>
              <Button
                size="sm"
                variant="destructive"
                disabled={busy}
                onClick={() => setConfirm('revoke')}
              >
                <Trash2 className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                Revoke key
              </Button>
            </RoleGate>
          )}
        </div>
        {/* What Rotate and Revoke do, beside them, as on the Developer API tab (#1951). */}
        <p className="text-xs text-muted-foreground last:mb-0">
          Rotating or revoking cuts the old key on its very next request; there is no cache in front
          of it.
        </p>
      </CardContent>
      <ConfirmModal
        open={confirm === 'rotate'}
        title={`Rotate ${words.name}’s key?`}
        description={`A new key is made and shown once. The key ${words.client} holds now stops working on its next request, so update ${words.client} straight after.`}
        confirmLabel="Rotate key"
        busy={busy}
        onConfirm={async () => {
          setConfirm(null);
          await onGenerate();
        }}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmModal
        open={confirm === 'revoke'}
        title={`Revoke ${words.name}’s key?`}
        description={`${words.name} loses access on its next request. Nothing ${words.name} wrote is changed. Generate a new key here when you want it back.`}
        confirmLabel="Revoke key"
        busy={busy}
        onConfirm={async () => {
          setConfirm(null);
          await onRevoke();
        }}
        onCancel={() => setConfirm(null)}
      />
    </Card>
  );
}

function CapabilitiesCard({ data, busyIds, onToggle, words }) {
  const rows = capabilityRows(data.capabilities, data.key.capabilities, words.switchesOnWhenMade);
  const disabled = !data.key.present;
  const reason = writeReason(words);
  return (
    <Card>
      <CardHeading title="Switches" about={`${words.name}’s switches`}>
        What {words.name} may do. Each switch is a group of endpoints (the addresses an agent
        calls). {startingSwitches(words, data.capabilities)}{' '}
        {words.writesDrafts
          ? `Deleting is not on this list and has no endpoint. Putting posts on the calendar and publishing start off; while they are off, a draft ${words.name} sends to review is published by a person, on the Review board, as every other draft is.`
          : `Deleting is not on this list and has no endpoint, whatever is switched on.`}
      </CardHeading>
      <CardContent className="divide-y pt-0">
        {rows.map((row) => (
          <div key={row.id} className="flex items-start justify-between gap-4 py-3">
            <div className="min-w-0">
              <Label htmlFor={`${words.id}-cap-${row.id}`} className="font-medium">
                {row.label}
              </Label>
              <p id={`${words.id}-cap-${row.id}-hint`} className="text-sm text-muted-foreground">
                {row.description}
              </p>
            </div>
            <RoleGate minRole="super_admin" reason={reason}>
              <Switch
                aria-describedby={`${words.id}-cap-${row.id}-hint`}
                id={`${words.id}-cap-${row.id}`}
                checked={row.on}
                disabled={disabled || busyIds.has(row.id)}
                aria-label={row.label}
                onCheckedChange={(on) => onToggle(row.id, on)}
              />
            </RoleGate>
          </div>
        ))}
        {disabled && (
          <p className="pt-3 text-xs text-muted-foreground">
            The switches apply once a key exists.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function ValueList({ values }) {
  return (
    <dl className="space-y-2 text-sm">
      {values.map((row) => (
        <div key={row.field} className="grid grid-cols-1 sm:grid-cols-[10rem_1fr] gap-x-4">
          <dt className="text-muted-foreground">{row.field}</dt>
          <dd>
            <code className="break-all">{row.value}</code>
            <span className="block text-xs text-muted-foreground">{row.note}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Claude's custom connector (ADR 0049): the MCP route, with this key as its API key. */
function McpConnectCard({ data, words }) {
  const address = kodaApiAddress(MCP_BASE_PATH);
  const values = mcpConnectorValues(address, data.limits?.requestsPerMinute ?? 120, words);
  return (
    <Card>
      <CardHeading title="Connect Claude">
        How to add {words.name} to Claude as a custom connector: every value the Add custom
        connector dialog asks for, none of them secret. The key itself goes only into{' '}
        {words.secureField}.
      </CardHeading>
      <CardContent className="space-y-4 pt-0">
        <ValueList values={values} />
        <ol className="list-decimal pl-5 space-y-1 text-sm">
          <li>Press Generate key above and keep this tab open; the key is shown once.</li>
          <li>
            In Claude, open Settings, then Connectors, and add a custom connector with the name and
            the remote MCP server URL above.
          </li>
          <li>
            For the sign-in, choose API key, paste the key, and send it as the x-api-key header.
            Then press “I have pasted it” above.
          </li>
          <li>
            In a chat, ask Claude to call get_status. A good answer names{' '}
            <code>&quot;{words.id}&quot;</code> as the agent; a refusal for the key means it was
            pasted wrong, and a refusal for a switch means that switch is off here.
          </li>
          <li>
            Check the card above: “Last used” updates within a few minutes of {words.name}’s first
            call.
          </li>
        </ol>
      </CardContent>
    </Card>
  );
}

function ConnectCard({ data, words }) {
  if (words.mcp) return <McpConnectCard data={data} words={words} />;
  const address = kodaApiAddress(data.basePath);
  const values = connectorValues(address, data.limits?.requestsPerMinute ?? 120, words);
  return (
    <Card>
      <CardHeading title={`Connect ${words.client}`}>
        How to connect {words.client} to the site: every value the connector form asks for, none of
        them secret. The key itself goes only into {words.secureField}.
      </CardHeading>
      <CardContent className="space-y-4 pt-0">
        <ValueList values={values} />
        <ol className="list-decimal pl-5 space-y-1 text-sm">
          <li>Press Generate key above and keep this tab open; the key is shown once.</li>
          <li>
            {words.koda
              ? 'In Muse, add a custom connector with the host and base URL above and API-key authentication in the Authorization header as Bearer.'
              : `Give ${words.name} the base URL above, and have it send the key in the Authorization header as Bearer.`}
          </li>
          <li>Paste the key into {words.secureField}, then press “I have pasted it” above.</li>
          <li>
            Let {words.client} make the first test call. A good answer is <code>200</code> with{' '}
            <code>&quot;agent&quot;: &quot;{words.id}&quot;</code> and the capabilities list;{' '}
            <code>401</code> means the key was pasted wrong, <code>403</code> means the switch for
            that call is off here.
          </li>
          <li>
            Check the card above: “Last used” updates within a few minutes of {words.name}’s first
            call.
          </li>
        </ol>
      </CardContent>
    </Card>
  );
}

function ReachCard({ data, words }) {
  const groups = endpointGroups(data.endpoints, data.capabilities);
  return (
    <Card>
      <CardHeading title="Agent API routes">
        What {words.name} can reach: the agent API, as it reports itself. Paths are under the base
        URL.{' '}
        {words.writesDrafts
          ? 'Drafts are the same documents the Drafts page edits: the same fields, size cap, version check and audit rows. '
          : ''}
        The admin routes the key may also call are in the next card.
      </CardHeading>
      <CardContent className="space-y-3 pt-0">
        {groups.map((group) => (
          <div key={group.id}>
            <p className="text-sm font-medium">{group.label}</p>
            <ul className="text-sm font-mono text-muted-foreground">
              {group.endpoints.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/**
 * The admin routes the key may call through the admin API (the section
 * switches above), as the API reports them: one list per section, with the
 * body limit where a route has one. Deletes are never listed because the
 * key can never delete.
 */
function AdminReachCard({ data, words }) {
  const sections = Array.isArray(data.adminAccess) ? data.adminAccess : [];
  if (sections.length === 0) return null;
  return (
    <Card>
      <CardHeading title="Admin routes">
        <span>
          What {words.name} may do in the admin. With the same key, on the admin routes under{' '}
          <code>/api/</code>, {words.name} acts as <code>{words.id} (agent)</code>.{' '}
          {words.writesDrafts
            ? 'It has an editor’s rights (a publisher’s in the Doc Vault, and as you in the Second Brain). Each section is a switch above. Nothing can be deleted, published, scheduled or unpublished; no secret or credential can be read, and no setting can be changed (settings are read-only, where the editor needs them); '
            : 'Each section is a switch above, and it reaches only the routes listed under a section that is on. Nothing can be deleted, and no secret or credential can be read; '}
          a route that is not listed answers 403 and is logged.
        </span>
      </CardHeading>
      <CardContent className="space-y-3 pt-0">
        {sections.map((section) => (
          <div key={section.id}>
            <p className="text-sm font-medium">
              {section.label}
              {section.on ? '' : ' (off)'}
            </p>
            <ul className="text-sm font-mono text-muted-foreground">
              {section.routes.map((route) => (
                <li key={`${route.method} ${route.path}`}>
                  {route.method} {route.path}
                  {route.limit ? <span className="font-sans"> ({route.limit})</span> : null}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/** What the tab says first: Koda's own sentence, or the key's own description. */
function Intro({ words, catalogue }) {
  if (words.koda) {
    return (
      <span>
        Koda is the content agent that drafts and reviews posts for the series. It signs in with the
        key on this card. It works on the Drafts stage, the published reads and the admin sections
        switched on in the card below; it cannot delete, it publishes nothing unless you turn that
        switch on, and it reaches nothing switched off.
      </span>
    );
  }
  return (
    <span>
      {words.description ||
        `${words.name} signs in with the key on this card and reaches only what its switches allow.`}{' '}
      {/* That each key has its own record, switches and audit trail is said
          once, on Overview, so this card opens without scrolling on a 360 by
          740 phone (#2054, item 10). */}
      {startingSwitches(words, catalogue)}
    </span>
  );
}

export default function KodaTab({ agent = KODA_KEY_TAB }) {
  const words = agentWords(agent);
  const { toast } = useToast();
  const { data, loaded, error, refresh, generate, setCapability, revoke } = useKodaKey(agent.id);
  const { busyIds, claim, release } = useWriteGuard();
  const [secret, setSecret] = useState(null);

  // Leaving the tab drops the secret; nothing keeps it.
  useEffect(() => () => setSecret(null), []);

  // A write that landed but whose re-read failed is still a write that
  // landed: `done` runs with the answer (for Generate, the only copy of the
  // key), and a second toast says the card may be stale.
  const run = async (id, work, done) => {
    if (!claim(id)) return;
    try {
      const { answer, refreshed } = await work();
      done?.(answer);
      if (!refreshed) {
        toast({
          title: 'Saved, but the card could not be re-read',
          description: 'Reload the tab to see the current state.',
        });
      }
    } catch (err) {
      toast({
        title: 'Nothing was changed',
        description: err?.message || 'The request failed.',
        variant: 'destructive',
      });
    } finally {
      release(id);
    }
  };

  // A failed read never hides a key that was just made: the reveal, with its
  // only copy of the secret, stays above the error until the owner dismisses it.
  if (error && !loaded) {
    return (
      <div className="space-y-4">
        {secret && <SecretReveal secret={secret} onDismiss={() => setSecret(null)} words={words} />}
        <EmptyState
          variant="error"
          title={`${words.name}’s key could not be read`}
          description={error}
          onRetry={refresh}
        />
      </div>
    );
  }
  if (!loaded) {
    return (
      <div
        className="flex justify-center py-12"
        role="status"
        aria-label={`Reading ${words.name}'s key`}
      >
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const busy = busyIds.has('key');
  return (
    <div className="space-y-4">
      {/* What the agent is and what it reaches is one press away, behind the
          question mark on the key's card, not a paragraph above it (#1951). */}
      <KeyCard
        words={words}
        intro={<Intro words={words} catalogue={data.capabilities} />}
        data={data}
        busy={busy}
        secret={secret}
        onDismissSecret={() => setSecret(null)}
        onGenerate={() =>
          run('key', generate, (answer) => {
            setSecret(answer?.secret || null);
            toast({ title: 'Key ready', description: 'Copy it now; it is shown once.' });
          })
        }
        onRevoke={() =>
          run('key', revoke, () => {
            setSecret(null);
            toast({
              title: 'Key revoked',
              description: `${words.name}’s next request is refused.`,
            });
          })
        }
      />
      <CapabilitiesCard
        words={words}
        data={data}
        busyIds={busyIds}
        onToggle={(id, on) =>
          run(
            id,
            () => setCapability(id, on),
            () => toast({ title: on ? 'Switched on' : 'Switched off', description: id })
          )
        }
      />
      <ConnectCard data={data} words={words} />
      <ReachCard data={data} words={words} />
      <AdminReachCard data={data} words={words} />
    </div>
  );
}
