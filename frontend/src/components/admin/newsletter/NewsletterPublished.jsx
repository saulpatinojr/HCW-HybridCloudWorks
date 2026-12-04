/**
 * NewsletterPublished — the Published tab (ADR 0033 §2: the hub keeps its
 * month view as a FILTERED EMBED of the shared Calendar, not a calendar of
 * its own). Scheduled, sent and failed issues on the grid; choosing one shows
 * it as it was (or will be) sent, with Resend's metrics for it, and the
 * actions an approved issue has from here:
 *
 *   scheduled  Cancel (the broadcast is deleted in Resend; the issue returns
 *              to Drafts) · Reschedule (a new time; a refusal is shown inside
 *              the dialog, with the time kept, #2049; offered only while
 *              sending is switched on) · Duplicate
 *   failed     Retry (back to a draft for a fresh approval) · Duplicate
 *   sent       Duplicate
 *
 * A scheduled issue becomes sent by asking Resend, which the server does on
 * each read of it; Check Resend now asks for every scheduled or sending issue at once.
 * The preview iframe has an EMPTY sandbox, as on the review panel.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import ConfirmModal from '@/components/admin/ConfirmModal';
import RoleGate from '@/components/admin/RoleGate';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import EmptyState from '@/components/admin/shared/EmptyState';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import {
  AlertCircle,
  CalendarClock,
  Copy,
  Loader2,
  RefreshCw,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { getJSON, postJSON } from '@/lib/api';
import SharedCalendar from '@/components/admin/calendar/SharedCalendar';
import { itemStatus } from '@/components/admin/calendar/calendarModel';
import EmailFrame from './EmailFrame';
import NewsletterMetrics from './NewsletterMetrics';
import { formatWhen } from './issueFormat';

const ISSUE_ROUTE = (id) => `cms/newsletters/${encodeURIComponent(id)}`;
/** The Newsletter settings tab of this hub (the same address ContentDefaultsTab links). */
const SETTINGS_PATH = '/admin/newsletter-hub?tab=settings';

/**
 * Refusals about Newsletter settings, not about the issue: reloading the
 * issue would change nothing, so a 409 with one of these codes is not read as
 * "changed elsewhere" (#2049).
 */
const SETTINGS_REFUSALS = new Set(['SETTINGS_INCOMPLETE', 'TEMPLATE_UNUSABLE']);

/**
 * A refused reschedule in words about the move, chosen by the refusal's code
 * so they read the same whichever server version answered (#2049). Any other
 * refusal keeps the sentence the server wrote.
 */
function rescheduleRefusal(err) {
  if (err?.code === 'NEWSLETTER_SENDING_DISABLED') {
    return {
      message:
        'Sending is switched off, so the send was not moved. It still goes out at its current time unless you cancel it.',
    };
  }
  if (err?.code === 'SETTINGS_INCOMPLETE') {
    return {
      message:
        'The send was not moved: Newsletter settings have no reply-to address. Add one, then move the send again.',
      link: { to: SETTINGS_PATH, label: 'Open Newsletter settings' },
    };
  }
  if (err?.code === 'TEMPLATE_UNUSABLE') {
    const reason = err.templateProblem?.message;
    return {
      message: `The send was not moved: the template chosen in Newsletter settings cannot be used.${
        reason ? ` ${reason}` : ''
      } Fix it or choose another, then move the send again.`,
      link: { to: SETTINGS_PATH, label: 'Open Newsletter settings' },
    };
  }
  return { message: err?.message || 'The send was not moved. Try again.' };
}

