import { useEffect, useRef } from 'react';

/**
 * For a row of links that scrolls sideways: brings the open page's link to the
 * middle of the row, so a phone shows where the reader is. It moves the row
 * alone and never the page. It looks again as each logo loads, because the
 * logos before the open one push it along.
 *
 * @param {string} pathname - The open page; a new one is looked for again.
 * @returns {React.RefObject<HTMLElement>} The ref for the row.
 */
export function useCurrentInView(pathname) {
  const row = useRef(null);

  useEffect(() => {
    const element = row.current;
    if (!element) return undefined;

    const show = () => {
      const current = element.querySelector('[aria-current]');
      if (!current) return;
      const box = element.getBoundingClientRect();
      const link = current.getBoundingClientRect();
      element.scrollLeft += link.left + link.width / 2 - (box.left + box.width / 2);
    };

    show();
    // An image's load event does not bubble, so it is caught on its way down.
    element.addEventListener('load', show, true);
    return () => element.removeEventListener('load', show, true);
  }, [pathname]);

  return row;
}
