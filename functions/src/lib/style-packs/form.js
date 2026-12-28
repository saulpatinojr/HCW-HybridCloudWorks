/**
 * form.js — the one short form every picture of a style pack is made from.
 *
 * A text model fills it in (plan.js), or a person or an agent does by hand.
 * This module knows what may stand in each field for a pack and puts right
 * what does not fit, so a form from anywhere gives a picture in the style,
 * never an error or a new look.
 *
 * It does not know the article. Whether a number or a quote is really in it is
 * for whoever has the article to check (plan.js does).
 */
import { knownProvider } from './draw/logos.js';
import { GROUNDS } from './draw/palette.js';

export const FORM_LIMITS = Object.freeze({
  tag: 22, titleLine: 130, subtitle: 80, stamp: 18, cellStamp: 10, number: 5, meterLabel: 16, words: 24, cellName: 18, cellSays: 28, caption: 160, after: 160, summary: 240, altText: 200,
});
const MAX_MINIS = 4;
const CELLS = 4;
const AROUND = Object.freeze(['loop', 'again']);

/**
 * @typedef {object} Mascot
 * @property {string} face
 * @property {boolean} shirt
 * @property {string} holding - an object, or empty
 *
 * @typedef {object} Mini one mini picture for inside the article
 * @property {string} after - a few words of the article, exactly as written: the picture goes to that paragraph
 * @property {'left'|'right'|'all'} align
 * @property {'color'|'white'|'night'} ground
 * @property {string} [object]
 * @property {string} [label]
 * @property {Mascot|null} [mascot]
 * @property {''|'loop'|'again'} [around]
 * @property {string} [stamp]
 * @property {string} [words]
 * @property {string} caption
 * @property {{ object: string, label: string, stamp: string, name: string, says: string }[]} [cells] - four, for a full-width picture
 *
 * @typedef {object} PictureForm
 * @property {string} style - the pack's name
 * @property {string} provider - a provider slug, or 'none'
 * @property {string} tag
 * @property {string[]} title - up to three lines; the last one is the payoff
 * @property {string} subtitle
 * @property {string} layout - one of the pack's
 * @property {string} object - an object of the pack, or its mascot's key
 * @property {string} label - a few letters on the object
 * @property {Mascot|null} mascot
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
const objectOf = (pack, value, otherwise = '') => (typeof value === 'string' && Object.hasOwn(pack.library, value) ? value : otherwise);
const labelOf = (pack, object, value) => clean(value, pack.library[object]?.labelMax ?? 0);

/** The mascot as a form gives it, under its own name in the pack or as `mascot`; null when the pack has none. */
function mascotOf(pack, given) {
  const { mascot } = pack;
  const value = mascot && (given[mascot.key] ?? given.mascot);
  if (!isObject(value)) return null;
  const face = Object.hasOwn(mascot.faces, String(value.face)) ? value.face : Object.keys(mascot.faces)[0];
  return { face, shirt: value.shirt === true, holding: objectOf(pack, value.holding) };
}

function meterOf(value) {
  if (!isObject(value)) return null;
  const [valueLabel, limitLabel] = [value.valueLabel, value.limitLabel].map((label) => clean(label, FORM_LIMITS.meterLabel));
  const at = Number(value.value);
  return at >= 5 && at <= 95 && valueLabel && limitLabel ? { value: at, valueLabel, limitLabel } : null;
}

/** Four things to compare, or null when there are not exactly four whole ones. */
function cellsOf(pack, value) {
  const cells = listOf(value).map((cell) => {
    const object = objectOf(pack, cell.object);
    return { object, label: labelOf(pack, object, cell.label), stamp: clean(cell.stamp, FORM_LIMITS.cellStamp), name: clean(cell.name, FORM_LIMITS.cellName), says: clean(cell.says, FORM_LIMITS.cellSays) };
  });
  return cells.length === CELLS && cells.every(({ object, name }) => object && name) ? cells : null;
}

/** One mini picture, or null when there is nothing on it. */
function miniOf(pack, value) {
  const base = { after: clean(value.after, FORM_LIMITS.after), caption: clean(value.caption, FORM_LIMITS.caption), ground: oneOf(value.ground, GROUNDS, 'color') };
  const cells = cellsOf(pack, value.cells);
  if (cells) return { ...base, align: 'all', ground: 'white', cells };
  const object = objectOf(pack, value.object);
  const mascot = mascotOf(pack, value);
  if (!object && !mascot) return null;
  return {
    ...base, object, mascot, align: oneOf(value.align, ['left', 'right'], 'right'), label: labelOf(pack, object, value.label), around: oneOf(value.around, AROUND, ''),
    stamp: clean(value.stamp, FORM_LIMITS.stamp), words: clean(value.words, FORM_LIMITS.words).split(' ').slice(0, 3).join(' '),
  };
}

