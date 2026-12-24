/**
 * A list of elements found in a page by `html.js`, with the few things this app
 * does to one.
 */
import { serialize } from 'parse5';
import { attrOf, kids, textOf } from './html-tree.js';

/** A list of elements found in a page, with the few things this app does to one. */
export class Found {
  constructor(nodes) {
    this.nodes = nodes;
    this.length = nodes.length;
  }

  toArray() {
    return [...this.nodes];
  }

  /** Calls `fn(index, element)` for each, as the callers already do. */
  each(fn) {
    this.nodes.forEach((node, index) => fn(index, node));
    return this;
  }

  first() {
    return new Found(this.nodes.slice(0, 1));
  }

  /** The text of every element in the list, joined. */
  text() {
    return this.nodes.map(textOf).join('');
  }

  /** The HTML inside the first element, or null when the list is empty. */
  html() {
    return this.length ? serialize(this.nodes[0]) : null;
  }

  /**
   * With one argument, the first element's attribute (undefined when absent);
   * with two, sets it on each, as text. To take one away, use `removeAttr`.
   */
  attr(name, value) {
    if (value === undefined) return this.length ? attrOf(this.nodes[0], name) : undefined;
    for (const node of this.nodes) {
      const held = node.attrs.find((attr) => attr.name === name);
      if (held) held.value = String(value);
      else node.attrs.push({ name, value: String(value) });
    }
    return this;
  }

  removeAttr(name) {
    for (const node of this.nodes) node.attrs = node.attrs.filter((attr) => attr.name !== name);
    return this;
  }

  /**
   * Takes every element in the list out of the page, with what is inside it.
   * Each holder is rewritten once, however many of its parts go.
   */
  remove() {
    const going = new Set(this.nodes);
    const holders = new Set(this.nodes.map((node) => node.parentNode).filter(Boolean));
    for (const holder of holders) {
      holder.childNodes = holder.childNodes.filter((child) => !going.has(child));
    }
    for (const node of this.nodes) node.parentNode = null;
    return this;
  }

  /**
   * Takes every element in the list out of the page and leaves what was inside
   * it in its place. The parts themselves move up, never a copy of them.
   */
  unwrap() {
    const going = new Set(this.nodes);
    const holders = new Set();
    for (const node of this.nodes) {
      if (node.parentNode && !going.has(node.parentNode)) holders.add(node.parentNode);
    }
    for (const holder of holders) {
      const kept = [];
      const left = [...holder.childNodes].reverse();
      while (left.length) {
        const child = left.pop();
        if (!going.has(child)) {
          child.parentNode = holder;
          kept.push(child);
          continue;
        }
        const inside = kids(child);
        for (let i = inside.length - 1; i >= 0; i -= 1) left.push(inside[i]);
        inside.length = 0;
        child.parentNode = null;
      }
      holder.childNodes = kept;
    }
    return this;
  }
}
