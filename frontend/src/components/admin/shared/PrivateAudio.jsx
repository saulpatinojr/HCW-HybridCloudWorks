/**
 * Plays a sound only a signed-in admin may hear (article audio not yet live,
 * intro music). An `<audio>` element cannot send the sign-in, so the bytes are
 * read with it and played from a `blob:` address, which `media-src` allows
 * (staticwebapp.config.json) and which is let go when the sound changes.
 *
 * The whole file is read before it plays, so a long one passes `onDemand`: a
 * Load audio button comes first and nothing is read until it is pressed.
 */
import React, { useEffect, useState } from 'react';
import { Headphones, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { authedFetch } from '@/lib/api';

async function readSound(route) {
  const response = await authedFetch(route, { method: 'GET', headers: { Accept: 'audio/mpeg' } });
  // The type is the one this route has, whatever the answer says.
  return URL.createObjectURL(new Blob([await response.arrayBuffer()], { type: 'audio/mpeg' }));
}

function useSound(route) {
  const [state, setState] = useState({ route: null });
  useEffect(() => {
    let gone = false;
    let url = null;
    readSound(route)
      .then((made) => {
        url = made;
        if (gone) URL.revokeObjectURL(made);
        else setState({ route, url: made });
      })
      .catch((error) => {
        if (!gone) setState({ route, error: error?.message || 'The audio could not be read.' });
      });
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [route]);
  // An answer for an earlier sound is not this one's.
  return state.route === route ? state : {};
}

function Player({ route, label }) {
  const { url, error } = useSound(route);
  if (error) {
    return (
      <p role="alert" className="mb-0 text-sm text-destructive">
        {error}
      </p>
    );
  }
  if (!url) {
    return (
      <p role="status" className="mb-0 flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading the audio…
      </p>
    );
  }
  // eslint-disable-next-line jsx-a11y/media-has-caption
  return <audio controls src={url} aria-label={label} className="h-10 w-full" />;
}

/**
 * @param {{ route: string, label: string, onDemand?: boolean }} props the route
 *   that returns the sound, its name, and whether it waits for a press
 */
export default function PrivateAudio({ route, label, onDemand = false }) {
  const [asked, setAsked] = useState(null);
  if (!onDemand || asked === route) return <Player route={route} label={label} />;
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      aria-label={`Load audio: ${label}`}
      onClick={() => setAsked(route)}
    >
      <Headphones className="mr-2 h-4 w-4" aria-hidden="true" />
      Load audio
    </Button>
  );
}
