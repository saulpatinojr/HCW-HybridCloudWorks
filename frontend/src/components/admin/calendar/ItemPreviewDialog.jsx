/**
 * One calendar item, opened: what it is, when, its status, and the actions
 * its kind allows (ADR 0033 Amplify slice).
 *
 *   content     Edit (editor) · Open (queue) · Reschedule · Unschedule · Share
 *               (Social compose with ?contentId=) · failed: Retry on Publish
 *   social      Edit caption · Reschedule · Duplicate (compose with the same
 *               content) · Cancel (deletes the record and its Publer post)
 *   newsletter  Open the issue in the Newsletter hub (cancel and reschedule
 *               live there, beside the preview)
 *   alert       The owner's own alert: Done or Reopen · Snooze · Open link ·
 *               Edit · Delete (calendar-alerts/AlertPreviewBody.jsx). Not
 *               content: it is never rescheduled, published or posted.
 *   booking     Open it in Outlook, where it is moved or cancelled
 *   everything else  Open its hub
 *
 * Beside the calendar it is a card (ItemPanel); where there is no room, a
 * dialog. Both hold the same body.
 *
 * Destructive actions confirm first. Every action the dialog performs is
 * reported back through `onDone`, which refetches.
 */
import React, { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import ConfirmModal from '@/components/admin/ConfirmModal';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { useToast } from '@/components/ui/use-toast';
import {
  CalendarClock,
  CalendarX,
  Copy,
  ExternalLink,
  Loader2,
  Pencil,
  RotateCcw,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import RoleGate from '@/components/admin/RoleGate';
import AlertPreviewBody from '@/components/admin/calendar-alerts/AlertPreviewBody';
import { deleteSocialPost, patchSocialPost, unscheduleContent } from './calendarApi';
import OutsideLine from './outside/OutsideLine';
import { lookOf } from '@/lib/calendarLook';
import { otherDayWords } from '@/lib/certRetirements';
import { formatIsoDate } from '@/lib/certStatus';
import { trackerHref } from '@/lib/itemLinks';
import { satisfiesRole } from '@/config/adminNav';
import { useAdminRole } from '@/hooks/useAdminRole';
import {
  browserTimeZone,
  itemStatus,
  kindMeta,
  overlapsOf,
  socialComposeHref,
  whenWords,
} from './calendarModel';

/** `YYYY-MM-DDTHH:MM` local, for a datetime-local input. */
function localInputValue(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** The PATCH body for a social edit, or `{ error }`; empty when nothing changed. */
export function socialPatchBody(item, { caption, when, canMove }) {
  const body = {};
  if (caption.trim() !== (item.meta?.caption || item.title || '')) body.caption = caption.trim();
  if (canMove && when && new Date(when).toISOString() !== new Date(item.start).toISOString()) {
    if (new Date(when).getTime() <= Date.now()) {
      return { error: 'That time has passed. Pick a time in the future.' };
    }
    body.scheduledAt = new Date(when).toISOString();
  }
  return { body };
}

function SocialEditor({ item, onDone, onClose }) {
  const { toast } = useToast();
  const [caption, setCaption] = useState(item.meta?.caption || item.title || '');
  const [when, setWhen] = useState(localInputValue(item.start));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canMove = item.status === 'scheduled';

  const save = async (event) => {
    event.preventDefault();
    const patch = socialPatchBody(item, { caption, when, canMove });
    if (patch.error) {
      setError(patch.error);
      return;
    }
    if (Object.keys(patch.body).length === 0) {
      onClose();
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await patchSocialPost(item.sourceId, patch.body);
      toast({
        title: 'Post updated',
        description:
          res?.publer?.push === 'change-feed'
            ? 'Publer is being updated now.'
            : 'Publer has not reported this post yet; the next sync carries the change.',
      });
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-3">
      <div className="space-y-2">
        <Label htmlFor="cal-social-caption">Caption</Label>
        <Textarea
          id="cal-social-caption"
          rows={4}
          maxLength={5000}
          value={caption}
          onChange={(event) => setCaption(event.target.value)}
        />
      </div>
      {canMove && (
        <div className="space-y-2">
          <Label htmlFor="cal-social-when">Posts at ({browserTimeZone()})</Label>
          <Input
            id="cal-social-when"
            type="datetime-local"
            value={when}
            onChange={(event) => setWhen(event.target.value)}
          />
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DialogFooter className="gap-2 sm:gap-0">
        <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
          Back
        </Button>
        <Button type="submit" disabled={busy || !caption.trim()}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}

/** A link styled as a button. */
function LinkAction({ to, icon: Icon, children, primary = false }) {
  return (
    <Button asChild variant={primary ? 'default' : 'outline'} size="sm" className="gap-2">
      <Link to={to}>
        <Icon className="h-4 w-4" /> {children}
      </Link>
    </Button>
  );
}

/** A content item's actions, the two schedule writes gated so an editor on the calendar learns their role before the round trip. */
function ContentActions({ item, busy, onReschedule, onUnschedule }) {
  const pending = item.status !== 'published';
  return (
    <>
      <LinkAction to={`/admin/editor/${encodeURIComponent(item.sourceId)}`} icon={Pencil}>
        Edit
      </LinkAction>
      <LinkAction to={item.href} icon={ExternalLink}>
        Open
      </LinkAction>
      <LinkAction to={socialComposeHref(item.sourceId)} icon={Share2}>
        Schedule social
      </LinkAction>
      {/* saveContentSchedule and unscheduleContent are publisher
          (lib/content-workflow/schedule.js); the calendar itself is editor. */}
      {pending && (
        <RoleGate minRole="publisher" reason="Changing the publish time needs the publisher role.">
          <Button
            variant="outline"
            size="sm"
            className="gap-2"
            onClick={onReschedule}
            disabled={busy}
          >
            <CalendarClock className="h-4 w-4" /> Reschedule
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="gap-2"
            onClick={onUnschedule}
            disabled={busy}
          >
            <CalendarX className="h-4 w-4" /> Unschedule
          </Button>
        </RoleGate>
      )}
      {item.status === 'failed' && (
        <LinkAction to="/admin/publish" icon={RotateCcw} primary>
          Retry on Publish
        </LinkAction>
      )}
    </>
  );
}

function SocialActions({ item, busy, onEdit, onCancel }) {
  const pending = item.status !== 'published';
  return (
    <>
      {pending && (
        <Button variant="outline" size="sm" className="gap-2" onClick={onEdit} disabled={busy}>
          <Pencil className="h-4 w-4" /> Edit / reschedule
        </Button>
      )}
      <LinkAction to={socialComposeHref(item.meta?.contentId)} icon={Copy}>
        Duplicate
      </LinkAction>
      <LinkAction to={item.href} icon={ExternalLink}>
        Open queue
      </LinkAction>
      {pending && (
        <Button
          variant="destructive"
          size="sm"
          className="gap-2"
          onClick={onCancel}
          disabled={busy}
        >
          <Trash2 className="h-4 w-4" /> Cancel post
        </Button>
      )}
    </>
  );
}

/** A certification a provider is retiring: add the exam on the Cert tracker, or read what the provider says. */
function RetirementActions({ item, label }) {
  const { vendorUrl } = item.meta || {};
  // The Cert tracker is the owner's alone, so nobody else is sent there.
  const role = useAdminRole();
  const owner = role === null || satisfiesRole(role, 'super_admin');
  return (
    <>
      {owner && (
        <LinkAction to={trackerHref(null)} icon={CalendarClock} primary>
          Add an exam date
        </LinkAction>
      )}
      {vendorUrl ? (
        <Button asChild variant="outline" size="sm" className="gap-2">
          <a href={vendorUrl} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="h-4 w-4" /> Read the provider’s page
          </a>
        </Button>
      ) : null}
      <LinkAction to={item.href} icon={ExternalLink}>
        {label}
      </LinkAction>
    </>
  );
}

/** A meeting booked with the owner: Outlook has it, and only its settings are here. */
function BookingActions({ item }) {
  const { link } = item.meta || {};
  return (
    <>
      {link ? (
        <Button asChild size="sm" className="gap-2">
          <a href={link} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="h-4 w-4" /> Open in Outlook
          </a>
        </Button>
      ) : null}
      <LinkAction to={item.href} icon={CalendarClock}>
        Bookings settings
      </LinkAction>
    </>
  );
}

/** What the one link of a kind with a page of its own says. */
const OPEN_WORDS = Object.freeze({
  newsletter: 'Open the issue',
  speaking: 'Open the talk',
  opportunity: 'Open Events to apply to',
  exam: 'Open the exam',
  voucher: 'Open the voucher',
  certification: 'Open the certification',
  'cert-retirement': 'Open the Learn page',
  attend: 'Open the event',
  'attend-deadline': 'Open the event',
});

function Actions({ item, busy, onReschedule, onEdit, onConfirm }) {
  if (item.kind === 'content') {
    return (
      <ContentActions
        item={item}
        busy={busy}
        onReschedule={() => onReschedule(item)}
        onUnschedule={() => onConfirm('unschedule')}
      />
    );
  }
  if (item.kind === 'social') {
    return (
      <SocialActions
        item={item}
        busy={busy}
        onEdit={onEdit}
        onCancel={() => onConfirm('cancel-social')}
      />
    );
  }
  if (item.kind === 'booking') return <BookingActions item={item} />;
  const label = OPEN_WORDS[item.kind] || `Open ${kindMeta(item.kind).label}`;
  if (item.kind === 'cert-retirement') return <RetirementActions item={item} label={label} />;
  return (
    <LinkAction to={item.href} icon={ExternalLink}>
      {label}
    </LinkAction>
  );
}

/** What the item is: its status, and what else is known of it. */
function ItemFacts({ item }) {
  const { meta = {} } = item;
  const also = [meta.provider, meta.platforms?.join(', '), meta.contentStatus?.replace(/_/g, ' ')];
  const facts = [
    ['With', meta.guest],
    ['What', meta.topic],
    ['Where', meta.location || meta.city],
    ['Pays for', meta.covers],
    [
      `Last day to take it${meta.inEnglish ? ' in English' : ''}`,
      meta.retiresOn ? formatIsoDate(meta.retiresOn) : null,
    ],
    ['Another last day on the provider’s page', otherDayWords(meta.otherDay)],
    // A talk the owner has switched off, or that is not accepted, is on no public page.
    [
      'Visitors',
      item.kind === 'speaking' && meta.hidden ? 'Switched off on your Speaking page' : null,
    ],
  ].filter(([, value]) => typeof value === 'string' && value);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <StatusBadge status={itemStatus(item)} />
        {also.filter(Boolean).map((words) => (
          <span key={words} className="text-muted-foreground">
            {words}
          </span>
        ))}
      </div>
      {facts.length > 0 && (
        <dl className="m-0 space-y-3">
          {facts.map(([name, value]) => (
            <div key={name}>
              <dt className="text-sm text-muted-foreground">{name}</dt>
              <dd className="m-0 font-medium">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <OutsideLine item={item} />
    </>
  );
}

/** The things that take time at the same hours. */
function Overlaps({ item, items }) {
  const others = overlapsOf(item, items);
  if (others.length === 0) return null;
  return (
    <p className="m-0 rounded-md bg-warn-soft px-4 py-3 font-medium text-warn">
      {others.map((other) => `Overlaps ${other.title}, ${whenWords(other).hours}.`).join(' ')}
    </p>
  );
}

/** Everything about an item below its name: facts, warnings and what can be done with it. */
function ItemBody({ item, items, onClose, onDone, onReschedule }) {
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(null); // 'unschedule' | 'cancel-social'
  const [busy, setBusy] = useState(false);

  const run = async (label, action, done) => {
    setBusy(true);
    try {
      await action();
      toast({ title: label, description: done });
      onDone();
    } catch (err) {
      toast({ title: `${label} failed`, description: err.message, variant: 'destructive' });
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  return (
    <>
      <Overlaps item={item} items={items} />
      <ItemFacts item={item} />

      {item.meta?.error && (
        <p
          role="alert"
          className="m-0 rounded-md border border-bad-border bg-bad-soft px-3 py-2 text-sm text-bad"
        >
          {item.meta.error}
        </p>
      )}

      {item.kind === 'social' && item.meta?.url && (
        <p className="m-0 truncate text-sm text-muted-foreground" title={item.meta.url}>
          {item.meta.url}
        </p>
      )}

      {item.kind === 'alert' && <AlertPreviewBody item={item} onDone={onDone} onClose={onClose} />}
      {item.kind !== 'alert' &&
        (editing ? (
          <SocialEditor item={item} onDone={onDone} onClose={() => setEditing(false)} />
        ) : (
          <div className="flex flex-wrap gap-2">
            <Actions
              item={item}
              busy={busy}
              onReschedule={onReschedule}
              onEdit={() => setEditing(true)}
              onConfirm={setConfirm}
            />
          </div>
        ))}

      <ConfirmModal
        open={confirm === 'unschedule'}
        title="Unschedule this content?"
        description="The publish time is cleared. The content keeps its status and goes back to Waiting for a date."
        confirmLabel="Unschedule"
        destructive={false}
        onCancel={() => setConfirm(null)}
        onConfirm={() =>
          run(
            'Unscheduled',
            () => unscheduleContent(item.sourceId),
            `“${item.title}” is waiting for a date again.`
          )
        }
      />
      <ConfirmModal
        open={confirm === 'cancel-social'}
        title="Cancel this social post?"
        description="The record is deleted here and the post is removed from Publer when Publer has it. This cannot be undone."
        confirmLabel="Cancel post"
        onCancel={() => setConfirm(null)}
        onConfirm={() =>
          run(
            'Post canceled',
            () => deleteSocialPost(item.sourceId),
            'The post is gone from the queue.'
          )
        }
      />
    </>
  );
}

/** The kind, in words beside its colour. */
const KindLine = ({ item }) => (
  <span className={`flex items-center gap-2 text-sm font-semibold ${lookOf(item)}`}>
    <i className="cal-square" aria-hidden="true" />
    {kindMeta(item.kind).label}
  </span>
);

/** The item as a dialog, where there is no room beside the calendar. */
export default function ItemPreviewDialog({ item, items = [], onClose, onDone, onReschedule }) {
  if (!item) return null;
  const when = whenWords(item);
  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <KindLine item={item} />
          <DialogTitle>{item.title}</DialogTitle>
          <DialogDescription>
            {when.day}, {when.hours} ({browserTimeZone()})
          </DialogDescription>
        </DialogHeader>
        <ItemBody
          key={item.id}
          item={item}
          items={items}
          onClose={onClose}
          onDone={onDone}
          onReschedule={onReschedule}
        />
      </DialogContent>
    </Dialog>
  );
}

/** The item as a card beside the calendar. */
export function ItemPanel({ item, items = [], onClose, onDone, onReschedule }) {
  const when = whenWords(item);
  return (
    <section
      aria-live="polite"
      aria-label={item.title}
      className="space-y-4 rounded-xl border bg-card p-6"
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <KindLine item={item} />
          <Button
            variant="ghost"
            size="icon-sm"
            className="-mr-2 -mt-2"
            onClick={onClose}
            aria-label="Close"
          >
            <X className="h-6 w-6" aria-hidden="true" />
          </Button>
        </div>
        <h2 className="type-section-title m-0 break-words">{item.title}</h2>
        <p className="m-0 mt-2 text-lg font-medium">
          {when.day}
          <br />
          {when.hours}
        </p>
      </div>
      <ItemBody
        key={item.id}
        item={item}
        items={items}
        onClose={onClose}
        onDone={onDone}
        onReschedule={onReschedule}
      />
    </section>
  );
}
