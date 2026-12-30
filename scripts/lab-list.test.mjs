/**
 * The parts of scripts/lib/lab-list.mjs, each on text made up here, and the
 * command itself. Whether the checked-in lists are what the catalogue gives
 * is checked in scripts/lab-dry-run.test.mjs, which reads the real files.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  LEGACY_VISITOR_NAMES,
  TARGETS,
  catalogueRows,
  labList,
  listedOrder,
  replaceRegion,
  written,
} from './lib/lab-list.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const row = (id, fields = {}) =>
  [
    '  Object.freeze({',
    `    id: '${id}',`,
    `    workspaceName: '${fields.workspaceName ?? `lab-${id}`}',`,
    `    workspaceTitle: '${fields.workspaceTitle ?? `Title of ${id}`}',`,
    `    workspaceSource: '${fields.workspaceSource ?? ''}',`,
    "    title: 'What a page prints',",
    `    status: '${fields.status ?? 'available'}',`,
    '  }),',
  ].join('\n');

/** A catalogue file with these rows in its `labs` list, and one more list after it that is not labs. */
const catalogueOf = (...rows) =>
  ['export const labs = Object.freeze([', ...rows, ']);', '', 'export const OTHER = Object.freeze([', "    id: 'not-a-lab',", ']);', ''].join('\n');

const CATALOGUE = catalogueOf(row('one', { status: 'coming' }), row('two', { workspaceSource: 'lab-host/ansible' }), row('three'));
const LIST = labList(catalogueRows(CATALOGUE));
const target = (file) => TARGETS.find((entry) => entry.file.endsWith(file));

describe('reading the catalogue', () => {
  it('reads every row in the catalogue’s order, with the four fields the lists need', () => {
    expect(catalogueRows(CATALOGUE)).toEqual([
      { id: 'one', workspaceName: 'lab-one', workspaceTitle: 'Title of one', workspaceSource: '', status: 'coming' },
      { id: 'two', workspaceName: 'lab-two', workspaceTitle: 'Title of two', workspaceSource: 'lab-host/ansible', status: 'available' },
      { id: 'three', workspaceName: 'lab-three', workspaceTitle: 'Title of three', workspaceSource: '', status: 'available' },
    ]);
  });

  it('stops, naming the row and the field, when a row has no line it can read', () => {
    const missing = CATALOGUE.replace("    workspaceTitle: 'Title of two',\n", '');
    expect(() => catalogueRows(missing)).toThrow('the row "two" has no workspaceTitle');
  });

  it('stops when a row’s id line is written a way it cannot read, and does not write the lists without that row', () => {
    const odd = CATALOGUE.replace("    id: 'two',", '    id: "two",');
    expect(odd).not.toBe(CATALOGUE);
    expect(() => catalogueRows(odd)).toThrow("the labs list opens 3 rows and 2 of them have an id: '...' line the lab list can read");
    expect(() => catalogueRows("export const somethingElse = [];\n")).toThrow('no "export const labs = Object.freeze([" list');
  });

  it.each([
    ['workspaceTitle', 'A "quoted" title'],
    ['workspaceTitle', 'Costs ${x}'],
    ['workspaceSource', '../outside'],
    ['workspaceName', 'Lab_One'],
  ])('stops when %s holds text that cannot be written as it is: %s', (field, value) => {
    expect(() => catalogueRows(catalogueOf(row('one', { [field]: value })))).toThrow(`the row "one" has a ${field} the lab list cannot write`);
  });
});

