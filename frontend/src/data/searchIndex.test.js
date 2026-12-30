import { describe, expect, it } from 'vitest';
import { STATIC_SEARCH_ITEMS, SEARCH_CATEGORIES, filterSearchItems } from './searchIndex';
import { availableLabs, providersWithLabs } from './labs/catalogue';
import { availableAddons } from './addons/catalogue';
import { certifications as azureCertifications } from './azure/certifications';
import { deriveStatus } from '../lib/certStatus';

describe('searchIndex', () => {
  it('contains entries across all major categories including Hubs & Sections', () => {
    const categories = new Set(STATIC_SEARCH_ITEMS.map((item) => item.category));
    expect(categories).toContain(SEARCH_CATEGORIES.PROVIDERS);
    expect(categories).toContain(SEARCH_CATEGORIES.SECTIONS);
    expect(categories).toContain(SEARCH_CATEGORIES.BLUEPRINTS);
    expect(categories).toContain(SEARCH_CATEGORIES.TOOLS);
    expect(categories).toContain(SEARCH_CATEGORIES.LABS);
    expect(categories).toContain(SEARCH_CATEGORIES.CERTS);
  });

  it('includes all 9 providers', () => {
    const providers = STATIC_SEARCH_ITEMS.filter(
      (item) => item.category === SEARCH_CATEGORIES.PROVIDERS
    );
    expect(providers.map((p) => p.title)).toEqual([
      'Azure',
      'AWS',
      'Google Cloud (GCP)',
      'VMware',
      'GitHub',
      'FinOps',
      'Terraform',
      'Docker',
      'Ansible',
    ]);
  });

  it('indexes every available browser lab and AddOn tool from the catalogues', () => {
    for (const lab of availableLabs) {
      expect(
        STATIC_SEARCH_ITEMS.some((item) => item.id === `lab-catalogue-${lab.id}`),
        `missing search index entry for lab ${lab.id}`
      ).toBe(true);
    }

    for (const addon of availableAddons) {
      expect(
        STATIC_SEARCH_ITEMS.some((item) => item.id === `addon-${addon.id}`),
        `missing search index entry for addon ${addon.id}`
      ).toBe(true);
    }
  });

  it('indexes provider sections, tools, and Azure certifications', () => {
    expect(filterSearchItems('ansible tools').some((r) => r.path === '/ansible/tools')).toBe(true);
    expect(filterSearchItems('migration hub').some((r) => r.path === '/tools/migration')).toBe(
      true
    );
    expect(
      filterSearchItems('network assessment').some((r) => r.path === '/tools/network-assessment')
    ).toBe(true);
    expect(filterSearchItems('az-900').some((r) => r.path === '/azure/education/az-900')).toBe(
      true
    );
  });

  it('finds the Tools page', () => {
    expect(filterSearchItems('all tools').some((r) => r.path === '/tools')).toBe(true);
  });

  it('does not offer a page that only says Coming Soon as a tool', () => {
    const paths = STATIC_SEARCH_ITEMS.map((item) => item.path);
    expect(paths).not.toContain('/tools/resources');
    expect(paths).not.toContain('/tools/decisions');
  });

  it('lists an Azure exam until the day it retires, whatever status is stored ahead of it', () => {
    // A row can be stored `retired` before its last exam day (#1737); search
    // follows the status the badge shows today. az-104 and az-305 have
    // hand-written entries of their own, so they are not checked here.
    const paths = new Set(STATIC_SEARCH_ITEMS.map((item) => item.path));
    for (const cert of azureCertifications) {
      if (cert.slug === 'az-104' || cert.slug === 'az-305') continue;
      const listed = paths.has(`/azure/education/${cert.slug}`);
      expect(listed, cert.code).toBe(deriveStatus(cert) !== 'retired');
    }
  });

  it('names the version of FOCUS that each FinOps page is about', () => {
    const finopsBlueprint = STATIC_SEARCH_ITEMS.find(
      (item) => item.id === 'blueprint-finops-optimization'
    );
    expect(finopsBlueprint).toBeDefined();
    // The version all three clouds export today, as the design itself says.
    expect(finopsBlueprint.subtitle).toContain('FOCUS 1.2');
    expect(finopsBlueprint.badge).toBe('FOCUS 1.2');

    const finopsCert = STATIC_SEARCH_ITEMS.find((item) => item.id === 'cert-finops-focp');
    expect(finopsCert).toBeDefined();
    expect(finopsCert.title).toContain('FOCUS 1.4');
    expect(finopsCert.badge).toBe('FOCUS 1.4');

    const finopsFofa = STATIC_SEARCH_ITEMS.find((item) => item.id === 'cert-finops-fofa');
    expect(finopsFofa).toBeDefined();
    expect(finopsFofa.title).toContain('FOCUS 1.4');
    expect(finopsFofa.badge).toBe('FOCUS 1.4');

    const finopsValidator = STATIC_SEARCH_ITEMS.find(
      (item) => item.id === 'tool-finops-focus-validator'
    );
    expect(finopsValidator).toBeDefined();
    expect(finopsValidator.subtitle).toContain('FOCUS 1.4');
    expect(finopsValidator.badge).toBe('FOCUS 1.4');
  });

  it('returns all items when query is empty', () => {
    expect(filterSearchItems('')).toEqual(STATIC_SEARCH_ITEMS);
    expect(filterSearchItems('   ')).toEqual(STATIC_SEARCH_ITEMS);
  });

  it('filters by query and prioritizes exact/prefix title matches', () => {
    const results = filterSearchItems('azure');
    expect(results.length).toBeGreaterThan(0);
    // Azure provider or Azure items should be at top
    expect(results[0].title).toMatch(/Azure/i);
  });

  it('matches FOCUS 1.4 query specifically', () => {
    const results = filterSearchItems('focus 1.4');
    expect(results.length).toBeGreaterThan(0);
    expect(results.some((r) => r.badge === 'FOCUS 1.4')).toBe(true);
  });

  it('handles multi-term queries across title and keywords', () => {
    const results = filterSearchItems('terraform validate');
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].id).toBe('lab-terraform-validate');
  });

  it('describes the labs by what they do: a validate and a syntax check, no lint and no plan', () => {
    const byId = (id) => STATIC_SEARCH_ITEMS.find((item) => item.id === id);
    const terraform = byId('lab-terraform-validate');
    const ansible = byId('lab-ansible-syntax');
    expect(terraform.title).toBe('Terraform Lab: Validate');
    expect(ansible.title).toBe('Ansible Lab: Playbook Syntax Check');
    for (const item of [terraform, ansible]) {
      const words = [item.title, item.subtitle, ...item.keywords].join(' ');
      expect(words, item.id).not.toMatch(/lint|\bplan\b/i);
    }
  });

  it('names on the labs hub entry only the providers that list a lab, and offers no labs page without one', () => {
    const hub = STATIC_SEARCH_ITEMS.find((item) => item.id === 'lab-browser-labs-hub');
    expect(hub.subtitle).toBe('Hands-on labs in the browser for Azure, Terraform and Ansible');
    expect(hub.subtitle).not.toMatch(/Docker|AWS|Google|VMware/);
    const labsPages = STATIC_SEARCH_ITEMS.filter((item) => /^section-.+-labs$/.test(item.id));
    expect(labsPages.map((item) => item.path).sort()).toEqual(
      providersWithLabs()
        .map((provider) => `/${provider}/education/labs`)
        .sort()
    );
  });

  it('returns empty array when no item matches', () => {
    expect(filterSearchItems('nonexistentxyz123456789')).toEqual([]);
  });
});
