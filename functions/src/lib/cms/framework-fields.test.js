/**
 * A framework's optional `structure` in a save (framework-fields.js): how
 * the framework is organised. It is checked only when a save names it, on a
 * framework only, and it does not change the publish check.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ContentValidationError } from './content-field-checks.js';
import { validateTypedUpdates } from './content-typed-updates.js';
import { validateAndNormalizeUpdateContentItemUpdates } from './content-update-validation.js';
import { frameworkFieldProblem } from './framework-fields.js';
import * as shape from './framework-shape.js';
import { FRAMEWORK_STRUCTURE_FIELD, FRAMEWORK_STRUCTURES } from './framework-shape.js';
import { CONTRACTS, getMissingContractFields } from './publish-contracts.js';
import { PUBLIC_CONTENT_DETAIL_FIELDS } from '../public-read-rules.js';

const boardSave = JSON.parse(
  readFileSync(new URL('./__fixtures__/framework-board-save.json', import.meta.url), 'utf8')
);

const part = (over = {}) => ({ label: 'One', summary: 'One in a sentence.', ...over });
const parts = (...list) => ({ frameworkConcepts: list });

describe('how a framework is organised', () => {
  it('names six ways, and the field is `structure`', () => {
    expect(FRAMEWORK_STRUCTURE_FIELD).toBe('structure');
    expect([...FRAMEWORK_STRUCTURES]).toEqual([
      'pillars',
      'lifecycle',
      'domains',
      'layers',
      'perspectives',
      'maturity',
    ]);
  });

  it.each(FRAMEWORK_STRUCTURES)('accepts %s', (structure) => {
    expect(frameworkFieldProblem({ structure })).toBe('');
  });

  it('accepts a save that does not name it, and one that clears it', () => {
    expect(frameworkFieldProblem({})).toBe('');
    expect(frameworkFieldProblem()).toBe('');
    expect(frameworkFieldProblem({ structure: null })).toBe('');
  });

  it.each([['Pillars'], ['matrix'], [''], [7], [['pillars']], [{ kind: 'pillars' }]])(
    'refuses %j and says what is allowed',
    (structure) => {
      expect(frameworkFieldProblem({ structure })).toBe(
        'structure must be one of: pillars, lifecycle, domains, layers, perspectives, maturity'
      );
    }
  );
});

describe('a part of a framework', () => {
  it('is not checked here: parts save as they always did, whatever keys they carry', () => {
    expect(frameworkFieldProblem(parts(part(), part({ label: 'Two' })))).toBe('');
    expect(frameworkFieldProblem(parts('One', 'Two', 'Three'))).toBe('');
    expect(frameworkFieldProblem(parts(part({ kind: 'phase', parentId: 'gone', refId: 7 })))).toBe(
      ''
    );
  });

  it('has no list of kinds: none was added to the shape', () => {
    expect(shape).not.toHaveProperty('FRAMEWORK_PART_KINDS');
  });
});

describe('a save through the typed check', () => {
  it('refuses a bad value on a framework with the sentence above', async () => {
    await expect(validateTypedUpdates('framework', { structure: 'matrix' })).rejects.toThrow(
      ContentValidationError
    );
    await expect(validateTypedUpdates('Framework', { structure: 'matrix' })).rejects.toThrow(
      /structure must be one of/
    );
  });

  it('hands a framework’s good updates back as they were sent', async () => {
    const updates = { structure: 'lifecycle', ...parts(part()) };
    expect(await validateTypedUpdates('framework', updates)).toBe(updates);
  });

  it('leaves every other type alone, whatever it calls `structure`', async () => {
    const updates = { structure: 'matrix' };
    expect(await validateTypedUpdates('blog', updates)).toBe(updates);
    expect(await validateTypedUpdates('architecture', updates)).toBe(updates);
    expect(await validateTypedUpdates(undefined, updates)).toBe(updates);
  });

  it('still refuses turning a framework into an interview', async () => {
    await expect(validateTypedUpdates('framework', { type: 'interview' })).rejects.toThrow(
      /interview is created through/
    );
  });
});

describe('`structure` beside the save, the publish check and the public list', () => {
  const stored = (updates) => ({
    id: 'framework-1',
    type: 'framework',
    publishTarget: 'framework',
    ...validateAndNormalizeUpdateContentItemUpdates(updates),
  });

  it('passes the save’s generic rules and is stored as sent', () => {
    const doc = stored({ ...boardSave, structure: 'domains' });
    expect(doc.structure).toBe('domains');
    expect(doc.frameworkConcepts).toEqual(boardSave.frameworkConcepts);
    expect(frameworkFieldProblem(doc)).toBe('');
  });

  it('leaves the publish check exactly as strict: the check does not read it', () => {
    const without = stored(boardSave);
    const withThem = stored({ ...boardSave, structure: 'lifecycle' });
    expect(getMissingContractFields(withThem, CONTRACTS.framework)).toEqual(
      getMissingContractFields(without, CONTRACTS.framework)
    );
    // A structure does not stand in for the parts the check asks for.
    const thin = stored({ ...boardSave, structure: 'pillars', frameworkConcepts: [part()] });
    expect(getMissingContractFields(thin, CONTRACTS.framework)).toEqual([
      'at least 3 framework pillars',
    ]);
  });

  it('is on the public page’s field list, and no second way to store parts or scores was added', () => {
    expect(PUBLIC_CONTENT_DETAIL_FIELDS).toContain('structure');
    expect(PUBLIC_CONTENT_DETAIL_FIELDS).toContain('frameworkConcepts');
    for (const name of ['parts', 'maturity', 'relations']) {
      expect(PUBLIC_CONTENT_DETAIL_FIELDS).not.toContain(name);
    }
  });
});