describe('what is written', () => {
  it('lists the available labs first, then the rest, each in the catalogue’s order', () => {
    expect(listedOrder(LIST).map((lab) => lab.id)).toEqual(['two', 'three', 'one']);
  });

  it('gives a new lab the catalogue’s workspace name for visitors, and keeps the five older names', () => {
    expect(LIST.map((lab) => lab.visitorWorkspaceName)).toEqual(['lab-one', 'lab-two', 'lab-three']);
    const [older] = labList(catalogueRows(catalogueOf(row('aws-transit-gateway-walkthrough', { workspaceName: 'lab-aws-tgw' }))));
    expect(older.visitorWorkspaceName).toBe(LEGACY_VISITOR_NAMES['aws-transit-gateway-walkthrough']);
    expect(Object.keys(LEGACY_VISITOR_NAMES)).toHaveLength(5);
  });

  it('writes the template’s map, option list and id pattern between their marker lines, and nothing else', () => {
    const before = [
      'locals {',
      '  labs = {',
      '    # BEGIN GENERATED lab-map: note',
      '    "old" = {}',
      '    # END GENERATED lab-map',
      '  }',
      '}',
      'data "coder_parameter" "lab" {',
      '  # BEGIN GENERATED lab-options: note',
      '  # END GENERATED lab-options',
      '  validation {',
      '    # BEGIN GENERATED lab-validation: note',
      '    # END GENERATED lab-validation',
      '  }',
      '}',
      '',
    ].join('\n');
    expect(written(target('main.tf'), before, LIST.slice(0, 2))).toBe(
      [
        'locals {',
        '  labs = {',
        '    # BEGIN GENERATED lab-map: note',
        '    "two" = {',
        '      title  = "Title of two"',
        '      source = "lab-host/ansible"',
        '    }',
        '    "one" = {',
        '      title  = "Title of one"',
        '      source = ""',
        '    }',
        '    # END GENERATED lab-map',
        '  }',
        '}',
        'data "coder_parameter" "lab" {',
        '  # BEGIN GENERATED lab-options: note',
        '  option {',
        '    name  = "Title of two"',
        '    value = "two"',
        '  }',
        '  option {',
        '    name  = "Title of one"',
        '    value = "one"',
        '  }',
        '  # END GENERATED lab-options',
        '  validation {',
        '    # BEGIN GENERATED lab-validation: note',
        '    regex = "^(two|one)$"',
        '    error = "lab must be one of the catalogue ids: two, one."',
        '    # END GENERATED lab-validation',
        '  }',
        '}',
        '',
      ].join('\n')
    );
  });

  it('writes a workspace map for the launcher and one for the server', () => {
    const before = 'export const MAP = Object.freeze({\n  // BEGIN GENERATED lab-workspaces: note\n  // END GENERATED lab-workspaces\n});\n';
    const after = "export const MAP = Object.freeze({\n  // BEGIN GENERATED lab-workspaces: note\n  'two': 'lab-two',\n  'three': 'lab-three',\n  'one': 'lab-one',\n  // END GENERATED lab-workspaces\n});\n";
    expect(written(target('launcher-config.js'), before, LIST)).toBe(after);
    expect(written(target('visitor-model.js'), before, LIST)).toBe(after);
  });

  it('writing twice changes nothing the second time', () => {
    const before = '# BEGIN GENERATED x: note\nold\n# END GENERATED x\n';
    const once = replaceRegion(before, { file: 'f', comment: '#', name: 'x', body: 'new' });
    expect(once).toBe('# BEGIN GENERATED x: note\nnew\n# END GENERATED x\n');
    expect(replaceRegion(once, { file: 'f', comment: '#', name: 'x', body: 'new' })).toBe(once);
  });

  it.each([
    ['the END line is gone', '# BEGIN GENERATED x: note\nold\n', 'found 1 and 0'],
    ['the BEGIN line is gone', 'old\n# END GENERATED x\n', 'found 0 and 1'],
    ['there are two BEGIN lines', '# BEGIN GENERATED x: a\n# BEGIN GENERATED x: b\nold\n# END GENERATED x\n', 'found 2 and 1'],
    ['there are two pairs', '# BEGIN GENERATED x: a\none\n# END GENERATED x\n# BEGIN GENERATED x: b\ntwo\n# END GENERATED x\n', 'found 2 and 2'],
    ['the END line comes first', '# END GENERATED x\nold\n# BEGIN GENERATED x: a\n', 'found 1 and 1'],
  ])('stops, naming the file and the marker, when %s', (_name, text, found) => {
    expect(() => replaceRegion(text, { file: 'some/file.tf', comment: '#', name: 'x', body: 'new' })).toThrow(
      `some/file.tf: needs exactly one "# BEGIN GENERATED x" line and, after it, one "# END GENERATED x" line; ${found}`
    );
  });

  it('does not take a marker of a longer name for its own', () => {
    const text = '# BEGIN GENERATED x-more: a\nkept\n# END GENERATED x-more\n# BEGIN GENERATED x: b\nold\n# END GENERATED x\n';
    expect(replaceRegion(text, { file: 'f', comment: '#', name: 'x', body: 'new' })).toBe(
      '# BEGIN GENERATED x-more: a\nkept\n# END GENERATED x-more\n# BEGIN GENERATED x: b\nnew\n# END GENERATED x\n'
    );
  });
});

describe('the command', () => {
  it('`node scripts/generate-lab-list.mjs --check` finds nothing to write in this checkout', () => {
    const run = spawnSync(process.execPath, ['scripts/generate-lab-list.mjs', '--check'], { cwd: repoRoot, encoding: 'utf8' });
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('The lab lists already match the catalogue.');
  });
});
