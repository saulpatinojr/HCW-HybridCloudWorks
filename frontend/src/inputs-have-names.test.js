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
 * - a `<label>` or `<Label>` wrapped around it;
 * - an `id` that a `htmlFor` in the same file points at, written the same way
 *   (`id="x"` with `htmlFor="x"`, or `id={titleId}` with `htmlFor={titleId}`);
 * - an `id` shared with a wrapper declared in the same file that renders
 *   `htmlFor={id}` (the `<Field id="x" label="…">` pattern), or that passes
 *   its `id` on to the shared admin field (`<AdminField id={id} …>`, which
 *   renders the label), or shared with an `<AdminField id="x">` itself.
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

  const labelTargets = new Set();
  const inputs = [];
  (function walk(node, ancestors) {
    if (!node || typeof node.type !== 'string') return;
    if (node.type === 'JSXAttribute' && node.name.name === 'htmlFor') {
      labelTargets.add(written(node.value));
    }
    let next = ancestors;
    if (node.type === 'JSXElement') {
      // The shared admin field renders `<Label htmlFor={id}>` from its own
      // `id`, so an id written on it is a label target like a `htmlFor`.
      if (elementName(node) === 'AdminField') {
        const own = written(attribute(node, 'id')?.value);
        if (own) labelTargets.add(own);
      }
      if (CONTROLS.has(elementName(node))) inputs.push({ node, ancestors });
      next = [...ancestors, node];
    }
    for (const key of Object.keys(node)) {
      if (key === 'parent') continue;
      const child = node[key];
      if (Array.isArray(child)) child.forEach((c) => walk(c, next));
      else if (child && typeof child.type === 'string') walk(child, next);
    }
  })(ast, []);

  // A wrapper declared here that ties its own `id` prop to a label: it renders
  // the label itself, or passes the id to the shared admin field, which does.
  // The shared field (components/admin/shared/AdminField.jsx) is one by name.
  const labelsItsId = (name) =>
    name === 'AdminField' ||
    new RegExp(
      `function ${name}\\s*\\(\\s*\\{[^}]*\\bid\\b[\\s\\S]*?(htmlFor=\\{id\\}|<AdminField\\b[^>]*?\\bid=\\{id\\})`
    ).test(text);

  // A button-like input named by its own attribute (see NAME_SOURCE_BY_TYPE).
  const namedByOwnAttribute = (node, type) => {
    if (!NAME_SOURCE_BY_TYPE.has(type)) return false;
    const { attribute: name, optional } = NAME_SOURCE_BY_TYPE.get(type);
    if (!attribute(node, name)) return optional;
    return hasText(node, name);
  };

  const isNamed = ({ node, ancestors }) => {
    if (hasText(node, 'aria-label') || hasText(node, 'aria-labelledby')) return true;
    const type = written(attribute(node, 'type')?.value);
    if (type === '"hidden"') return true;
    if (elementName(node) === 'input' && namedByOwnAttribute(node, type)) return true;
    const className = attribute(node, 'className')?.value;
    if (className?.type === 'Literal' && ALWAYS_HIDDEN(className.value)) return true;
    if (
      written(attribute(node, 'aria-hidden')?.value) === '"true"' &&
      written(attribute(node, 'tabIndex')?.value) === '-1'
    ) {
      return true;
    }
    if (ancestors.some((a) => ['label', 'Label'].includes(elementName(a)))) return true;
    const id = written(attribute(node, 'id')?.value);
    if (!id) return false;
    if (labelTargets.has(id)) return true;
    return ancestors.some(
      (a) => written(attribute(a, 'id')?.value) === id && labelsItsId(elementName(a))
    );
  };

  return inputs.filter((input) => !isNamed(input)).map(({ node }) => node.loc.start.line);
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
});
