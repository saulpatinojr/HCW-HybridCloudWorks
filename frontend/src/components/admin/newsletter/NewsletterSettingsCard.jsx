/**
 * NewsletterSettingsCard — the settings a newsletter send needs (ADR 0030 §2a).
 *
 * Reads and writes `cms/platform-settings/newsletter-settings`. A partial save
 * is allowed. A send needs the reply-to: the issue view shows what the server
 * says a send still needs, and the server refuses an approval without it. The
 * postal address is optional (#2034, ADR 0030 §2b): a saved one is shown at
 * the foot of every issue, and with the box empty no address is shown. This
 * card never works out "ready to send" itself.
 *
 * The Content, Signup form and Template blocks (#557) are part of the same form
 * and the same save: the settings are one document written whole, so one form holds
 * all of it.
 *
 * Race-safety: each load carries a generation number and only the latest may
 * write state, so a slow first load cannot land over a retry; a save is
 * guarded by a ref as well as the disabled button, so a double click sends
 * one PUT; and a failed load hides the form and clears what it held.
 *
 * A save names the version it replaces (#946), as the Platform settings tabs'
 * do (settingShared.jsx): the read's `etag` goes back as If-Match, and a save
 * refused because the settings were saved elsewhere since reloads them and
 * says so instead of overwriting.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from '@/components/ui/card';
import IntegrationBadge from '@/components/admin/shared/IntegrationBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Spinner } from '@/components/ui/spinner';
import { Loader2, Save } from 'lucide-react';
import { getJSON } from '@/lib/api';
import {
  CHANGED_ELSEWHERE,
  isStaleSave,
  putSetting,
} from '@/components/admin/platform-settings/settingShared';
import NewsletterContentFields, { contentProblem } from './NewsletterContentFields';
import NewsletterSignupFields, { signupProblem } from './NewsletterSignupFields';
import NewsletterTemplateFields from './NewsletterTemplateFields';
import { DEFAULT_SIGNUP_CONFIG } from '@/lib/newsletterSignup';

export const NEWSLETTER_SETTINGS_ROUTE = 'cms/platform-settings/newsletter-settings';

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const EMPTY = {
  postalAddress: '',
  replyTo: '',
  sendDay: 'tuesday',
  sendTime: '09:00',
  timeZone: 'America/Chicago',
  sections: [],
  windowDays: 7,
  introEnabled: true,
  introTone: 'professional',
  signupPlacement: DEFAULT_SIGNUP_CONFIG.placement,
  signupHeading: DEFAULT_SIGNUP_CONFIG.heading,
  signupBlurb: DEFAULT_SIGNUP_CONFIG.blurb,
  // The built-in design; otherwise a Resend template id.
  templateId: '',
};

/**
 * Read the stored settings into the form. Returns the effect cleanup:
 * unmounting or a newer attempt stops this load writing state.
 */
function loadSettings({ loadGeneration, etagRef, setValue, setOptions, setLoadError, setLoading }) {
  const generation = ++loadGeneration.current;
  const current = () => generation === loadGeneration.current;
  getJSON(NEWSLETTER_SETTINGS_ROUTE)
    .then((res) => {
      if (!current()) return;
      setValue({ ...EMPTY, ...(res?.value || {}) });
      setOptions(res?.options || null);
      etagRef.current = res?.etag ?? null;
      setLoadError('');
    })
    .catch((err) => {
      if (!current()) return;
      setValue(EMPTY);
      etagRef.current = null;
      setLoadError(err.message || 'Could not load the newsletter settings.');
    })
    .finally(() => current() && setLoading(false));
  return () => {
    // Unmounting or a newer attempt: this load may no longer write state.
    if (current()) loadGeneration.current += 1;
  };
}

/** Save the checked form under the version last read (see handleSave). */
async function saveSettings(value, ctx) {
  const { savingRef, etagRef, setSaving, setNotice, setValue, setOptions, onSaved, reload } = ctx;
  savingRef.current = true;
  setSaving(true);
  setNotice(null);
  try {
    const res = await putSetting(NEWSLETTER_SETTINGS_ROUTE, value, etagRef.current);
    etagRef.current = res?.etag ?? null;
    // What the server stored, after its own clamping, is what the form shows.
    setValue({ ...EMPTY, ...res.value });
    if (res.options) setOptions(res.options);
    setNotice({ ok: true, message: 'Newsletter settings saved.' });
    onSaved?.();
  } catch (err) {
    setNotice({ ok: false, message: isStaleSave(err) ? CHANGED_ELSEWHERE : err.message });
    // Saved elsewhere since this card read them: load what is stored now.
    if (isStaleSave(err)) reload();
  } finally {
    savingRef.current = false;
    setSaving(false);
  }
}

