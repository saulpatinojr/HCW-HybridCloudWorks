import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { architecturesByProvider } from './architectures';
import {
  buildDiagramPrompt,
  DESIGNER_PACKS,
  designSource,
  DIAGRAM_JOBS,
  packFor,
} from './diagramPrompts';

const [wide, tall] = DIAGRAM_JOBS;
const designs = Object.entries(architecturesByProvider).flatMap(([provider, all]) =>
  Object.values(all).map((design) => ({ provider, design }))
);

describe('the diagram prompts', () => {
  it('name the pack and the cloud they are for', () => {
    for (const [provider, { cloud, pack }] of Object.entries(DESIGNER_PACKS)) {
      const prompt = buildDiagramPrompt({ job: wide, provider });
      expect(prompt).toContain(`Use the ${pack} and the official ${cloud} icons.`);
    }
  });

  it('number every rule, and say where the source goes when there is none', () => {
    for (const job of DIAGRAM_JOBS) {
      const prompt = buildDiagramPrompt({ job, provider: 'aws', source: '  ' });
      job.rules.forEach((rule, index) => expect(prompt).toContain(`\n${index + 1}. ${rule}`));
      expect(prompt).toMatch(/\[Paste the section of the article/);
    }
  });

  it('ask for numbered steps on the page of a design, and not in an article', () => {
    expect(wide.rules.join(' ')).toMatch(/step_1/);
    expect(tall.rules.join(' ')).not.toMatch(/step_1/);
  });

  it('show an example that is on the site', () => {
    const shown = DIAGRAM_JOBS.filter(({ example }) => example);
    expect(shown.length).toBeGreaterThan(0);
    for (const { example } of shown) {
      expect(existsSync(`public${example.src}`), example.src).toBe(true);
      expect(example.alt).not.toBe('');
    }
  });

  it('take the whole page of a design as their source, without its HTML', () => {
    const design = architecturesByProvider.azure['secure-2-tier-azure'];
    const source = designSource(design);
    expect(source).toContain(`Title:\n${design.title}`);
    design.howItWorks.forEach((step, index) => expect(source).toContain(`${index + 1}. ${step}`));
    design.keyServices.forEach(({ name, role }) => expect(source).toContain(`- ${name}: ${role}`));
    expect(source).not.toMatch(/<\/?[a-z]/);
    expect(buildDiagramPrompt({ job: wide, provider: 'azure', source })).toContain(source);
  });

  it('can be filled in from every design, each with a pack that exists', () => {
    expect(designs.length).toBe(25);
    for (const { provider, design } of designs) {
      expect(designSource(design), design.title).toMatch(/How it works:\n1\. /);
      expect(DESIGNER_PACKS[packFor(provider)]).toBeDefined();
    }
    expect(packFor('finops')).toBe('gcp');
  });

  it('leave out a section that a design does not have', () => {
    expect(designSource({ title: 'Only a title' })).toBe('Title:\nOnly a title');
  });
});
