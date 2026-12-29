import { useLayoutEffect } from 'react';

/**
 * Marks <html> while the admin portal is on screen, its sign-in screen
 * included, so the portal's frame and colours in index.css
 * (`:root[data-admin]`) apply to the Pages and to the dialogs and toasts drawn
 * at the end of <body>, and stop the moment the reader leaves for the site.
 */
export function useAdminPalette() {
  // Before paint, so the portal is never drawn for a frame in the public colours.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-admin', '');
    return () => root.removeAttribute('data-admin');
  }, []);
}
