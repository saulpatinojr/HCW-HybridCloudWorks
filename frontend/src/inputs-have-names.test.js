/**
 * Every box a visitor types into or picks from under src has a spoken name
 * (#1958, #2029): the shared text box (`<Input>`), the shared multi-line box
 * (`<Textarea>`), the shared pull-down (named on its `<SelectTrigger>`, the
 * button that opens it), and the plain `<input>`, `<textarea>` and `<select>`.
 *
 * The spoken name is what a screen reader says for a control. Until #1958 the
 * shared box made one from its placeholder (the grey example text), which
 * hid every box that had no label of its own, and read the placeholder out in
 * place of a visible label where there was one. The box no longer does that,
 * so each use has to be named on purpose. This reads every source file and
 * fails on a box that is named by none of these:
 *
 * - an `aria-label` or `aria-labelledby` attribute on the box;
 * - a `<label>` or `<Label>` wrapped around it that says something, when the
 *   box is the first thing in it that takes a label (a label names one box);
 * - an `id` that a `htmlFor` in the same component points at, written the
 *   same way (`id="x"` with `htmlFor="x"`, or `id={titleId}` with
 *   `htmlFor={titleId}`), on a label that says something (any other element
 *   written with `htmlFor` is taken to draw one). "The same component" is one
 *   statement at the top level of the file, and whatever is written in it;
 * - an `id` shared with a wrapper around the box, declared in the same file,
 *   that takes `id` as a prop and renders `htmlFor={id}` in its own body (the
 *   `<Field id="x" label="…">` pattern), or passes that id on to the shared
 *   admin field or to another such wrapper;
 * - the shared admin field around the box (`<AdminField label="…">`, from
 *   `components/admin/shared/AdminField.jsx`), given a `label` that is not
 *   blank. Drawn with `wrap`, its label is around the box, so the rule for a
 *   label around a box applies and an id counts for nothing. Drawn without,
 *   the box has the same `id` as the field, or takes the field's id through
 *   a function child (`{({ id }) => <Input id={id} />}`);
 * - a label beside the place the box's own component is drawn. A box in a
 *   small component of its own (`function Box({ id }) { return <Input id={id}
 *   />; }`) is followed to every element that draws that component, by its
 *   name or by a name it was given (`const Kind = KINDS[kind]`); each of
 *   those must be tied to a label by the rules above, with the id the box
 *   has there, and there must be at least one.
 *
 * A label "says something" when words or a value in braces are written in
 * it. An element that holds nothing (`<Search />`) is taken for an icon, so a
 * label whose words come only from such an element is refused: write the
 * words in the label, or name the box with `aria-label`.
 *
 * A `type="hidden"` box is never shown or read, so it needs no name; nor does
 * a plain button-like `<input>` (`type="submit"`, `"button"`, `"reset"` or
 * `"image"`, which take their name from their own value), nor a box written
 * with the class `hidden` (it is not drawn, so it is not read either; a file
 * box opened by a named button is written this way), nor a trap box for
 * robots that is written `aria-hidden="true"` with `tabIndex={-1}` (no one
 * can reach it, and it must not be read). The two shared boxes' own files
 * (`components/ui/input.jsx` and `textarea.jsx`) are not read: each passes on
 * the name its caller gives it.
 *
 * This reads the code, not the page, so an id or label that arrives only
 * through a `{...spread}` cannot be seen: write it on the box.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parse } from '@typescript-eslint/parser';

const SRC = import.meta.dirname;
const SOURCE = /\.(js|jsx|ts|tsx)$/;
const TEST = /\.test\.(js|jsx|ts|tsx)$/;
const SKIP_DIRS = new Set(['__tests__', 'node_modules']);
/** The shared boxes themselves, which pass on whatever name their caller gives. */
const WRAPPERS = new Set(['components/ui/input.jsx', 'components/ui/textarea.jsx']);

/** Every non-test source file under a directory, so a new file is read without being listed. */
function sourceFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      sourceFiles(path, out);
    } else if (SOURCE.test(name) && !TEST.test(name)) {
      out.push(path);
    }
  }
  return out;
}

const elementName = (node) => node.openingElement.name.name;

/** The boxes that need a name: shared components and plain elements. */
const CONTROLS = new Set(['Input', 'Textarea', 'SelectTrigger', 'input', 'textarea', 'select']);
const LABELS = new Set(['label', 'Label']);
// What a label wrapped around several things names: only the first of these
// inside it (the HTML rule; see "labeled control" in the HTML standard,
// https://html.spec.whatwg.org/multipage/forms.html#the-label-element).
const TAKES_A_LABEL = new Set([
  ...CONTROLS,
  ...['button', 'Button', 'Switch', 'Checkbox', 'meter', 'output', 'progress'],
]);
// An input that is a button takes its name from an attribute, not a label:
// submit and reset fall back to the browser's own word only when `value` is
// left out (an empty `value=""` leaves them unnamed), a plain button has no
// name without `value`, and an image button is named by `alt`.
const NAME_SOURCE_BY_TYPE = new Map([
  ['"submit"', { attribute: 'value', optional: true }],
  ['"reset"', { attribute: 'value', optional: true }],
  ['"button"', { attribute: 'value', optional: false }],
  ['"image"', { attribute: 'alt', optional: false }],
]);
// A class list that hides the box at every size: `hidden`, and no breakpoint
// or state class (`md:block`, `peer-checked:flex`) that shows it again.
const ALWAYS_HIDDEN = (classes) =>
  /(^|\s)hidden(\s|$)/.test(classes) &&
  !/(^|\s)[\w-]+:(block|inline|inline-block|flex|inline-flex|grid|inline-grid|table|contents|flow-root|list-item)(\s|$)/.test(
    classes
  );

const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const isFunction = (node) => Boolean(node) && FUNCTIONS.has(node.type);
// Keys of a syntax-tree node that hold no child nodes of the code itself.
const NOT_CHILDREN = new Set(['parent', 'loc', 'range', 'tokens', 'comments']);

