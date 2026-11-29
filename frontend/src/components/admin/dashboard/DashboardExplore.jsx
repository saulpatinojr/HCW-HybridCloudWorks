/**
 * Explore: what each part of the menu is for, as a card that pops up.
 *
 * One block per Blade (a group of Pages) after Home, each with the nav
 * registry's sentence and its Pages: the whole product explained for someone
 * who has not seen it. It used to be a section at the foot of the Dashboard,
 * on screen for every visit; it is a first-visit aid, so it now opens from a
 * button in the Dashboard's header and takes no room otherwise (#1951, owner
 * decision 2026-11-29).
 *
 * Cut to the signed-in role as the menu is (AP-F4), so it never introduces a
 * Page the menu does not offer. Choosing a Page closes the card.
 */
import React, { useState } from 'react';
import { Link } from 'react-router';
import { Compass } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { useBrainAccess } from '@/hooks/useBrainAccess';
import { visibleNavFor } from '@/config/adminNav';
import { isPlainClick } from '@/components/admin/shell/clicks';

/** One Blade: its name, its sentence, and its Pages as links. */
function ExploreBlade({ group, onChosen }) {
  const BladeIcon = group.icon;
  return (
    <section aria-label={group.label} className="rounded-xl border border-border p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <BladeIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
        {group.label}
      </h3>
      <p className="mt-1 mb-3 text-xs text-muted-foreground">{group.description}</p>
      <ul className="m-0 list-none space-y-1 p-0">
        {group.items.map((item) => {
          const Icon = item.icon;
          return (
            <li key={item.to}>
              <Link
                to={item.to}
                // A plain click goes to the Page, so the card closes. Ctrl-click
                // opens the Page in a new browser tab, and the card stays for the next.
                onClick={(event) => {
                  if (isPlainClick(event)) onChosen();
                }}
                className="flex items-start gap-2 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted motion-reduce:transition-none"
              >
                <Icon
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <span className="min-w-0">
                  <span className="font-medium">{item.label}</span>
                  <span className="block text-xs text-muted-foreground">{item.description}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The Explore button and the card it opens. */
export default function DashboardExplore({ role }) {
  const [open, setOpen] = useState(false);
  const { enabled: brainEnabled } = useBrainAccess();
  const groups = visibleNavFor(role, { brain: brainEnabled }).filter(
    (group) => group.id !== 'home'
  );
  if (groups.length === 0) return null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Compass className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          Explore
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[85dvh] max-w-3xl flex-col gap-4">
        <DialogHeader>
          <DialogTitle>Explore ContentForge</DialogTitle>
          <DialogDescription>What each part of the menu is for.</DialogDescription>
        </DialogHeader>
        <div className="grid min-h-0 grid-cols-1 gap-3 overflow-y-auto sm:grid-cols-2">
          {groups.map((group) => (
            <ExploreBlade key={group.id} group={group} onChosen={() => setOpen(false)} />
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