function localInputValue(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * The time a send moves to. Its one error line shows the browser's check of
 * the time, or the server's refusal of the move (`refusal`, set by the panel),
 * so the owner reads it where they are looking and the time stays as picked.
 */
function RescheduleDialog({ issue, busy, refusal, onSubmit, onClose }) {
  const [when, setWhen] = useState(localInputValue(issue.scheduledAt));
  const [error, setError] = useState('');
  const submit = (event) => {
    event.preventDefault();
    const date = new Date(when);
    if (Number.isNaN(date.getTime()) || date.getTime() <= Date.now() + 60_000) {
      setError('Pick a time at least a minute ahead.');
      return;
    }
    setError('');
    onSubmit(date.toISOString());
  };
  const shown = error ? { message: error } : refusal;
  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Move the send</DialogTitle>
            <DialogDescription>
              Resend has no “move”: the current broadcast is canceled and a new one is created at
              this time with the same content.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="nl-reschedule">
              Sends at ({Intl.DateTimeFormat().resolvedOptions().timeZone})
            </Label>
            <Input
              id="nl-reschedule"
              type="datetime-local"
              value={when}
              onChange={(event) => setWhen(event.target.value)}
              required
            />
          </div>
          {shown && (
            <p role="alert" className="text-sm text-destructive">
              {shown.message}
              {shown.link && (
                <>
                  {' '}
                  <Link className="underline" to={shown.link.to}>
                    {shown.link.label}
                  </Link>
                </>
              )}
            </p>
          )}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Back
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Move
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** When the issue went, goes, or was meant to go. */
function describeWhen(issue) {
  if (issue.status === 'sent') return `Sent ${formatWhen(issue.sentAt)}`;
  if (issue.status === 'scheduled') return `Sends ${formatWhen(issue.scheduledAt)}`;
  if (issue.scheduledAt) return `Was due ${formatWhen(issue.scheduledAt)}`;
  return '';
}

/** One sent, scheduled or failed issue, the actions that touch its Resend broadcast gated at publisher and Duplicate left at the page's role. */
function IssuePanel({ detail, busy, notice, onCancel, onReschedule, onRetry, onDuplicate }) {
  const { issue } = detail;
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [moving, setMoving] = useState(false);
  // The server's refusal of the last Move, shown in the dialog (#2049).
  const [moveRefusal, setMoveRefusal] = useState(null);
  // Terraform's newsletter_sending_enabled: off, the server refuses a move, so
  // Reschedule is not offered; the send still goes out unless it is canceled.
  const sendingOff = detail.sendingEnabled === false;
  const when = describeWhen(issue);
  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <StatusBadge status={itemStatus({ status: issue.status })} />
        <span className="min-w-0 break-words font-medium">{issue.subject}</span>
        <span className="text-muted-foreground">{when}</span>
        {issue.broadcastStatus === 'queued' && (
          <span className="text-xs text-muted-foreground">Resend is delivering it now.</span>
        )}
      </div>
      {issue.lastError && (
        <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          {issue.lastError}
        </p>
      )}
      {detail.reconcileWarning && (
        <p role="status" className="text-xs text-muted-foreground">
          Resend could not confirm this issue’s state: {detail.reconcileWarning}.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {/* Cancel, reschedule and retry touch the Resend broadcast, so all
            three routes are publisher (lib/newsletter/issue-actions.js);
            Duplicate below is a draft write and stays at the page's role. */}
        {issue.status === 'scheduled' && (
          <RoleGate
            minRole="publisher"
            reason="Moving or canceling a scheduled send needs the publisher role."
          >
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => {
                setMoveRefusal(null);
                setMoving(true);
              }}
              disabled={Boolean(busy) || sendingOff}
              aria-describedby={sendingOff ? 'nl-reschedule-off' : undefined}
            >
              <CalendarClock className="h-3.5 w-3.5" /> Reschedule
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 text-destructive"
              onClick={() => setConfirmCancel(true)}
              disabled={Boolean(busy)}
            >
              <XCircle className="h-3.5 w-3.5" /> Cancel send
            </Button>
          </RoleGate>
        )}
        {issue.status === 'failed' && (
          <RoleGate minRole="publisher" reason="Retrying a send needs the publisher role.">
            <Button size="sm" className="gap-1.5" onClick={onRetry} disabled={Boolean(busy)}>
              {busy === 'retry' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RotateCcw className="h-3.5 w-3.5" />
              )}{' '}
              Retry as a draft
            </Button>
          </RoleGate>
        )}
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5"
          onClick={onDuplicate}
          disabled={Boolean(busy)}
        >
          {busy === 'duplicate' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}{' '}
          Duplicate
        </Button>
      </div>
      {issue.status === 'scheduled' && sendingOff && (
        <p id="nl-reschedule-off" role="status" className="text-sm text-muted-foreground">
          Sending is switched off in Terraform (newsletter_sending_enabled), so this send cannot be
          moved. It is still scheduled for {formatWhen(issue.scheduledAt)} and goes out then unless
          you cancel it.
        </p>
      )}
      {notice && (
        <p
          role={notice.ok ? 'status' : 'alert'}
          className={`text-sm ${notice.ok ? 'text-ok' : 'text-destructive'}`}
        >
          {notice.message}
          {notice.link && (
            <>
              {' '}
              <Link className="underline" to={notice.link.to}>
                {notice.link.label}
              </Link>
            </>
          )}
        </p>
      )}
      <NewsletterMetrics issue={issue} />
      <EmailFrame title="Published newsletter" html={detail.preview.html} />
      <ConfirmModal
        open={confirmCancel}
        title="Cancel this send?"
        description="The scheduled broadcast is deleted in Resend and nothing goes to subscribers. The issue returns to Drafts, where it can be approved again."
        confirmLabel="Cancel the send"
        onCancel={() => setConfirmCancel(false)}
        onConfirm={() => {
          setConfirmCancel(false);
          onCancel();
        }}
      />
      {moving && (
        <RescheduleDialog
          issue={issue}
          busy={busy === 'reschedule'}
          refusal={moveRefusal}
          onClose={() => setMoving(false)}
          onSubmit={async (scheduledAt) => {
            setMoveRefusal(null);
            const outcome = await onReschedule(scheduledAt);
            if (outcome.ok) setMoving(false);
            else setMoveRefusal(outcome.refusal);
          }}
        />
      )}
    </Card>
  );
}

/**
 * The Newsletter Hub's Published tab (see the header): the filtered calendar of
 * scheduled, sent and failed issues, the chosen issue as sent with its metrics,
 * and its actions.
 */
export default function NewsletterPublished({ initialIssueId = null, today }) {
  const [selectedId, setSelectedId] = useState(initialIssueId);
  const [detail, setDetail] = useState(null);
  const [detailError, setDetailError] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState(null);
  const [checking, setChecking] = useState(false);
  const [checkNotice, setCheckNotice] = useState('');
  // Bumped after every write, so the embedded calendar refetches.
  const [calendarKey, setCalendarKey] = useState(0);

  const loadDetail = useCallback(async (id) => {
    setDetailError('');
    try {
      setDetail(await getJSON(ISSUE_ROUTE(id)));
    } catch (err) {
      setDetail(null);
      setDetailError(err.message);
    }
  }, []);

  useEffect(() => {
    if (!selectedId) return undefined;
    let current = true;
    queueMicrotask(() => {
      setDetail(null);
      setDetailError('');
      getJSON(ISSUE_ROUTE(selectedId))
        .then((res) => current && setDetail(res))
        .catch((err) => current && setDetailError(err.message));
    });
    return () => {
      current = false;
    };
  }, [selectedId]);

  /**
   * Run one action. `{ ok: true }`, or `{ ok: false, refusal }` where the
   * refusal is shown on the panel unless `refusalOf` is given, in which case
   * the caller shows it (a reschedule shows it in its dialog). A 409 reloads
   * the issue, unless it is about Newsletter settings (SETTINGS_REFUSALS).
   */
  const act = async (label, call, after, refusalOf = null) => {
    setBusy(label);
    setNotice(null);
    try {
      const res = await call();
      after?.(res);
      setCalendarKey((k) => k + 1);
      return { ok: true };
    } catch (err) {
      const refusal = refusalOf ? refusalOf(err) : { message: err.message };
      if (!refusalOf) setNotice({ ok: false, ...refusal });
      if (err?.status === 409 && !SETTINGS_REFUSALS.has(err.code) && selectedId) {
        await loadDetail(selectedId);
      }
      return { ok: false, refusal };
    } finally {
      setBusy('');
    }
  };

  const etag = detail?.issue?.etag;
  /**
   * Cancel the chosen issue's scheduled send under the detail's ETag; the issue
   * returns to Drafts.
   */
  const handleCancel = () =>
    act(
      'cancel',
      () => postJSON(`${ISSUE_ROUTE(selectedId)}/cancel`, { etag }),
      (res) => {
        setDetail(res);
        setNotice({
          ok: true,
          message: 'The send is canceled. The issue is back in Drafts.',
          link: { to: '/admin/newsletter-hub?tab=drafts', label: 'Open Drafts' },
        });
      }
    );
  const handleReschedule = (scheduledAt) =>
    act(
      'reschedule',
      () => postJSON(`${ISSUE_ROUTE(selectedId)}/reschedule`, { etag, scheduledAt }),
      (res) => {
        setDetail(res);
        setNotice({
          ok: true,
          message: `Moved — it now sends ${formatWhen(res.issue.scheduledAt)}.`,
        });
      },
      rescheduleRefusal
    );
  /**
   * Send a failed issue back to Drafts as a draft, under the detail's ETag, to
   * be approved again.
   */
  const handleRetry = () =>
    act(
      'retry',
      () => postJSON(`${ISSUE_ROUTE(selectedId)}/retry`, { etag }),
      (res) => {
        setDetail(res);
        setNotice({
          ok: true,
          message: 'Back in Drafts as a draft. Approve it again to send.',
          link: { to: '/admin/newsletter-hub?tab=drafts', label: 'Open Drafts' },
        });
      }
    );
  /** Copy the chosen issue into a new draft, with a link to Drafts where it lands. */
  const handleDuplicate = () =>
    act(
      'duplicate',
      () => postJSON(`${ISSUE_ROUTE(selectedId)}/duplicate`, {}),
      (res) => {
        setNotice({
          ok: true,
          message: `Duplicated as ${res.issue.id}, saved in Drafts.`,
          link: { to: '/admin/newsletter-hub?tab=drafts', label: 'Open Drafts' },
        });
      }
    );

  const checkResend = async () => {
    setChecking(true);
    setCheckNotice('');
    try {
      const res = await postJSON('cms/newsletter-reconcile', {});
      setCheckNotice(
        res.reconciled === 0
          ? 'Nothing is scheduled or sending, so there was nothing to check.'
          : `Checked ${res.reconciled} scheduled or sending issue(s); ${res.changed.length} changed.${res.warnings.length ? ` ${res.warnings.join('; ')}` : ''}`
      );
      setCalendarKey((k) => k + 1);
      if (selectedId) await loadDetail(selectedId);
    } catch (err) {
      setCheckNotice(err.message);
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionHeading title="Published">
          Sent, scheduled and failed issues, on the shared calendar. Choose one to see the email and
          its numbers. Check Resend now asks Resend for the state of every issue that is scheduled
          or sending, and updates any that changed there.
        </SectionHeading>
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5"
          onClick={checkResend}
          disabled={checking}
        >
          {checking ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}{' '}
          Check Resend now
        </Button>
      </div>
      {checkNotice && (
        <p role="status" className="text-xs text-muted-foreground">
          {checkNotice}
        </p>
      )}

      <SharedCalendar
        key={calendarKey}
        kinds={['newsletter']}
        today={today}
        onSelectItem={(item) => setSelectedId(item.sourceId)}
      />

      {detailError && (
        <EmptyState
          compact
          variant="error"
          title="The issue could not be read"
          description={detailError}
          onRetry={() => loadDetail(selectedId)}
        />
      )}

      {selectedId && !detail && !detailError && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading the newsletter…
        </p>
      )}

      {detail?.issue && detail.issue.id === selectedId && (
        <IssuePanel
          detail={detail}
          busy={busy}
          notice={notice}
          onCancel={handleCancel}
          onReschedule={handleReschedule}
          onRetry={handleRetry}
          onDuplicate={handleDuplicate}
        />
      )}
    </div>
  );
}