/** The child nodes of one syntax-tree node, in the order they are written. */
function childNodes(node) {
  const out = [];
  for (const key of Object.keys(node)) {
    if (NOT_CHILDREN.has(key)) continue;
    const child = node[key];
    if (Array.isArray(child)) out.push(...child.filter((c) => c && typeof c.type === 'string'));
    else if (child && typeof child.type === 'string') out.push(child);
  }
  return out;
}

/** Whether a parameter (or a part of one) gives a value the name `name`. */
function binds(pattern, name) {
  if (!pattern) return false;
  if (pattern.type === 'Identifier') return pattern.name === name;
  if (pattern.type === 'AssignmentPattern') return binds(pattern.left, name);
  if (pattern.type === 'RestElement') return binds(pattern.argument, name);
  if (pattern.type === 'ArrayPattern') return pattern.elements.some((e) => binds(e, name));
  if (pattern.type === 'ObjectPattern') {
    return pattern.properties.some((p) => binds(p.type === 'Property' ? p.value : p, name));
  }
  return false;
}

/**
 * The props a function takes apart in the brackets of its first argument, as
 * `[prop, the name it gives the value]`: `['id', 'id']` for `({ id })`,
 * `['id', 'fieldId']` for `({ id: fieldId })`.
 */
function propsTaken(fn) {
  const [first] = fn.params;
  if (first?.type !== 'ObjectPattern') return [];
  const out = [];
  for (const property of first.properties) {
    if (property.type !== 'Property' || property.computed) continue;
    const value =
      property.value.type === 'AssignmentPattern' ? property.value.left : property.value;
    if (value.type === 'Identifier')
      out.push([property.key.name ?? property.key.value, value.name]);
  }
  return out;
}
/** The name a function gives the `id` prop it is handed, or null when it takes none that way. */
const idParameter = (fn) => propsTaken(fn).find(([prop]) => prop === 'id')?.[1] ?? null;
/** The prop a function is handed under the name `local`, or null. */
const propHeldAs = (fn, local) => propsTaken(fn).find(([, name]) => name === local)?.[0] ?? null;

/**
 * The names a value is worked out from: `spec` for `spec.id`, `id` and `item`
 * for `${id}-${item.id}`. Not the words after a dot, the keys of an object,
 * or anything inside a function written in the value.
 */
function namesIn(expression) {
  const out = [];
  (function look(node) {
    if (isFunction(node)) return;
    if (node.type === 'Identifier') out.push(node.name);
    else if (node.type === 'MemberExpression') {
      look(node.object);
      if (node.computed) look(node.property);
    } else if (node.type === 'Property') {
      if (node.computed) look(node.key);
      look(node.value);
    } else childNodes(node).forEach(look);
  })(expression);
  return out;
}

/** Whether a function gives a value the name `name`: as an argument, or anywhere inside it. */
function declares(fn, name) {
  let found = false;
  (function look(node) {
    if (found) return;
    if (isFunction(node) && (node.id?.name === name || node.params.some((p) => binds(p, name)))) {
      found = true;
    } else if (node.type === 'VariableDeclarator' && binds(node.id, name)) found = true;
    else if (node.type === 'CatchClause' && binds(node.param, name)) found = true;
    else childNodes(node).forEach(look);
  })(fn);
  return found;
}

/** The function a `const Name = …` holds: written there, or inside `memo(…)` or `forwardRef(…)`. */
function functionIn(init) {
  if (isFunction(init)) return init;
  if (init?.type !== 'CallExpression') return null;
  const called = init.callee.type === 'MemberExpression' ? init.callee.property : init.callee;
  return ['memo', 'forwardRef'].includes(called.name) ? functionIn(init.arguments[0]) : null;
}

/** Whether a value calls something: `useId()` gives a new value each place it is written. */
function calls(expression) {
  let found = false;
  (function look(node) {
    if (node.type === 'CallExpression' || node.type === 'NewExpression') found = true;
    else if (!found) childNodes(node).forEach(look);
  })(expression);
  return found;
}

