import { useEffect, useState } from 'react';

/** Whether the portal shows its dark theme now (the `dark` class on the root). */
function isDark() {
  return typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
}

/**
 * True while the dark theme is on, read again whenever the root element's
 * class changes, so a map drawn in the theme's colours follows a switch of
 * theme without a reload. Read from the page rather than the theme context,
 * so it works wherever the map is drawn, with or without the theme provider.
 */
export function useDarkTheme() {
  const [dark, setDark] = useState(isDark);
  useEffect(() => {
    const update = () => setDark(isDark());
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);
  return dark;
}
