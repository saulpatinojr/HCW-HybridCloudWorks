/**
 * What a page says when the AI wrote from part of a text only: the server
 * answers `shortened: true` when the source or transcript was longer than one
 * draft is written from. An older server never sends it.
 */
export const SHORTENED_NOTE =
  'The source was longer than the AI reads at once, so the draft covers the first part only. Check what is missing.';
