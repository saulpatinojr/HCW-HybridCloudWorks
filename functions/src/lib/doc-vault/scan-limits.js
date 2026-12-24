/**
 * doc-vault/scan-limits.js — the one limit every reader of a document shares
 * (scan-text.js and the files it reads through).
 */

/** The most characters of a document a model is sent; a longer one is cut and the answer says so. */
export const MAX_SCAN_CHARS = 60_000;
