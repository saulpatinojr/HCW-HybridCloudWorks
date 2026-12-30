/**
 * "Book time with me": a link to the owner's booking page, on the Speaking
 * page and in the About page's Contact section.
 *
 * The address is a setting, not part of the code: it is saved in Admin
 * (speaking-events/BookingLinkCard.jsx) and copied into the published
 * speaking snapshot by Publish. Until one is published, and while it is being
 * read or could not be read, nothing is drawn, so a visitor never meets a
 * button that goes nowhere.
 *
 * It is a link to the booking page and not that page in a frame: the site's
 * security rules let no such frame in, and Microsoft documents framing only
 * for a shared booking page, not for a personal one.
 */
import React from 'react';
import { buttonVariants } from '@/components/ui/button';
import { usePublicData } from '@/hooks/usePublicData';
import { httpsUrl } from '@/lib/speakingPage';
import { cn } from '@/lib/utils';
import { loadSpeakingSnapshot } from '@/components/widgets/sessionizeFeed';

export default function BookTimeButton({ variant, className }) {
  // Its own key: the Speaking page's list arrives with the built page and is
  // not read again there, and that copy does not carry the booking link.
  const { data } = usePublicData(
    () => loadSpeakingSnapshot().then((doc) => httpsUrl(doc?.meta?.bookingUrl)),
    'speaking:booking'
  );
  if (!data) return null;
  return (
    <a
      href={data}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Book time with me (opens in a new tab)"
      className={cn(buttonVariants({ variant, size: 'lg' }), className)}
    >
      Book time with me
    </a>
  );
}
