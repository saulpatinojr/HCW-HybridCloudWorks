/**
 * featured-settings.js — what the home page features, chosen by the owner
 * (roadmap Phase 2, "featured items from data with one admin picker").
 *
 * One `admin_config` document, `home_featured`, edited on Admin → Platform
 * settings → Content defaults through the platform-settings routes
 * (`cms/platform-settings/home-featured`, platform-setting-catalogue.js) and
 * read by the anonymous `GET public/home/featured` (featured.js).
 *
 * The value is one ordered list of references for each section in
 * public-read-rules.js
 * (HOME_FEATURED_SECTIONS). An empty list means "the site's own default" for
 * that section, which is what the home page shows before anything is saved.
 * A list longer than its section holds, an item named twice and any field
 * the shape does not name are refused, never trimmed.
 */
import { assertOnlyKeys, fail, isPlainObject } from '../platform-setting-checks.js';
import {
  HOME_FEATURED_SECTIONS,
  HOME_FEATURED_SECTION_NAMES,
  PROVIDER_ALIASES,
} from '../public-read-rules.js';

export const HOME_FEATURED_CONFIG_ID = 'home_featured';

/** Longer than any slug or id on the site. */
export const HOME_FEATURED_PART_MAX = 80;

/** A slug or an id: lower-case letters and digits, joined by single hyphens. */
const PART = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Nothing chosen: every section shows the site's default. */
export const emptyHomeFeatured = () =>
  Object.fromEntries(HOME_FEATURED_SECTION_NAMES.map((name) => [name, []]));

/** One part of a reference, or the refusal naming it. */
function cleanPart(value, key, where) {
  const wellFormed =
    typeof value === 'string' && value.length <= HOME_FEATURED_PART_MAX && PART.test(value);
  if (!wellFormed) {
    fail(
      `${where}.${key} must be lower-case letters, digits and hyphens, at most ${HOME_FEATURED_PART_MAX} characters`
    );
  }
  if (key === 'provider' && !Object.hasOwn(PROVIDER_ALIASES, value)) {
    fail(`${where}.provider is not a provider the site has`);
  }
  return value;
}

/** One reference with exactly its section's fields. */
function cleanRef(raw, keys, where) {
  if (!isPlainObject(raw)) fail(`${where} must be an object`);
  assertOnlyKeys(raw, keys, where);
  return Object.fromEntries(keys.map((key) => [key, cleanPart(raw[key], key, where)]));
}

/** A reference as one string, to tell whether two name the same item. */
const refKey = (ref) => Object.values(ref).join('/');

/** One section's list: within its bound, each item once. */
function cleanSection(raw, name) {
  const { max, keys } = HOME_FEATURED_SECTIONS[name];
  const list = raw ?? [];
  if (!Array.isArray(list)) fail(`${name} must be a list`);
  if (list.length > max) fail(`${name} holds at most ${max} items`);
  const refs = list.map((entry, index) => cleanRef(entry, keys, `${name}[${index}]`));
  if (new Set(refs.map(refKey)).size !== refs.length) fail(`${name} names the same item twice`);
  return refs;
}

/** `{ designs, tools }` → exactly the shape the public route reads. */
export function normalizeHomeFeatured(body) {
  if (!isPlainObject(body)) fail('Body must be a JSON object');
  assertOnlyKeys(body, HOME_FEATURED_SECTION_NAMES, 'body');
  return Object.fromEntries(
    HOME_FEATURED_SECTION_NAMES.map((name) => [name, cleanSection(body[name], name)])
  );
}
