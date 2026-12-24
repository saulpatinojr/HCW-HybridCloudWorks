/**
 * How `html.js` walks a parsed page: what is inside a node, every element under
 * one, and its text. Every walk is a loop with its own list of what is left to
 * visit, never a function that calls itself: that is what overflows on a deep
 * page. Nothing but `html.js` and the two files beside it uses this.
 */

/**
 * The parts directly inside a node. A `<template>` keeps what is inside it in
 * a separate holder (`content`), which is read as its inside here.
 */
export const kids = (node) => (node.content ? node.content.childNodes : node.childNodes) || [];

export const isElement = (node) => typeof node.tagName === 'string';

/** Every element under `root`, in reading order. */
export function elementsUnder(root) {
  const found = [];
  const left = [...kids(root)].reverse();
  while (left.length) {
    const node = left.pop();
    if (isElement(node)) found.push(node);
    const inside = kids(node);
    for (let i = inside.length - 1; i >= 0; i -= 1) left.push(inside[i]);
  }
  return found;
}

/** The text inside a node: every piece of text under it, joined. Comments are not text. */
export function textOf(start) {
  const pieces = [];
  const left = [start];
  while (left.length) {
    const node = left.pop();
    if (node.nodeName === '#text') pieces.push(node.value);
    else if (node.nodeName !== '#comment') {
      const inside = kids(node);
      for (let i = inside.length - 1; i >= 0; i -= 1) left.push(inside[i]);
    }
  }
  return pieces.join('');
}

export const attrOf = (node, name) => node.attrs?.find((attr) => attr.name === name)?.value;