/** The layout, and what stands on it, made to agree with each other. */
function sceneOf(pack, value) {
  const { mascot, layouts, plainObject } = pack;
  const number = clean(value.number, FORM_LIMITS.number);
  const layout = oneOf(value.layout, layouts.filter((name) => name !== 'number' || number), layouts[0]);
  const alone = Boolean(mascot) && value.object === mascot.key;
  const object = alone ? mascot.key : objectOf(pack, value.object, plainObject);
  return {
    layout,
    number: layout === 'number' ? number || '?' : '',
    object,
    label: labelOf(pack, object, value.label),
    mascot: alone ? (mascotOf(pack, value) ?? mascotOf(pack, { mascot: {} })) : null,
  };
}

/** The title's lines: one to three as they came, or all of them on one when there are more. */
function titleOf(value) {
  const lines = (Array.isArray(value) ? value : [value]).map((line) => clean(line, FORM_LIMITS.titleLine)).filter(Boolean);
  return lines.length > 3 ? [lines.join(' ')] : lines;
}

/**
 * A form that is safe to draw, from one that came from anywhere.
 *
 * @param {object} pack - read by check.js
 * @param {unknown} value
 * @returns {PictureForm}
 */
export function checkForm(pack, value) {
  const given = isObject(value) ? value : {};
  return {
    style: pack.name,
    provider: knownProvider(given.provider),
    tag: clean(given.tag, FORM_LIMITS.tag).toUpperCase(),
    title: titleOf(given.title),
    subtitle: clean(given.subtitle, FORM_LIMITS.subtitle),
    ...sceneOf(pack, given),
    stamp: clean(given.stamp, FORM_LIMITS.stamp),
    meter: meterOf(given.meter),
    summary: clean(given.summary, FORM_LIMITS.summary),
    altText: clean(given.altText, FORM_LIMITS.altText),
    minis: listOf(given.minis).map((mini) => miniOf(pack, mini)).filter(Boolean).slice(0, MAX_MINIS),
  };
}

const list = (entries) => entries.map(([name, what]) => `- ${name}: ${what}`).join('\n');
/** What each layout of draw/picture.js is for. */
const LAYOUT_USE = Object.freeze({ side: 'a short title with the object beside it', poster: 'a long title across the top', number: 'one figure from the article is the whole story' });

/** The mascot's faces, for `{{faces}}` in a pack's prompt. */
export const facesGuide = ({ mascot }) => (mascot ? list(Object.entries(mascot.faces).map(([name, { when }]) => [name, when])) : '');

/** The form explained to whoever fills it in, for `{{form}}` in a pack's prompt. */
export function formGuide(pack) {
  const mascotLine = pack.mascot ? `\n  "${pack.mascot.key}": null,` : '';
  const objects = Object.entries(pack.library).map(([name, { stands, labelMax }]) => [name, labelMax ? `${stands} (label: up to ${labelMax} characters)` : stands]);
  return `The form is JSON with these fields:
{
  "tag": "the topic in two or three words, at most ${FORM_LIMITS.tag} characters",
  "title": ["the article's own title in two or three short lines, its words in their own order; it may stop before a colon or a dash. The last line stands out"],
  "subtitle": "what the reader gets, in one plain phrase of at most ${FORM_LIMITS.subtitle - 10} characters",
  "layout": "one of: ${pack.layouts.map((name) => `${name} (${LAYOUT_USE[name]})`).join(', ')}",
  "object": "the name of one object from the library",${mascotLine}
  "label": "a few letters on the object, only when the library says it takes a label; otherwise empty",
  "number": "for the number layout only: the figure, at most ${FORM_LIMITS.number} characters",
  "stamp": "a real result, code or outcome, exactly as the article writes it, at most ${FORM_LIMITS.stamp} characters; empty when it has none",
  "meter": null, or { "value": a percentage of the limit, "valueLabel": "the threshold", "limitLabel": "the limit" } when the article has a threshold below a limit,
  "summary": "one sentence on what the cover shows and stands for",
  "altText": "one sentence for someone who cannot see the cover",
  "minis": [three or four small pictures, spread over the article]
}

A small picture draws one sentence of the article:
{
  "after": "6 to 12 words copied exactly from its paragraph",
  "align": "left or right",
  "ground": "color, white, or night for something that happens at night",
  "object": "the name of one object", "label": "as above",${mascotLine}
  "around": "loop for what goes round and round, again for what is tried again, or empty",
  "stamp": "a real result from the article, or empty",
  "words": "at most three words, only when there is no stamp",
  "caption": "one sentence that says what it shows"
}
One of them may compare four things instead:
{ "after": "…", "caption": "…", "cells": [four of { "object": "…", "label": "…", "stamp": "…", "name": "at most ${FORM_LIMITS.cellName} characters", "says": "at most ${FORM_LIMITS.cellSays} characters" }] }

The library, and what each object stands for:
${list(objects)}`;
}
