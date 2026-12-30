import { useEffect, useState } from 'react';
import { fetchHomeFeatured } from '@/lib/publicApiHome';
import {
  DEFAULT_HOME_ITEMS,
  homeFeaturedItems,
  readHomeFeatured,
} from '@/components/home/homeFeatured';

/**
 * The items the home page features: what the owner chose on Admin →
 * Platform settings → Content defaults, read from GET public/home/featured
 * once per page load.
 *
 * Until the answer arrives, and for good when it says nothing usable, the
 * items are the site's default (components/home/homeFeatured.js). That is
 * also what the build writes into the page: effects do not run while the
 * build draws it, so the build never calls the API, and the browser's first
 * drawing matches the built page before the answer can change it. A 404 (a
 * server from before the route existed) and a failed read both leave the
 * default in place.
 */

let pending = null;
let settled = null;

/** One request per page load; a failure settles on the default and is not retried. */
export function loadHomeFeatured() {
  pending ??= Promise.resolve()
    .then(() => fetchHomeFeatured())
    .then((body) => homeFeaturedItems(readHomeFeatured(body)))
    .catch((error) => {
      console.warn('The home page choices could not be loaded; the default items stay.', error);
      return DEFAULT_HOME_ITEMS;
    })
    .then((items) => {
      settled = items;
      return items;
    });
  return pending;
}

/** Test seam: forget the page load's answer. */
export function resetHomeFeatured() {
  pending = null;
  settled = null;
}

export default function useHomeFeatured() {
  // An answer already held (a return to the home page) is shown at once.
  const [items, setItems] = useState(() => settled ?? DEFAULT_HOME_ITEMS);

  useEffect(() => {
    let live = true;
    loadHomeFeatured().then((next) => {
      if (live) setItems(next);
    });
    return () => {
      live = false;
    };
  }, []);

  return items;
}
