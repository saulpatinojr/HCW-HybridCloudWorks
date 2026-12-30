/**
 * The words a person typed into a search box, lower case, in order. Shared by
 * the admin search's Pages (components/admin/CommandPalette.jsx) and its Tabs
 * and settings (config/adminSearchIndex.js), so both split a query the same
 * way. It imports nothing.
 */
export function wordsOf(query) {
  return String(query || '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}
