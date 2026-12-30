/**
 * Bee: Admin Page (/admin/bee, ADR 0058)
 *
 * The Bee view of the Second Brain with a menu entry of its own, so it is one
 * press from the Creative menu. It is the same panel as the Bee button inside
 * Second Brain, for the same one account. A saved note opens in Second Brain,
 * where notes are read and edited.
 */
import React from 'react';
import { useNavigate } from 'react-router';
import PageHeader from '@/components/admin/shared/PageHeader';
import { useBrainAccess } from '@/hooks/useBrainAccess';
import BeePanel from './brain/BeePanel';
import { WorkspaceUnavailable } from './brain/WorkspaceViews';

const HELP = [
  'Everything your Bee recorded that waits for you. Only an account given access to Second Brain can open it.',
  'Keep saves a conversation in the Second Brain Inbox. Dismiss leaves it in Bee and saves nothing here.',
  'Hold words are the names that must stay out. No voice note is collected until that list has one.',
];

// The panel updates itself after a save, and this Page shows no list of notes.
const nothingToRefresh = () => {};

export default function BeePage() {
  const access = useBrainAccess();
  const navigate = useNavigate();
  if (access.loading) return <p role="status">Checking workspace access…</p>;
  if (!access.enabled) return <WorkspaceUnavailable access={access} title="Bee" />;
  return (
    <div className="space-y-6">
      <PageHeader help={HELP} />
      <BeePanel
        title="Voice notes and conversations"
        onOpen={(id) => navigate(`/admin/second-brain?item=${encodeURIComponent(id)}`)}
        onSaved={nothingToRefresh}
      />
    </div>
  );
}