/** Every box in one file's text that has no name, as `line` numbers. */
function unnamedInputs(text) {
  const ast = parse(text, {
    ecmaFeatures: { jsx: true },
    ecmaVersion: 'latest',
    sourceType: 'module',
    range: true,
    loc: true,
  });
  const source = (node) => text.slice(node.range[0], node.range[1]);
  // How an id or htmlFor value is written, so the two can be compared.
  const written = (value) => {
    if (!value) return null;
    if (value.type === 'Literal') return JSON.stringify(value.value);
    if (value.type === 'JSXExpressionContainer') return source(value.expression);
    return null;
  };
  const attribute = (node, name) =>
    node.openingElement.attributes.find((a) => a.type === 'JSXAttribute' && a.name.name === name);
  // An attribute written with an empty or blank text, as "" or {''} or {``}.
  const isBlank = (value) => {
    const inner = value?.type === 'JSXExpressionContainer' ? value.expression : value;
    if (inner?.type === 'Literal') return typeof inner.value === 'string' && !inner.value.trim();
    if (inner?.type === 'TemplateLiteral' && inner.expressions.length === 0) {
      return !inner.quasis
        .map((q) => q.value.cooked)
        .join('')
        .trim();
    }
    return false;
  };
  // Present and not blank: a name a screen reader can say.
  const hasText = (node, name) => {
    const own = attribute(node, name);
    return Boolean(own) && Boolean(own.value) && !isBlank(own.value);
  };

  // One pass over the tree: each node's parent, every element in the order it
  // is written, every function the file declares under a name, and where the
  // name `AdminField` is imported from.
  const parents = new Map();
  const elements = [];
  const declared = new Map();
  const values = new Map();
  let adminFieldSource = null;
  const add = (map, name, node) => map.set(name, [...(map.get(name) ?? []), node]);
  (function walk(node, parent) {
    parents.set(node, parent);
    if (node.type === 'JSXElement') elements.push(node);
    if (node.type === 'FunctionDeclaration' && node.id) add(declared, node.id.name, node);
    if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier' && node.init) {
      const fn = functionIn(node.init);
      if (fn) add(declared, node.id.name, fn);
      // Anything else a name is given: a list of components to pick from
      // (`const KINDS = { text: TextBox }`), or the one picked
      // (`const Box = KINDS[kind]`).
      else add(values, node.id.name, node.init);
    }
    if (node.type === 'ImportDeclaration') {
      const named = node.specifiers.some((s) => s.local.name === 'AdminField');
      if (named) adminFieldSource = node.source.value;
    }
    for (const child of childNodes(node)) walk(child, node);
  })(ast, null);

  /** The elements around a node, nearest first. */
  const elementsAround = (node) => {
    const out = [];
    for (let n = parents.get(node); n; n = parents.get(n)) {
      if (n.type === 'JSXElement') out.push(n);
    }
    return out;
  };
  // The part of the file a label and its box must share: one statement at the
  // top level of the file, which is one component (or one helper) and
  // whatever is written inside it. A `htmlFor` in another component of the
  // same file points at a different box, even when the two ids are written
  // the same way (`{id}` in both).
  const partOf = (node) => {
    let n = node;
    while (parents.get(n) && parents.get(n) !== ast) n = parents.get(n);
    return n;
  };

  // Whether a label has something to say: words written in it, or a value in
  // braces. A box inside it is not its words, and nor is an element that
  // holds nothing (an icon).
  const isControl = (node) => node.type === 'JSXElement' && CONTROLS.has(elementName(node));
  const says = (node) => {
    if (node.type === 'JSXText') return Boolean(node.value.trim());
    if (node.type === 'JSXExpressionContainer') return valueSays(node.expression);
    if (node.type === 'JSXElement' || node.type === 'JSXFragment') {
      return !isControl(node) && node.children.some(says);
    }
    return false;
  };
  // A value in braces: `{label}` or `{t('x')}` is taken to say something, a
  // blank text (`{''}`) and a comment say nothing, and a value that only
  // draws elements (`{open && <Input />}`) says what those elements say.
  const valueSays = (expression) => {
    if (expression.type === 'JSXEmptyExpression' || isBlank(expression)) return false;
    let drawsElements = false;
    let words = false;
    (function look(node) {
      if (node.type === 'JSXElement' || node.type === 'JSXFragment') {
        drawsElements = true;
        if (says(node)) words = true;
        return;
      }
      if (node.type === 'Literal' && typeof node.value === 'string' && node.value.trim()) {
        words = true;
      }
      childNodes(node).forEach(look);
    })(expression);
    return words || !drawsElements;
  };
  const labelSays = (node) => !LABELS.has(elementName(node)) || says(node);

  const holds = (outer, inner) =>
    outer.range[0] <= inner.range[0] && inner.range[1] <= outer.range[1];
  // Two elements of which only one is ever drawn: the two sides of `a ? … : …`.
  const eitherOr = (one, other) => {
    const above = new Map();
    for (let n = one; parents.get(n); n = parents.get(n)) above.set(parents.get(n), n);
    let n = other;
    while (parents.get(n) && !above.has(parents.get(n))) n = parents.get(n);
    const fork = parents.get(n);
    if (fork?.type !== 'ConditionalExpression') return false;
    const sides = [fork.consequent, fork.alternate];
    return sides.includes(n) && sides.includes(above.get(fork)) && n !== above.get(fork);
  };
  // A label drawn around a box names it only when the label says something
  // and the box is the first thing inside it that takes a label.
  const firstInside = (label, box) => {
    for (const element of elements) {
      if (element === box) return true;
      if (element === label || !holds(label, element) || holds(element, box)) continue;
      if (!TAKES_A_LABEL.has(elementName(element))) continue;
      if (written(attribute(element, 'type')?.value) === '"hidden"') continue;
      if (!eitherOr(element, box)) return false;
    }
    return false;
  };

  // The ids a label points at, kept apart for each part of the file. A
  // `<label htmlFor>` or `<Label htmlFor>` with nothing to say names nothing.
  const labelTargets = new Map();
  for (const element of elements) {
    const target = written(attribute(element, 'htmlFor')?.value);
    if (!target || !labelSays(element)) continue;
    const part = partOf(element);
    labelTargets.set(part, (labelTargets.get(part) ?? new Set()).add(target));
  }

  // The shared admin field (components/admin/shared/AdminField.jsx) is known
  // by its name, unless this file declares something else under that name or
  // imports the name from another file.
  const isSharedField = (name) =>
    name === 'AdminField' &&
    !declared.has(name) &&
    (adminFieldSource === null || /(^|\/)AdminField(\.jsx?)?$/.test(adminFieldSource));
  // Its label says nothing without a `label`, or with a blank one.
  const fieldHasLabel = (field) => hasText(field, 'label');
  // With `wrap` (written bare or as `{true}`) it draws its label around the
  // control and renders no `for`, so the label names the box by holding it.
  const fieldWraps = (field) => {
    const wrap = attribute(field, 'wrap');
    return Boolean(wrap) && (!wrap.value || written(wrap.value) === 'true');
  };
  // A function given to the field as its child is handed the field's id; a
  // box that writes that id (`id={id}`, or `id={control.id}`) is the box the
  // field's label points at.
  const takesIdFromField = (field, box) => {
    let child = box;
    while (parents.get(child) !== field) child = parents.get(child);
    if (child.type !== 'JSXExpressionContainer' || !isFunction(child.expression)) return false;
    const value = attribute(box, 'id')?.value;
    if (value?.type !== 'JSXExpressionContainer') return false;
    const id = value.expression;
    const fn = child.expression;
    const local = idParameter(fn);
    if (local) return id.type === 'Identifier' && id.name === local;
    const [whole] = fn.params;
    return (
      whole?.type === 'Identifier' &&
      id.type === 'MemberExpression' &&
      !id.computed &&
      id.object.type === 'Identifier' &&
      id.object.name === whole.name &&
      id.property.name === 'id'
    );
  };

  // A wrapper declared here that ties its own `id` prop to a label: inside
  // its own body it renders `htmlFor={id}`, or passes the id to the shared
  // admin field (which renders the label) or to another such wrapper. This
  // reads the function itself, so a later function in the file, a different
  // `id` inside a nested function, and an attribute that only ends in `id`
  // (`data-id`) do not count.
  const labelsItsId = (fn, seen = new Set()) => {
    if (seen.has(fn)) return false;
    seen.add(fn);
    const local = idParameter(fn);
    if (!local) return false;
    const isItsId = (value) =>
      value?.type === 'JSXExpressionContainer' &&
      value.expression.type === 'Identifier' &&
      value.expression.name === local;
    let found = false;
    (function look(node) {
      if (found) return;
      if (isFunction(node) && node.params.some((p) => binds(p, local))) return;
      if (node.type === 'JSXElement') {
        if (isItsId(attribute(node, 'htmlFor')?.value) && labelSays(node)) found = true;
        else if (isItsId(attribute(node, 'id')?.value) && labelsTheIdItIsGiven(node, seen)) {
          found = true;
        }
      }
      childNodes(node).forEach(look);
    })(fn.body);
    return found;
  };
  // An element that renders a label for the `id` written on it. The shared
  // field does, unless it is drawn with `wrap` (it then renders no `for`; its
  // label names the first box inside it, which `isNamed` looks at). A wrapper
  // that takes a `label` prop is given one that is not blank.
  const labelsTheIdItIsGiven = (element, seen) => {
    const name = elementName(element);
    if (isSharedField(name)) return fieldHasLabel(element) && !fieldWraps(element);
    const wrappers = declared.get(name) ?? [];
    const takesLabel = wrappers.some((fn) => propsTaken(fn).some(([prop]) => prop === 'label'));
    if (takesLabel && !hasText(element, 'label')) return false;
    return wrappers.length > 0 && wrappers.every((fn) => labelsItsId(fn, new Set(seen)));
  };
  // The shared field gives its id to its child when the child is one element
  // with no id of its own. If that element is not the box (a `<div>` around
  // the box, say), the label points at the element and not at the box.
  const idLandsOnBox = (field, box) => {
    const drawn = field.children.filter((c) => c.type !== 'JSXText' || c.value.trim());
    const [only] = drawn;
    return !(
      drawn.length === 1 &&
      only.type === 'JSXElement' &&
      only !== box &&
      !attribute(only, 'id')
    );
  };

  // Where a component is drawn: every element written with its name, or with
  // a name that was given it (`const Box = KINDS[kind]`, where `KINDS` lists
  // the component or holds it).
  // A value keeps a component when the function is written in it as one of
  // its entries or choices (`{ text: (props) => … }`, `a ? One : Two`), not
  // when the function is only handed to a call (`rows.map((row) => …)`).
  const KEEPS = new Set([
    ...['ObjectExpression', 'Property', 'ArrayExpression', 'ConditionalExpression'],
    ...['LogicalExpression', 'TSAsExpression', 'TSSatisfiesExpression'],
  ]);
  const keeps = (value, fn) => {
    if (!holds(value, fn)) return false;
    for (let n = fn; n !== value; n = parents.get(n)) {
      const up = parents.get(n);
      const wrapped = up.type === 'CallExpression' && functionIn(up) !== null;
      if (!KEEPS.has(up.type) && !wrapped) return false;
    }
    return true;
  };
  const refersTo = (name, fn, seen) => {
    if (seen.has(name)) return false;
    seen.add(name);
    if (declared.get(name)?.includes(fn)) return true;
    return (values.get(name) ?? []).some(
      (value) => keeps(value, fn) || namesIn(value).some((other) => refersTo(other, fn, seen))
    );
  };
  const drawn = new Map();
  const usesOf = (fn) => {
    if (!drawn.has(fn)) {
      drawn.set(
        fn,
        elements.filter((element) => {
          const name = elementName(element);
          return typeof name === 'string' && /^[A-Z]/.test(name) && refersTo(name, fn, new Set());
        })
      );
    }
    return drawn.get(fn);
  };
  const functionsAround = (node) => {
    const out = [];
    for (let n = parents.get(node); n; n = parents.get(n)) if (isFunction(n)) out.push(n);
    return out;
  };

  // A box whose label is in another component of the file: the box sits in a
  // component of its own, and the label is beside the place that component is
  // drawn. Each place it is drawn is looked at with the id the box has there:
  // the same id when it is fixed (`id="files"`, or a value from the top of
  // the file), or the value handed in when the id is a prop (`id={id}` drawn
  // as `<Box id="t" />` is "t"; `id={spec.id}` drawn as `<Box spec={row} />`
  // is `row.id`). `OPAQUE` marks an id that was put together and cannot be
  // followed any further.
  const OPAQUE = Symbol('an id that cannot be followed further');
  const whereDrawn = (node, expression) => {
    if (expression === OPAQUE) return null;
    const around = functionsAround(node);
    if (!around.length) return null;
    const names = expression ? namesIn(expression) : [];
    const made = Boolean(expression) && calls(expression);
    if (!made && names.every((name) => !around.some((fn) => declares(fn, name)))) {
      return usesOf(around.at(-1)).map((use) => ({ use, expression, same: true }));
    }
    let root = expression;
    while (root.type === 'MemberExpression' && !root.computed) root = root.object;
    if (root.type !== 'Identifier') return null;
    const fn = around.find((f) => f.params.some((p) => binds(p, root.name)));
    const prop = fn && propHeldAs(fn, root.name);
    if (!prop) return null;
    return usesOf(fn).map((use) => {
      const value = attribute(use, prop)?.value;
      if (root === expression) {
        const handed = value?.type === 'JSXExpressionContainer' ? value.expression : null;
        return { use, id: written(value), expression: handed };
      }
      if (value?.type !== 'JSXExpressionContainer') return { use, id: null };
      const rest = text.slice(root.range[1], expression.range[1]);
      // Anything but a plain name is put in brackets, so `a || b` handed in
      // becomes `(a || b).id`, which is what the box's id is.
      const plain = ['Identifier', 'MemberExpression'].includes(value.expression.type);
      const handed = plain ? source(value.expression) : `(${source(value.expression)})`;
      return { use, id: handed + rest, expression: OPAQUE };
    });
  };

  // Whether something ties the id written on a box (or handed to the
  // component that holds the box) to a label.
  const tiedToLabel = (node, id, expression, hops = 0) => {
    if (!id) return false;
    // A label in the same part of the file points at it.
    if (labelTargets.get(partOf(node))?.has(id)) return true;
    // It sits in the shared field, or in a wrapper declared here, that was
    // given the same id and renders the label for it.
    const given = elementsAround(node).filter((a) => written(attribute(a, 'id')?.value) === id);
    const names = (a) =>
      labelsTheIdItIsGiven(a, new Set()) &&
      (!isSharedField(elementName(a)) || idLandsOnBox(a, node));
    if (given.some(names)) return true;
    // The label is where the box's component is drawn: every such place, and
    // at least one.
    if (hops >= 3) return false;
    const places = whereDrawn(node, expression);
    return (
      Boolean(places?.length) &&
      places.every((p) => tiedToLabel(p.use, p.same ? id : p.id, p.expression, hops + 1))
    );
  };

  // A button-like input named by its own attribute (see NAME_SOURCE_BY_TYPE).
  const namedByOwnAttribute = (node, type) => {
    if (!NAME_SOURCE_BY_TYPE.has(type)) return false;
    const { attribute: name, optional } = NAME_SOURCE_BY_TYPE.get(type);
    if (!attribute(node, name)) return optional;
    return hasText(node, name);
  };

  // A box that needs no label: it names itself, or it is never shown or read.
  const needsNoLabel = (node) => {
    if (hasText(node, 'aria-label') || hasText(node, 'aria-labelledby')) return true;
    const type = written(attribute(node, 'type')?.value);
    if (type === '"hidden"') return true;
    if (elementName(node) === 'input' && namedByOwnAttribute(node, type)) return true;
    const className = attribute(node, 'className')?.value;
    if (className?.type === 'Literal' && ALWAYS_HIDDEN(className.value)) return true;
    return (
      written(attribute(node, 'aria-hidden')?.value) === '"true"' &&
      written(attribute(node, 'tabIndex')?.value) === '-1'
    );
  };

  const isNamed = (node) => {
    if (needsNoLabel(node)) return true;
    const around = elementsAround(node);
    // A label around the box, written here or drawn by the shared field.
    const own = attribute(node, 'id')?.value;
    // A label that also has a `htmlFor` names the box it points at, not the one it holds.
    const pointsHere = (a) =>
      !attribute(a, 'htmlFor') || written(attribute(a, 'htmlFor').value) === written(own);
    const wraps = (a) =>
      LABELS.has(elementName(a)) && says(a) && pointsHere(a) && firstInside(a, node);
    if (around.some(wraps)) return true;
    const fields = around.filter((a) => isSharedField(elementName(a)) && fieldHasLabel(a));
    if (fields.some((a) => fieldWraps(a) && firstInside(a, node))) return true;
    if (!written(own)) return false;
    if (fields.some((a) => !fieldWraps(a) && takesIdFromField(a, node))) return true;
    const expression = own.type === 'JSXExpressionContainer' ? own.expression : null;
    return tiedToLabel(node, written(own), expression);
  };

  return elements
    .filter((node) => CONTROLS.has(elementName(node)) && !isNamed(node))
    .map((node) => node.loc.start.line);
}

