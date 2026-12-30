/**
 * The server's short list of built-in designs and labs
 * (functions/src/lib/cms/built-in-records.js) is held to this build's own
 * data. A design or a lab that is added, renamed or moved without running
 * `node scripts/write-built-in-records.mjs` fails here.
 */
import { describe, expect, it } from 'vitest';
import {
  BUILT_IN_DESIGNS,
  BUILT_IN_LABS,
} from '../../../functions/src/lib/cms/built-in-records.js';
import { BLUEPRINTS_BY_PROVIDER } from '@/data/blueprintCatalogue';
import { availableLabs, labs } from '@/data/labs/catalogue';
import {
  builtInDesigns,
  builtInLabs,
  builtInRecordsFileText,
  designRecordId,
} from './builtInRecordIndex';

const HOW_TO_FIX =
  'functions/src/lib/cms/built-in-records.js is out of date. In frontend/, run: node scripts/write-built-in-records.mjs';

describe('the server’s list of built-in designs', () => {
  it('is this build’s designs: the same ids, titles, providers and paths, in the same order', () => {
    expect([...BUILT_IN_DESIGNS], HOW_TO_FIX).toEqual(builtInDesigns());
  });

  it('has one entry for every design each provider’s page draws', () => {
    const count = Object.values(BLUEPRINTS_BY_PROVIDER).reduce((sum, list) => sum + list.length, 0);
    expect(builtInDesigns()).toHaveLength(count);
    const ids = builtInDesigns().map((design) => design.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('names a design by its provider and slug, and its page under that provider', () => {
    for (const design of builtInDesigns()) {
      const slug = design.id.slice(design.provider.length + 1);
      expect(design.id).toBe(designRecordId(design.provider, slug));
      expect(design.path).toBe(`/${design.provider}/architecture-designs/${slug}`);
      expect(design.title.trim(), design.id).not.toBe('');
    }
  });
});

describe('the server’s list of labs', () => {
  it('is the lab catalogue: the same ids, titles, providers, status and paths, in the same order', () => {
    expect(
      BUILT_IN_LABS.map((lab) => ({ ...lab, providers: [...lab.providers] })),
      HOW_TO_FIX
    ).toEqual(builtInLabs());
  });

  it('lists every lab, and marks as open exactly the labs the public pages list', () => {
    expect(builtInLabs().map((lab) => lab.id)).toEqual(labs.map((lab) => lab.id));
    const open = builtInLabs().filter((lab) => lab.status === 'available');
    expect(open.map((lab) => lab.id)).toEqual(availableLabs.map((lab) => lab.id));
  });

  it('gives each lab its page under the first provider it is listed under', () => {
    for (const lab of builtInLabs()) {
      expect(lab.path).toBe(`/${lab.providers[0]}/education/labs/${lab.id}`);
    }
  });
});

describe('the file the script writes', () => {
  it('says it is written by a script, and carries both lists', () => {
    const file = builtInRecordsFileText();
    expect(file).toContain('WRITTEN BY A SCRIPT');
    expect(file).toContain('export const BUILT_IN_DESIGNS = Object.freeze([');
    expect(file).toContain('export const BUILT_IN_LABS = Object.freeze([');
    expect(file.endsWith(']);\n')).toBe(true);
  });
});