/** The newsletter settings as one form over one document, saved whole so no field is dropped. */
export default function NewsletterSettingsCard({ onSaved }) {
  const [value, setValue] = useState(EMPTY);
  const [loading, setLoading] = useState(true);
  // Set only when the stored settings could not be read. The form is NOT shown
  // then: its fields would hold defaults, and saving them would overwrite the
  // real settings after nothing worse than a transient load error.
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);
  const [options, setOptions] = useState(null);
  const loadGeneration = useRef(0);
  const savingRef = useRef(false);
  // The ETag of the settings this card last read or wrote: what a save names.
  const etagRef = useRef(null);

  useEffect(
    () => loadSettings({ loadGeneration, etagRef, setValue, setOptions, setLoadError, setLoading }),
    [attempt]
  );

  const handleRetry = () => {
    setLoading(true);
    setLoadError('');
    setAttempt((n) => n + 1);
  };

  const set = (key) => (event) =>
    setValue((current) => ({ ...current, [key]: event.target.value }));

  const setContent = (patch) => setValue((current) => ({ ...current, ...patch }));

  /**
   * Save the whole form under the version this card read; a refusal because
   * the settings changed elsewhere reloads them instead of overwriting.
   *
   * @param {Event} event the form's submit
   */
  const handleSave = async (event) => {
    event.preventDefault();
    if (savingRef.current) return;
    const problem = contentProblem(value) || signupProblem(value);
    if (problem) {
      setNotice({ ok: false, message: problem });
      return;
    }
    await saveSettings(value, {
      savingRef,
      etagRef,
      setSaving,
      setNotice,
      setValue,
      setOptions,
      onSaved,
      reload: handleRetry,
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          Newsletter settings <IntegrationBadge id="resend" size="xs" />
        </CardTitle>
        <CardDescription>
          When a reader replies to an issue, the reply goes to the reply-to address below, and an
          issue cannot be approved until that address is saved. The postal address is optional.
          Content sets what each issue is built from, Signup form sets the box visitors subscribe
          with, and Template sets the design the email is laid out in.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading && <Spinner size="sm" label="Loading settings" className="justify-start" />}
        {!loading && loadError && (
          <div className="space-y-3">
            <p role="alert" className="text-sm text-destructive">
              The saved settings could not be loaded, so they are not shown for editing: {loadError}
            </p>
            <Button variant="outline" size="sm" onClick={handleRetry}>
              Retry
            </Button>
          </div>
        )}
        {!loading && !loadError && (
          <form onSubmit={handleSave} className="grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2 space-y-1.5">
              <Label htmlFor="nl-postal">Postal address</Label>
              <Textarea
                id="nl-postal"
                rows={3}
                maxLength={300}
                value={value.postalAddress}
                onChange={set('postalAddress')}
                placeholder="PO box or other mailing address"
                aria-describedby="nl-postal-hint"
              />
              <p id="nl-postal-hint" className="text-xs text-muted-foreground">
                Optional. If you add one, it is shown at the foot of every issue. If you leave this
                empty, no address is shown.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nl-reply">Reply-to address</Label>
              <Input
                id="nl-reply"
                type="email"
                value={value.replyTo}
                onChange={set('replyTo')}
                placeholder="an inbox you read"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nl-zone">Time zone</Label>
              <Input id="nl-zone" value={value.timeZone} onChange={set('timeZone')} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nl-day">Send day</Label>
              <select
                id="nl-day"
                value={value.sendDay}
                onChange={set('sendDay')}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm capitalize"
              >
                {DAYS.map((day) => (
                  <option key={day} value={day}>
                    {day}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nl-time">Send time</Label>
              <Input id="nl-time" type="time" value={value.sendTime} onChange={set('sendTime')} />
            </div>
            <div className="md:col-span-2">
              <NewsletterContentFields value={value} options={options} onChange={setContent} />
            </div>
            <div className="md:col-span-2">
              <NewsletterSignupFields value={value} onChange={setContent} />
            </div>
            <div className="md:col-span-2">
              <NewsletterTemplateFields value={value} onChange={setContent} />
            </div>
            <div className="md:col-span-2 flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={saving} className="gap-2">
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Save settings
              </Button>
              {notice && (
                <p
                  role={notice.ok ? 'status' : 'alert'}
                  className={`text-sm ${notice.ok ? 'text-ok' : 'text-destructive'}`}
                >
                  {notice.message}
                </p>
              )}
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