describe('the boxes a visitor types into or picks from', () => {
  it('have a spoken name everywhere they are used under src', () => {
    const files = sourceFiles(SRC);
    expect(files.length).toBeGreaterThan(100);
    let checked = 0;
    const offenders = [];
    for (const file of files) {
      if (WRAPPERS.has(relative(SRC, file).replace(/\\/g, '/'))) continue;
      const text = readFileSync(file, 'utf8');
      if (!/<(Input|Textarea|SelectTrigger|input|textarea|select)\b/.test(text)) continue;
      checked += 1;
      for (const line of unnamedInputs(text)) {
        offenders.push(`${relative(SRC, file).replace(/\\/g, '/')}:${line}`);
      }
    }
    expect(checked).toBeGreaterThan(50);
    expect(offenders).toEqual([]);
    // It parses every file that holds a box, which takes several seconds when
    // the whole suite is running beside it.
  }, 60_000);

  it('accepts each way of naming a box, and refuses a placeholder alone', () => {
    const named = [
      '<Input aria-label="Search" />',
      '<Input aria-labelledby="h" />',
      '<label>Search <Input /></label>',
      '<><Label htmlFor="s">Search</Label><Input id="s" /></>',
      '<><label htmlFor={id}>Search</label><Input id={id} /></>',
      '<Input type="hidden" name="token" />',
      '<Textarea aria-label="Notes" />',
      '<><Label htmlFor={id}>Model</Label><Select><SelectTrigger id={id} /></Select></>',
      '<label>Pick <select><option>a</option></select></label>',
      '<><h2 id="h">Notes</h2><textarea aria-labelledby="h" /></>',
      '<input type="submit" value="Send" />',
      '<input type="submit" />',
      '<input type="reset" />',
      '<input type="button" value="Add row" />',
      '<input type="image" src="/go.png" alt="Go" />',
      '<input type="file" className="hidden" />',
      '<input type="text" aria-hidden="true" tabIndex={-1} />',
    ];
    for (const jsx of named) {
      expect(unnamedInputs(`const A = () => ${jsx};`), jsx).toEqual([]);
    }
    const wrapper = `function Field({ id, label, children }) {
      return <div><Label htmlFor={id}>{label}</Label>{children}</div>;
    }
    const A = () => <Field id="t" label="Title"><Input id="t" /></Field>;`;
    expect(unnamedInputs(wrapper)).toEqual([]);
    // The shared admin field renders the label, so its id names the box, used
    // directly or through a wrapper declared in the file that passes its id on.
    expect(
      unnamedInputs(
        'const A = () => <AdminField id="t" label="Title"><Input id="t" /></AdminField>;'
      )
    ).toEqual([]);
    const passesOn = `function Row({ id, label, children }) {
      return <AdminField id={id} label={label}>{children}</AdminField>;
    }
    const A = () => <Row id="t" label="Title"><Input id="t" /></Row>;`;
    expect(unnamedInputs(passesOn)).toEqual([]);
    // A wrapper that passes no id on does not name the box.
    const dropsId = `function Row({ id, label, children }) {
      return <AdminField label={label}>{children}</AdminField>;
    }
    const A = () => <Row id="t" label="Title"><Input id="t" /></Row>;`;
    expect(unnamedInputs(dropsId)).toEqual([4]);

    expect(unnamedInputs('const A = () => <Input placeholder="Keyword…" />;')).toEqual([1]);
    // The other boxes are read too, with the same rules.
    for (const jsx of [
      '<Textarea placeholder="Notes…" />',
      '<select><option>a</option></select>',
      '<textarea rows={2} />',
      '<input type="text" />',
      '<Select><SelectTrigger><SelectValue placeholder="Pick" /></SelectTrigger></Select>',
      // Hidden from a screen reader but still reached by Tab is not a trap box.
      '<input type="text" aria-hidden="true" />',
      // A class that only contains the word is not the class `hidden`.
      '<input type="file" className="overflow-hidden" />',
      // A plain button input needs `value`, and an image button needs `alt`.
      '<input type="button" />',
      '<input type="button" value="" />',
      '<input type="image" src="/go.png" />',
      // Submit and reset have the browser's word only when value is left out.
      '<input type="submit" value="" />',
      '<input type="reset" value="" />',
      // Blank names written in braces are still blank.
      '<input type="button" value={\'\'} />',
      '<input type="image" src="/go.png" alt={\'\'} />',
      '<input type="submit" value={``} />',
      '<Input aria-label="" />',
      "<Textarea aria-label={' '} />",
      '<textarea aria-labelledby="" />',
      // Hidden on a phone but shown from the md breakpoint needs a name there.
      '<input type="text" className="hidden md:block" />',
    ]) {
      expect(unnamedInputs(`const A = () => ${jsx};`), jsx).toEqual([1]);
    }
    // A label that is not tied to the box does not name it.
    expect(
      unnamedInputs('const A = () => <div><Label>Title</Label><Input placeholder="x" /></div>;')
    ).toEqual([1]);
    // The ids must match.
    expect(
      unnamedInputs('const A = () => <><Label htmlFor="a">A</Label><Input id="b" /></>;')
    ).toEqual([1]);
    // A wrapper with the same id that does not render htmlFor does not name it.
    expect(
      unnamedInputs(
        'function Box({ id, children }) { return <div>{children}</div>; }\nconst A = () => <Box id="t"><Input id="t" /></Box>;'
      )
    ).toEqual([2]);
  });
  // Each case is `[what it shows, the code, the lines of the boxes with no name]`.
  // The code is a whole made-up file, because these rules are about where in
  // a file a label is. `WAS_LOOSE` cases passed before the rule was tightened;
  // `WAS_STRICT` cases are correct forms that the older rule refused.
  const WAS_LOOSE = [
    [
      'a label in one component does not name a box in another (a fixed id)',
      `function Heading() { return <Label htmlFor="x">Name</Label>; }
       function Form() { return <Input id="x" />; }`,
      [2],
    ],
    [
      'nor when both ids are written {id}: they are two different values',
      `function Heading({ id }) { return <label htmlFor={id}>Name</label>; }
       function Form({ id }) { return <Input id={id} />; }`,
      [2],
    ],
    [
      'the shared field with no label names nothing',
      'const A = () => <AdminField id="t"><Input id="t" /></AdminField>;',
      [1],
    ],
    [
      'nor with a blank label',
      'const A = () => <AdminField id="t" label=""><Input id="t" /></AdminField>;',
      [1],
    ],
    [
      'nor drawn with wrap and a blank label',
      'const A = () => <AdminField id="t" wrap label={\'\'}><Input id="t" /></AdminField>;',
      [1],
    ],
    [
      'the shared field names the box inside it, not one beside it',
      `const A = () => <>
         <AdminField id="t" label="Title"><span /></AdminField>
         <Input id="t" />
       </>;`,
      [3],
    ],
    [
      'a component of this file that is only called AdminField is read like any wrapper',
      `function AdminField({ children }) { return <div>{children}</div>; }
       const A = () => <AdminField id="t" label="Title"><Input id="t" /></AdminField>;`,
      [2],
    ],
    [
      'and so is a name imported from some other file',
      `import AdminField from './SomethingElse';
       const A = () => <AdminField id="t" label="Title"><Input id="t" /></AdminField>;`,
      [2],
    ],
    [
      'a label with nothing in it names nothing',
      'const A = () => <><Label htmlFor="s"></Label><Input id="s" /></>;',
      [1],
    ],
    [
      'nor one closed on itself',
      'const A = () => <><Label htmlFor="s" /><Input id="s" /></>;',
      [1],
    ],
    ['nor one that holds only the box', 'const A = () => <label><Input /></label>;', [1]],
    [
      'nor one that holds an icon and the box',
      'const A = () => <label><Search /><Input /></label>;',
      [1],
    ],
    ['nor one that holds a blank text', "const A = () => <label>{''}<Input /></label>;", [1]],
    [
      'a wrapper that drops its id is not saved by a later function that renders htmlFor={id}',
      `function Row({ id, label, children }) { return <div>{children}</div>; }
       function Other({ id }) { return <label htmlFor={id}>Other</label>; }
       const A = () => <Row id="t" label="Title"><Input id="t" /></Row>;`,
      [3],
    ],
    [
      'nor by a later function that passes its own id to the shared field',
      `function Row({ id, label, children }) { return <div>{children}</div>; }
       function Other({ id }) { return <AdminField id={id} label="Other"><b /></AdminField>; }
       const A = () => <Row id="t" label="Title"><Input id="t" /></Row>;`,
      [3],
    ],
    [
      'data-id is not id',
      `function Row({ id, label, children }) {
         return <AdminField data-id={id} label={label}>{children}</AdminField>;
       }
       const A = () => <Row id="t" label="Title"><Input id="t" /></Row>;`,
      [4],
    ],
    [
      'an id of the same name inside the wrapper, but a different value, is not its id',
      `function Row({ id, rows, children }) {
         return <div>{rows.map(({ id }) => <label key={id} htmlFor={id}>Row</label>)}{children}</div>;
       }
       const A = () => <Row id="t" rows={[]}><Input id="t" /></Row>;`,
      [4],
    ],
    [
      'a wrapper whose label says nothing does not name the box',
      `function Row({ id, children }) { return <div><label htmlFor={id} />{children}</div>; }
       const A = () => <Row id="t"><Input id="t" /></Row>;`,
      [2],
    ],
    [
      'a label around two boxes names only the first',
      `const A = () => <label>Range
         <Input />
         <Input />
       </label>;`,
      [3],
    ],
    [
      'and not a box that comes after a button',
      `const A = () => <label>Name
         <button type="button">Help</button>
         <Input />
       </label>;`,
      [3],
    ],
    [
      'a fixed id whose label is in a component that never draws the box',
      `function Box() { return <Input id="files" />; }
       function Form() { return <label htmlFor="files">Files</label>; }
       function Page() { return <Box />; }`,
      [1],
    ],
    [
      'an id made inside the component is not the same value as one made elsewhere',
      `function Box() { const boxId = useId(); return <Input id={boxId} />; }
       function Form() { const boxId = useId(); return <><label htmlFor={boxId}>Files</label><Box /></>; }`,
      [1],
    ],
    [
      'the shared field drawn with wrap: an id does not name a box that comes after a button',
      `const A = () => <AdminField wrap id="t" label="When">
         <div><button type="button">Pick</button><Input id="t" /></div>
       </AdminField>;`,
      [2],
    ],
    [
      'the shared field gives its id to the element around the box, so the label points there',
      'const A = () => <AdminField id="t" label="Title"><div><Input id="t" /></div></AdminField>;',
      [1],
    ],
    [
      'a wrapper that takes a label and is given none',
      `function Field({ id, label, children }) { return <div><Label htmlFor={id}>{label}</Label>{children}</div>; }
       const A = () => <Field id="t"><Input id="t" /></Field>;`,
      [2],
    ],
    [
      'a label around a switch and a box names the switch',
      `const A = () => <label>Name
         <Switch />
         <Input />
       </label>;`,
      [3],
    ],
    [
      'a label around a box that points at another id names that one',
      'const A = () => <label htmlFor="other">Name <Input id="mine" /></label>;',
      [1],
    ],
  ];
  const WAS_STRICT = [
    [
      'a > inside a prop written before id',
      `function Row({ id, label, wide, children }) {
         return <AdminField className={wide > 1 ? 'a' : 'b'} id={id} label={label}>{children}</AdminField>;
       }
       const A = () => <Row id="t" label="Title"><Input id="t" /></Row>;`,
    ],
    [
      'a function child that writes the id the shared field hands it',
      `const A = () => <AdminField label="Title">
         {({ id, describedBy }) => <div><Input id={id} aria-describedby={describedBy} /></div>}
       </AdminField>;`,
    ],
    [
      'the same, taking the whole of what it is handed',
      'const A = () => <AdminField label="Title">{(control) => <Input id={control.id} />}</AdminField>;',
    ],
    [
      'the shared field drawn with wrap puts its label around the box',
      'const A = () => <AdminField wrap label="When"><Input /></AdminField>;',
    ],
    [
      'a wrapper written as an arrow function',
      `const Field = ({ id, label, children }) => <div><Label htmlFor={id}>{label}</Label>{children}</div>;
       const A = () => <Field id="t" label="Title"><Input id="t" /></Field>;`,
    ],
    [
      'a wrapper that passes its id on to another wrapper',
      `function Field({ id, label, children }) { return <div><Label htmlFor={id}>{label}</Label>{children}</div>; }
       function Wide({ id, label, children }) { return <Field id={id} label={label}>{children}</Field>; }
       const A = () => <Wide id="t" label="Title"><Input id="t" /></Wide>;`,
    ],
    [
      'the id is a prop, and the label is where the component is drawn',
      `function Box({ id }) { return <Input id={id} />; }
       function Form() { return <><Label htmlFor="t">Title</Label><Box id="t" /></>; }`,
    ],
    [
      'the id is renamed by the wrapper',
      `function Field({ id: fieldId, label, children }) { return <div><Label htmlFor={fieldId}>{label}</Label>{children}</div>; }
       const A = () => <Field id="t" label="Title"><Input id="t" /></Field>;`,
    ],
  ];
  // Forms the older rule let through by chance (a `htmlFor` somewhere in the
  // file was written the same way) and the new one accepts for the real reason.
  const STILL_NAMED = [
    [
      'the id is part of a prop',
      `function Box({ spec }) { return <select id={spec.id} />; }
       function Form({ specs }) {
         return specs.map((spec) => <div key={spec.id}><label htmlFor={spec.id}>{spec.label}</label><Box spec={spec} /></div>);
       }`,
    ],
    [
      'the component is picked from a list',
      `function Line({ id }) { return <Input id={id} />; }
       const KINDS = { many: ({ id }) => <Textarea id={id} />, line: Line };
       function Question({ id, kind, label }) {
         const Answer = KINDS[kind] || Line;
         return <><Label htmlFor={id}>{label}</Label><Answer id={id} /></>;
       }`,
    ],
    [
      'the component is drawn inside a wrapper that renders the label',
      `function Field({ id, label, children }) { return <div><Label htmlFor={id}>{label}</Label>{children}</div>; }
       function Pick({ id }) { return <select id={id} />; }
       const A = () => <Field id="k" label="Kind"><Pick id="k" /></Field>;`,
    ],
    [
      'the prop has a name of its own',
      `function Knob({ inputId }) { return <input id={inputId} type="text" />; }
       function Row({ name }) {
         const inputId = \`knob-\${name}\`;
         return <><label htmlFor={inputId}>{name}</label><Knob inputId={inputId} /></>;
       }`,
    ],
    [
      'the label is two components up from the box',
      `function Box() { return <Input id="files" />; }
       function Zone() { return <div><Box /></div>; }
       function Form() { return <><label htmlFor="files">Files</label><Zone /></>; }`,
    ],
    [
      'a label around the box that says a value',
      'const A = ({ label }) => <label><span>{label}</span><Input /></label>;',
    ],
    [
      'a label around one of two boxes, of which only one is ever drawn',
      'const A = ({ many }) => <label>Kind {many ? <Textarea /> : <Input />}</label>;',
    ],
    [
      "the label is beside the place the box's component is drawn (a fixed id)",
      `function Box() { return <Input id="files" />; }
       function Form() { return <><label htmlFor="files">Files</label><Box /></>; }`,
    ],
    [
      'the shared field imported from its own file',
      `import AdminField from '@/components/admin/shared/AdminField';
       const A = () => <AdminField id="t" label="Title"><Input id="t" /></AdminField>;`,
    ],
    [
      'the shared field with wrap={false} and a matching id',
      'const A = () => <AdminField wrap={false} id="t" label="Title"><Input id="t" /></AdminField>;',
    ],
    [
      'a hidden box before the real one in a label',
      'const A = () => <label>Name <input type="hidden" name="k" /><Input /></label>;',
    ],
    [
      'the label is three components up from the box',
      `function Box() { return <Input id="files" />; }
       function One() { return <Box />; }
       function Two() { return <One />; }
       function Form() { return <><label htmlFor="files">Files</label><Two /></>; }`,
    ],
    [
      'a box wrapped in memo, with the label where it is drawn',
      `const Box = memo(({ id }) => <Input id={id} />);
       function Form() { return <><Label htmlFor="t">Title</Label><Box id="t" /></>; }`,
    ],
  ];
  // Following a box to where its component is drawn has to refuse these.
  const NOT_FOLLOWED = [
    [
      'drawn in two places, one of them with no label',
      `function Box({ id }) { return <Input id={id} />; }
       function Form() { return <><Label htmlFor="t">Title</Label><Box id="t" /></>; }
       function Bare() { return <Box id="u" />; }`,
      [1],
    ],
    [
      'handed a different id from the one the label points at',
      `function Box({ id }) { return <Input id={id} />; }
       function Form() { return <><Label htmlFor="a">Title</Label><Box id="b" /></>; }`,
      [1],
    ],
    [
      'a wrap field that hands its id to a box after a button',
      `const A = () => <AdminField wrap label="When">
         {({ id }) => <div><button type="button">Pick</button><Input id={id} /></div>}
       </AdminField>;`,
      [2],
    ],
    [
      'a list made with map is not a component',
      `const Rows = items.map(({ id }) => <Input id={id} />);
       const A = () => <><Label htmlFor="t">Title</Label><Rows id="t" /></>;`,
      [1],
    ],
    [
      'an id made by a call is a new value each place it is written',
      `function Box() { return <Input id={useId()} />; }
       function Form() { return <><label htmlFor={useId()}>Files</label><Box /></>; }`,
      [1],
    ],
    [
      'a value handed in is kept whole when the rest of the id is added to it',
      `function Box({ spec }) { return <select id={spec.id} />; }
       function Form({ a, b }) { return <><label htmlFor={a || b.id}>Kind</label><Box spec={a || b} /></>; }`,
      [1],
    ],
    [
      'a label four components up is too far to follow',
      `function Box() { return <Input id="files" />; }
       function One() { return <Box />; }
       function Two() { return <One />; }
       function Three() { return <Two />; }
       function Form() { return <><label htmlFor="files">Files</label><Three /></>; }`,
      [1],
    ],
    [
      'a component that draws itself',
      'function Tree({ id }) { return <div><Input id={id} /><Tree id={id} /></div>; }',
      [1],
    ],
    [
      'two boxes in one label under two unrelated conditions',
      `const A = ({ a, b }) => <label>Kind
         {a ? <Textarea /> : null}
         {b ? <Input /> : null}
       </label>;`,
      [3],
    ],
  ];

  it('reads a label from the part of the file it is in, and a wrapper from its own body', () => {
    for (const [why, code, lines] of [...WAS_LOOSE, ...NOT_FOLLOWED]) {
      expect(unnamedInputs(code), why).toEqual(lines);
    }
    for (const [why, code] of [...WAS_STRICT, ...STILL_NAMED]) {
      expect(unnamedInputs(code), why).toEqual([]);
    }
  });
});
