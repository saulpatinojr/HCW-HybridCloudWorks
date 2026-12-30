/**
 * A framework's optional fields in a save (framework-fields.js): how it is
 * organised (`structure`) and, on a part, what it is, which part it sits
 * under and which vendor pillar it is. Each is checked only when a save
 * names it, on a framework only, and none of them changes the publish check.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ContentValidationError } from './content-field-checks.js';
import { validateTypedUpdates } from './content-typed-updates.js';
import { validateAndNormalizeUpdateContentItemUpdates } from './content-update-validation.js';
import { frameworkFieldProblem } from './framework-fields.js';
import {
  FRAMEWORK_PART_KINDS,
  FRAMEWORK_STRUCTURE_FIELD,
  FRAMEWORK_STRUCTURES,
} from './framework-shape.js';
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

describe('the optional keys of a part', () => {
  it('accepts parts that carry none of them, in either stored shape', () => {
    expect(frameworkFieldProblem(parts(part(), part({ label: 'Two' })))).toBe('');
    expect(frameworkFieldProblem(parts('One', 'Two', 'Three'))).toBe('');
    expect(frameworkFieldProblem({ frameworkConcepts: 'One\nTwo' })).toBe('');
    expect(frameworkFieldProblem(parts(null, 7, part()))).toBe('');
  });

  it.each(FRAMEWORK_PART_KINDS)('accepts the kind %s', (kind) => {
    expect(frameworkFieldProblem(parts(part({ kind })))).toBe('');
  });

  it('refuses a kind it does not know, and says which part', () => {
    expect(frameworkFieldProblem(parts(part(), part({ kind: 'phase' })))).toBe(
      'part 2: kind must be one of: pillar, domain, capability, principle, stage, level'
    );
  });

  it('treats an empty kind, parent or reference as not set', () => {
    expect(frameworkFieldProblem(parts(part({ kind: '', parentId: '', refId: null })))).toBe('');
  });

  it('accepts a part under one other part of the same list', () => {
    const list = parts(
      part({ id: 'domain-a', kind: 'domain' }),
      part({ id: 'cap-1', kind: 'capability', parentId: 'domain-a' })
    );
    expect(frameworkFieldProblem(list)).toBe('');
  });

  it('refuses a parent that is not there, is the part itself, or names two parts', () => {
    expect(frameworkFieldProblem(parts(part({ id: 'a' }), part({ id: 'b', parentId: 'c' })))).toBe(
      'part 2: parentId must be the id of one other part of this framework'
    );
    expect(frameworkFieldProblem(parts(part({ id: 'a', parentId: 'a' })))).toBe(
      "part 1: parentId cannot be the part's own id"
    );
    expect(
      frameworkFieldProblem(
        parts(part({ id: 'a' }), part({ id: 'a' }), part({ id: 'b', parentId: 'a' }))
      )
    ).toBe('part 3: parentId must be the id of one other part of this framework');
  });

  it('checks the shape of a vendor pillar reference, not whether the vendor has it', () => {
    expect(frameworkFieldProblem(parts(part({ refId: 'costOptimization' })))).toBe('');
    for (const refId of ['cost optimization', '1st', 7, ['security'], 'x'.repeat(61)]) {
      expect(frameworkFieldProblem(parts(part({ refId })))).toBe(
        'part 1: refId must be the id of a vendor pillar, such as costOptimization'
      );
    }
  });

  it('looks only at the field the board writes, so an older list saves as it always did', () => {
    expect(frameworkFieldProblem({ frameworkNodes: [part({ kind: 'phase' })] })).toBe('');
    expect(frameworkFieldProblem({ keyPillars: [part({ parentId: 'gone' })] })).toBe('');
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
    const updates = { structure: 'lifecycle', ...parts(part({ kind: 'stage' })) };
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

describe('the new fields beside the save, the publish check and the public list', () => {
  const stored = (updates) => ({
    id: 'framework-1',
    type: 'framework',
    publishTarget: 'framework',
    ...validateAndNormalizeUpdateContentItemUpdates(updates),
  });

  it('pass the save’s generic rules and are stored as sent', () => {
    const sent = {
      ...boardSave,
      structure: 'domains',
      frameworkConcepts: [
        part({ id: 'a', kind: 'domain', label: 'A' }),
        part({ id: 'b', kind: 'capability', parentId: 'a', label: 'B' }),
        part({ id: 'c', kind: 'pillar', refId: 'security', label: 'C' }),
      ],
    };
    const doc = stored(sent);
    expect(doc.structure).toBe('domains');
    expect(doc.frameworkConcepts).toEqual(sent.frameworkConcepts);
    expect(frameworkFieldProblem(doc)).toBe('');
  });

  it('leave the publish check exactly as strict: it reads neither', () => {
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

  it('are on the public page’s field list: `structure` by name, a part’s keys with the part', () => {
    expect(PUBLIC_CONTENT_DETAIL_FIELDS).toContain('structure');
    expect(PUBLIC_CONTENT_DETAIL_FIELDS).toContain('frameworkConcepts');
    // No second way to store the same thing was added.
    for (const name of ['parts', 'maturity', 'relations']) {
      expect(PUBLIC_CONTENT_DETAIL_FIELDS).not.toContain(name);
    }
  });
});
