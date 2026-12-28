/**
 * shape.js — small readers that check a value from a pack and give back a
 * clean copy of it. A field nobody named, or one of the wrong kind, refuses
 * the pack with the place where it stands. Everything a drawing puts into an
 * SVG comes through here, so a pack cannot carry markup, an address or a script.
 *
 * A reader is `(value, at) => clean`, where `at` says where the value stands
 * ("pack.json: look.stamp.fill").
 */
import { StylePackRefused } from './refusal.js';

const refuse = (at, why) => {
  throw new StylePackRefused(`${at} ${why}. Nothing was changed.`);
};

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** A number between two others. */
export const number = (least, most) => (value, at) => {
  if (typeof value !== 'number' || !(value >= least && value <= most)) refuse(at, `must be a number from ${least} to ${most}`);
  return value;
};

/** Text that fits `pattern`; `what` says so to a person. */
export const matching = (pattern, what, most = 200) => (value, at) => {
  if (typeof value !== 'string' || value.length > most || !pattern.test(value)) refuse(at, `must be ${what}`);
  return value;
};

/** Words for people or for the text model: any text, up to `most` characters. */
export const words = (most) => (value, at) => {
  if (typeof value !== 'string' || value.length > most) refuse(at, `must be text of at most ${most} characters`);
  return value.trim();
};

export const oneOf = (...allowed) => (value, at) => {
  if (!allowed.includes(value)) refuse(at, `must be one of: ${allowed.join(', ')}`);
  return value;
};

/** The value, or `otherwise` when it is not there. */
export const maybe = (reader, otherwise = null) => (value, at) => (value === undefined || value === null ? otherwise : reader(value, at));

/** An object with exactly these fields. */
export const fields = (readers) => (value, at) => {
  if (!isObject(value)) refuse(at, 'must be a group of fields');
  if (Object.keys(value).some((key) => !Object.hasOwn(readers, key))) refuse(at, `holds a field this site does not know (it knows ${Object.keys(readers).join(', ')})`);
  return Object.fromEntries(Object.entries(readers).map(([key, read]) => [key, read(value[key], `${at}.${key}`)]));
};

/** An object of any names that fit `pattern`, each read the same way. */
export const mapOf = (pattern, reader, { least = 0, most }) => (value, at) => {
  if (!isObject(value)) refuse(at, 'must be a group of fields');
  const entries = Object.entries(value);
  if (entries.length < least || entries.length > most) refuse(at, `must have ${least} to ${most} entries`);
  if (entries.some(([key]) => !pattern.test(key))) refuse(at, 'has an entry whose name is not allowed');
  return Object.fromEntries(entries.map(([key, one]) => [key, reader(one, `${at}.${key}`)]));
};

export const listOf = (reader, { least = 0, most }) => (value, at) => {
  if (!Array.isArray(value) || value.length < least || value.length > most) refuse(at, `must be a list of ${least} to ${most}`);
  return value.map((one, index) => reader(one, `${at}[${index}]`));
};

/** Exactly these, in this order. */
export const tuple = (...readers) => (value, at) => {
  if (!Array.isArray(value) || value.length !== readers.length) refuse(at, `must be a list of ${readers.length}`);
  return readers.map((read, index) => read(value[index], `${at}[${index}]`));
};

/** One of several groups of fields, told apart by `key`. */
export const kindOf = (key, kinds) => (value, at) => {
  const read = isObject(value) && Object.hasOwn(kinds, value[key]) ? kinds[value[key]] : null;
  if (!read) refuse(at, `must say its ${key}, one of: ${Object.keys(kinds).join(', ')}`);
  return read(value, at);
};
