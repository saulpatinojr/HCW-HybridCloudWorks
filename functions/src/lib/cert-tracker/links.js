/** Where a tracker record opens in the admin: the same address as `trackerHref` in frontend/src/lib/itemLinks.js. */
export const trackerHref = (id) => `/admin/cert-tracker?tracker=${encodeURIComponent(id)}`;
