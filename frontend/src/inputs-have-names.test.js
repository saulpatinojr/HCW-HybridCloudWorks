/**
 * Every shared text box (`<Input>`) under src has a spoken name (#1958).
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
 *   `htmlFor={id}` (the `<Field id="x" label="…">` pattern).
 *
 * A `type="hidden"` box is never shown or read, so it needs no name.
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

/** Every `<Input>` in one file's text that has no name, as `line` numbers. */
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

  const labelTargets = new Set();
  const inputs = [];
  (function walk(node, ancestors) {
    if (!node || typeof node.type !== 'string') return;
    if (node.type === 'JSXAttribute' && node.name.name === 'htmlFor') {
      labelTargets.add(written(node.value));
    }
    let next = ancestors;
    if (node.type === 'JSXElement') {
      if (elementName(node) === 'Input') inputs.push({ node, ancestors });
      next = [...ancestors, node];
    }
    for (const key of Object.keys(node)) {
      if (key === 'parent') continue;
      const child = node[key];
      if (Array.isArray(child)) child.forEach((c) => walk(c, next));
      else if (child && typeof child.type === 'string') walk(child, next);
    }
  })(ast, []);

  // A wrapper declared here that ties its own `id` prop to a label.
  const labelsItsId = (name) =>
    new RegExp(`function ${name}\\s*\\(\\s*\\{[^}]*\\bid\\b[\\s\\S]*?htmlFor=\\{id\\}`).test(text);

  const isNamed = ({ node, ancestors }) => {
    if (attribute(node, 'aria-label') || attribute(node, 'aria-labelledby')) return true;
    if (written(attribute(node, 'type')?.value) === '"hidden"') return true;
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

describe('the shared text box', () => {
  it('has a spoken name everywhere it is used under src', () => {
    const files = sourceFiles(SRC);
    expect(files.length).toBeGreaterThan(100);
    let checked = 0;
    const offenders = [];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      if (!text.includes('<Input')) continue;
      checked += 1;
      for (const line of unnamedInputs(text)) {
        offenders.push(`${relative(SRC, file).replace(/\\/g, '/')}:${line}`);
      }
    }
    expect(checked).toBeGreaterThan(50);
    expect(offenders).toEqual([]);
  });

  it('accepts each way of naming a box, and refuses a placeholder alone', () => {
    const named = [
      '<Input aria-label="Search" />',
      '<Input aria-labelledby="h" />',
      '<label>Search <Input /></label>',
      '<><Label htmlFor="s">Search</Label><Input id="s" /></>',
      '<><label htmlFor={id}>Search</label><Input id={id} /></>',
      '<Input type="hidden" name="token" />',
    ];
    for (const jsx of named) {
      expect(unnamedInputs(`const A = () => ${jsx};`), jsx).toEqual([]);
    }
    const wrapper = `function Field({ id, label, children }) {
      return <div><Label htmlFor={id}>{label}</Label>{children}</div>;
    }
    const A = () => <Field id="t" label="Title"><Input id="t" /></Field>;`;
    expect(unnamedInputs(wrapper)).toEqual([]);

    expect(unnamedInputs('const A = () => <Input placeholder="Keyword…" />;')).toEqual([1]);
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
