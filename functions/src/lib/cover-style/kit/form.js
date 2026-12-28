/**
 * form.js — the one short form every picture is made from.
 *
 * It is the same form everywhere: the site's image maker fills it in with a
 * text model (../brief.js), an agent or a person can fill it in by hand, and
 * scripts/covers/draw.mjs draws from a file of it. This module knows what may
 * stand in each field and puts right what does not fit, so a form from
 * anywhere gives a picture in the style, never an error or a new look.
 *
 * It does not know the article. Whether a number or a quote is really in it is
 * for whoever has the article to check (../brief.js does).
 */
import { FACES, MASCOT_NAME } from './bob.js';
import { OBJECTS, OBJECT_NAMES } from './objects.js';
import { STYLES, knownProvider } from './values.js';

export const FORM_LIMITS = Object.freeze({
  tag: 22, titleLine: 130, subtitle: 80, stamp: 18, number: 5, meterLabel: 16, words: 24, cellName: 18, cellSays: 28, caption: 160, after: 160, summary: 240, altText: 200,
});
export const MAX_MINIS = 4;
const CELLS = 4;
/** The object of a form that names none the library has. */
const PLAIN_OBJECT = 'checklist';

/**
 * @typedef {object} Mini one mini picture for inside the article
 * @property {string} after - a few words of the article, exactly as written: the picture goes to that paragraph
 * @property {'left'|'right'|'all'} align
 * @property {'color'|'white'|'night'} ground - Folio only
 * @property {string} object
 * @property {string} label
 * @property {{ face: string, shirt: boolean, holding: string }|null} bob - Folio only
 * @property {''|'loop'|'again'} around
 * @property {string} stamp
 * @property {string} words
 * @property {string} caption
 * @property {{ object: string, label: string, stamp: string, name: string, says: string }[]} [cells] - four, for a full-width picture
 *
 * @typedef {object} PictureForm
 * @property {string} style - one of STYLES
 * @property {string} provider - a provider slug, or 'none'
 * @property {string} tag
 * @property {string[]} title - up to three lines; the last one is the payoff
 * @property {string} subtitle
 * @property {'side'|'poster'|'number'} layout
 * @property {string} object - a library object, or 'bob' in Folio
 * @property {string} label - a few letters on the object
 * @property {{ face: string, shirt: boolean }|null} bob
 * @property {string} number - for the number layout
 * @property {string} stamp
 * @property {{ value: number, valueLabel: string, limitLabel: string }|null} meter
 * @property {string} summary
 * @property {string} altText
 * @property {Mini[]} minis
 */

/** Text on one line, or nothing when it is too long or no text at all. */
export function clean(value, limit) {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  return text.length <= limit ? text : '';
}

const oneOf = (value, allowed, otherwise) => (allowed.includes(value) ? value : otherwise);
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const listOf = (value) => (Array.isArray(value) ? value.filter(isObject) : []);

function bobOf(value, style) {
  if (style === STYLES.neo || !isObject(value)) return null;
  return { face: Object.hasOwn(FACES, value.face) ? value.face : 'happy', shirt: value.shirt === true, holding: oneOf(value.holding, OBJECT_NAMES, '') };
}

const labelOf = (object, value) => clean(value, OBJECTS[object]?.label ?? 0);

function meterOf(value) {
  if (!isObject(value)) return null;
  const [valueLabel, limitLabel] = [value.valueLabel, value.limitLabel].map((label) => clean(label, FORM_LIMITS.meterLabel));
  const at = Number(value.value);
  return at >= 5 && at <= 95 && valueLabel && limitLabel ? { value: at, valueLabel, limitLabel } : null;
}

function cellsOf(value) {
  const cells = listOf(value).map((cell) => {
    const object = oneOf(cell.object, OBJECT_NAMES, '');
    return { object, label: labelOf(object, cell.label), stamp: clean(cell.stamp, 10), name: clean(cell.name, FORM_LIMITS.cellName), says: clean(cell.says, FORM_LIMITS.cellSays) };
  });
  return cells.length === CELLS && cells.every(({ object, name }) => object && name) ? cells : null;
}

/** One mini picture, or null when there is nothing on it. */
function miniOf(value, style) {
  const base = { after: clean(value.after, FORM_LIMITS.after), caption: clean(value.caption, FORM_LIMITS.caption), ground: oneOf(value.ground, ['color', 'white', 'night'], 'color') };
  const cells = cellsOf(value.cells);
  if (cells) return { ...base, align: 'all', ground: 'white', cells };
  const object = oneOf(value.object, OBJECT_NAMES, '');
  const bob = bobOf(value.bob, style);
  if (!object && !bob) return null;
  return {
    ...base, object, bob, align: oneOf(value.align, ['left', 'right'], 'right'), label: labelOf(object, value.label), around: oneOf(value.around, ['loop', 'again'], ''),
    stamp: clean(value.stamp, FORM_LIMITS.stamp), words: clean(value.words, FORM_LIMITS.words).split(' ').slice(0, 3).join(' '),
  };
}

