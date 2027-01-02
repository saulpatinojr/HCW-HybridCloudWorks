/** Now: what each agent says it is working on, and what it may do. */
import React from 'react';
import { Card, CardContent } from '@/components/ui/card';
import AdminLink from '@/components/admin/shared/AdminLink';
import CardHeading from '@/components/admin/shared/CardHeading';
import EmptyState from '@/components/admin/shared/EmptyState';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { relativeTime } from '@/components/admin/shared/relativeTime';
import { tabHref } from './tabs';
import { NoteText } from './VaultParts';
import { agentName, agentStatus } from './vaultView';

function AgentCard({ control, state, note, modified }) {
  const name = agentName(state.agent);
  const age = relativeTime(modified);
  return (
    <Card>
      <CardHeading
        title={name}
        badge={<StatusBadge status={agentStatus(control, state)} />}
        actions={
          <AdminLink to={tabHref('controls')} aria-label={`Change what ${name} may do`}>
            Change
          </AdminLink>
        }
      />
      <CardContent className="space-y-4 pt-0">
        {age && <p className="text-sm text-muted-foreground">Changed {age}</p>}
        {note ? (
          <NoteText>{note.body}</NoteText>
        ) : (
          <EmptyState compact title={`${name} has no Now note yet`} />
        )}
      </CardContent>
    </Card>
  );
}

export default function VaultNow({ vault }) {
  const noteOf = (agent) => vault.now.find((entry) => entry.agent === agent)?.note ?? null;
  const modifiedOf = (agent) =>
    vault.changed.find(({ path }) => path === `${agent}/Now.md`)?.modified ?? null;
  // A server from before Gemini could write marks it `readsOnly` and never reads its Now
  // note, so the page can't say whether there is one. Its state is on the Controls tab.
  const agents = vault.control.agents.filter(({ readsOnly }) => !readsOnly);
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      {agents.map((state) => (
        <AgentCard
          key={state.agent}
          control={vault.control}
          state={state}
          note={noteOf(state.agent)}
          modified={modifiedOf(state.agent)}
        />
      ))}
    </div>
  );
}
