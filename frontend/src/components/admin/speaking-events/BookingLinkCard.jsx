/**
 * Speaking → Settings, "Booking link": the page visitors book time on, such
 * as a personal page in Microsoft Bookings. Saved as `bookingUrl` on
 * `admin_settings/integrations`; a publish copies it into the public
 * snapshot, and the public pages draw "Book time with me" from there
 * (pages/shared/BookTimeButton.jsx).
 *
 * The form stays closed until the saved link has been read: an empty box
 * after a failed read would look like "no link", and saving it would take
 * the button off the site.
 */
import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, Loader2, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/use-toast';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import { TabLoading } from '@/components/admin/integrations/TabNotice';
import { useAuthReady } from '@/hooks/useAuthReady';
import { readIntegrationSettings, saveIntegrationSettings } from '@/lib/adminSettings';
import { httpsUrl } from '@/lib/speakingPage';

const NOT_A_LINK = 'Paste the whole link, starting with https://';

function BookingLinkForm({ saved, onSaved }) {
  const { toast } = useToast();
  const [link, setLink] = useState(saved);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const save = async (event) => {
    event.preventDefault();
    if (savingRef.current) return;
    const typed = link.trim();
    if (typed && !httpsUrl(typed)) {
      setProblem(NOT_A_LINK);
      return;
    }
    setProblem('');
    savingRef.current = true;
    setSaving(true);
    try {
      const settings = await saveIntegrationSettings({ bookingUrl: typed || null });
      const now = settings?.bookingUrl || '';
      setLink(now);
      onSaved(now);
      toast({
        title: now ? 'Booking link saved' : 'Booking link removed',
        description: now
          ? 'Press Publish to show the button on the site.'
          : 'Press Publish to take the button off the site.',
      });
    } catch (err) {
      toast({ title: 'Save failed', description: err?.message, variant: 'destructive' });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <form className="space-y-3" onSubmit={save} aria-label="Booking link" noValidate>
      <div>
        <Label htmlFor="booking-link">Your booking page</Label>
        <input
          id="booking-link"
          type="url"
          className="site-field mt-1"
          placeholder="https://..."
          aria-describedby="booking-link-help"
          aria-invalid={Boolean(problem)}
          value={link}
          onChange={(e) => setLink(e.target.value)}
        />
        <p id="booking-link-help" className="mb-0 mt-1 text-sm text-muted-foreground">
          Leave it empty and the site shows no booking button.
        </p>
        {problem && (
          <p role="alert" className="mb-0 mt-1 text-sm text-destructive">
            {problem}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={saving}>
          {saving ? (
            <Loader2 className="h-4 w-4 animate-spin mr-1" />
          ) : (
            <Save className="h-4 w-4 mr-1" />
          )}
          Save link
        </Button>
        {saved && (
          <a
            href={saved}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-sm underline"
          >
            Open the saved page <ExternalLink className="h-4 w-4" />
          </a>
        )}
      </div>
    </form>
  );
}

export default function BookingLinkCard() {
  const { authReady } = useAuthReady();
  const [attempt, setAttempt] = useState(0);
  // `saved` is null until the settings have been read.
  const [{ saved, failed }, setRead] = useState({ saved: null, failed: false });

  useEffect(() => {
    if (!authReady) return undefined;
    let current = true;
    readIntegrationSettings()
      .then((settings) => {
        if (current) setRead({ saved: settings.bookingUrl || '', failed: false });
      })
      .catch(() => {
        if (current) setRead({ saved: null, failed: true });
      });
    return () => {
      current = false;
    };
  }, [authReady, attempt]);

  const retry = () => {
    setRead({ saved: null, failed: false });
    setAttempt((n) => n + 1);
  };

  return (
    <Card className="md:col-span-2">
      <CardContent className="space-y-3 pt-6">
        <SectionHeading title="Booking link">
          The page where visitors pick a time with you, such as your personal page in Microsoft
          Bookings. Once saved and published, a “Book time with me” button opens it from the
          Speaking page and the Contact section of the About page. Anyone can open that link.
        </SectionHeading>
        {failed && (
          <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-warn">
            The saved booking link could not be read.
            <Button size="sm" variant="outline" onClick={retry}>
              Try again
            </Button>
          </div>
        )}
        {!failed && saved === null && <TabLoading>Loading the booking link…</TabLoading>}
        {saved !== null && (
          <BookingLinkForm
            saved={saved}
            onSaved={(next) => setRead({ saved: next, failed: false })}
          />
        )}
      </CardContent>
    </Card>
  );
}