/** The layout, and what stands on it, made to agree with each other. */
function sceneOf(value, style) {
  const number = clean(value.number, FORM_LIMITS.number);
  const wantsBob = value.object === 'bob' && style === STYLES.folio;
  const object = wantsBob ? 'bob' : oneOf(value.object, OBJECT_NAMES, PLAIN_OBJECT);
  const layout = oneOf(value.layout, number ? ['side', 'poster', 'number'] : ['side', 'poster'], 'side');
  return { layout, number: layout === 'number' ? number : '', object, label: labelOf(object, value.label), bob: wantsBob ? (bobOf(value.bob, style) ?? { face: 'happy', shirt: false, holding: '' }) : null };
}

/**
 * A form that is safe to draw, from one that came from anywhere.
 *
 * @param {unknown} value
 * @returns {PictureForm}
 */
export function checkForm(value) {
  const given = isObject(value) ? value : {};
  const style = oneOf(given.style, Object.values(STYLES), STYLES.folio);
  const lines = (Array.isArray(given.title) ? given.title : [given.title]).map((line) => clean(line, FORM_LIMITS.titleLine)).filter(Boolean);
  return {
    style,
    provider: knownProvider(given.provider),
    tag: clean(given.tag, FORM_LIMITS.tag).toUpperCase(),
    title: lines.length > 3 ? [lines.join(' ')] : lines,
    subtitle: clean(given.subtitle, FORM_LIMITS.subtitle),
    ...sceneOf(given, style),
    stamp: clean(given.stamp, FORM_LIMITS.stamp),
    meter: meterOf(given.meter),
    summary: clean(given.summary, FORM_LIMITS.summary),
    altText: clean(given.altText, FORM_LIMITS.altText),
    minis: listOf(given.minis).map((mini) => miniOf(mini, style)).filter(Boolean).slice(0, MAX_MINIS),
  };
}

const list = (entries) => entries.map(([name, what]) => `- ${name}: ${what}`).join('\n');

/** The form explained to whoever fills it in: a text model, an agent or a person. */
export const FORM_GUIDE = `The form, as JSON:
{
  "tag": "the topic in two or three words, at most ${FORM_LIMITS.tag} characters",
  "title": ["the article's title cut into two or three short lines, using its own words in their own order; you may stop before a colon or a dash. The last line is the payoff and is shown in a bar or in color"],
  "subtitle": "one plain sentence fragment, at most 70 characters, that says what the reader gets",
  "layout": "side (the default: a short title, the object beside it), poster (a long title across the top) or number (one figure from the article is the whole story)",
  "object": "one name from the library below",
  "label": "a few letters on the object, only for objects that take one; otherwise empty",
  "number": "only for the number layout: the figure, at most ${FORM_LIMITS.number} characters",
  "stamp": "the real result, code or outcome from the article, at most ${FORM_LIMITS.stamp} characters, exactly as the article writes it; empty when it has none",
  "meter": { "value": 80, "valueLabel": "80% alert", "limitLabel": "100% block" },
  "summary": "one sentence that describes the cover and what it stands for",
  "altText": "one sentence for someone who cannot see the cover",
  "minis": [three or four mini pictures for inside the article, spread over it]
}
"meter" is for a threshold below a limit: "value" is where it sits, as a percentage of the limit. Otherwise it is null.

Each mini picture draws one sentence of the article:
{
  "after": "6 to 12 words copied exactly from the paragraph it belongs to",
  "align": "left or right",
  "ground": "color, white or night (only for something that happens at night)",
  "object": "one name from the library", "label": "as above",
  "bob": null,
  "around": "loop (it goes round and round), again (it is tried again) or empty",
  "stamp": "a real result from the article, or empty",
  "words": "at most three words under the picture, only when there is no stamp",
  "caption": "one sentence under the picture that says what it shows"
}
One of them may instead compare four things, at full width:
{ "after": "…", "caption": "…", "cells": [four of { "object": "…", "label": "…", "stamp": "", "name": "the thing, at most ${FORM_LIMITS.cellName} characters", "says": "what it is like, at most ${FORM_LIMITS.cellSays} characters" }] }

The library, with what each object stands for:
${list(Object.entries(OBJECTS).map(([name, { stands, label }]) => [name, `${stands}${label ? ` (label: up to ${label} characters)` : ''}`]))}`;

/** What the Folio style adds: its mascot. */
export const BOB_GUIDE = `${MASCOT_NAME}, a small robot, is the mascot. Use him sometimes: in one or two of the mini pictures, or as the cover's "object": "bob" when the article is about AI agents. Never in every picture. Where he appears, "bob" is { "face": "…", "shirt": true or false, "holding": "a library object, or empty" }. Beside an object he is dealing with it; without one he stands alone. The shirt is the article's provider. His faces:
${list(Object.entries(FACES).map(([name, { when }]) => [name, when]))}`;
