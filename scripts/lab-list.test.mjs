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
    `    id: '${id}',`,
    `    workspaceName: '${fields.workspaceName ?? `lab-${id}`}',`,
    `    workspaceTitle: '${fields.workspaceTitle ?? `Title of ${id}`}',`,
    `    workspaceSource: '${fields.workspaceSource ?? ''}',`,
    "    title: 'What a page prints',",
    `    status: '${fields.status ?? 'available'}',`,
  ].join('\n');

const CATALOGUE = [row('one', { status: 'coming' }), row('two', { workspaceSource: 'lab-host/ansible' }), row('three')].join('\n');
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

  it.each([
    ['workspaceTitle', 'A "quoted" title'],
    ['workspaceTitle', 'Costs ${x}'],
    ['workspaceSource', '../outside'],
    ['workspaceName', 'Lab_One'],
  ])('stops when %s holds text that cannot be written as it is: %s', (field, value) => {
    expect(() => catalogueRows(row('one', { [field]: value }))).toThrow(`the row "one" has a ${field} the lab list cannot write`);
  });
});

describe('what is written', () => {
  it('lists the available labs first, then the rest, each in the catalogue’s order', () => {
    expect(listedOrder(LIST).map((lab) => lab.id)).toEqual(['two', 'three', 'one']);
  });

  it('gives a new lab the catalogue’s workspace name for visitors, and keeps the five older names', () => {
    expect(LIST.map((lab) => lab.visitorWorkspaceName)).toEqual(['lab-one', 'lab-two', 'lab-three']);
    const [older] = labList(catalogueRows(row('aws-transit-gateway-walkthrough', { workspaceName: 'lab-aws-tgw' })));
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

  it('stops, naming the file and the marker, when a marker line is gone', () => {
    expect(() => replaceRegion('# BEGIN GENERATED x: note\nold\n', { file: 'some/file.tf', comment: '#', name: 'x', body: 'new' })).toThrow(
      'some/file.tf: the two marker lines "# BEGIN GENERATED x" and "# END GENERATED x" are not both there'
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
