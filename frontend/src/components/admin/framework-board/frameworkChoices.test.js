/**
 * The providers a framework may be filed under, and the ways it may be
 * organised (frameworkChoices.js). The provider list is read from the one
 * provider list and cut down to the providers with a Frameworks page; this
 * holds that to the router's own table, so the board never offers a provider
 * whose framework would have no page.
 */
import { describe, expect, it } from 'vitest';
import appSource from '@/App.jsx?raw';
import { PROVIDER_OPTIONS } from '@/config/admin';
import { FRAMEWORK_STRUCTURES } from '@/lib/frameworkShape';
import { PROVIDER_IDS } from '@/lib/providerRegistry';
import {
  FRAMEWORK_PROVIDER_OPTIONS,
  FRAMEWORK_STRUCTURE_OPTIONS,
  frameworkProviderOptions,
  hasFrameworksPage,
  storedFrameworkProvider,
} from './frameworkChoices';

/** The provider ids the router serves a Frameworks page for, from App.jsx's own table. */
function routedFrameworkProviders() {
  const table = /const FRAMEWORK_PAGES = \{([^}]*)\};/.exec(appSource)?.[1] ?? '';
  return [...table.matchAll(/^\s*([a-z]+):/gm)].map((match) => match[1]);
}

describe('the providers a framework may be filed under', () => {
  it('are the ones the router serves a Frameworks page for', () => {
    const routed = routedFrameworkProviders();
    expect(routed.length).toBeGreaterThan(0);
    expect(FRAMEWORK_PROVIDER_OPTIONS.map((option) => option.value.toLowerCase()).sort()).toEqual(
      [...routed].sort()
    );
    for (const id of PROVIDER_IDS) expect(hasFrameworksPage(id), id).toBe(routed.includes(id));
  });

  it('come from the one provider list, in its order and with its names', () => {
    const offered = PROVIDER_OPTIONS.filter((option) =>
      FRAMEWORK_PROVIDER_OPTIONS.includes(option)
    );
    expect(FRAMEWORK_PROVIDER_OPTIONS).toEqual(offered);
    expect(FRAMEWORK_PROVIDER_OPTIONS.length).toBeGreaterThan(4);
    // More than the four the board used to offer: VMware has a Frameworks page too.
    expect(FRAMEWORK_PROVIDER_OPTIONS.map((option) => option.value)).toContain('Vmware');
  });

  it('holds a record’s provider in the spelling the server stores, however it was typed', () => {
    expect(storedFrameworkProvider('AWS')).toBe('Aws');
    expect(storedFrameworkProvider('aws')).toBe('Aws');
    expect(storedFrameworkProvider('GCP')).toBe('Gcp');
    expect(storedFrameworkProvider('Google Cloud')).toBe('Gcp');
    expect(storedFrameworkProvider('FinOps')).toBe('Finops');
    expect(storedFrameworkProvider('Azure')).toBe('Azure');
  });

  it('chooses no provider for a record that names none', () => {
    for (const none of [undefined, null, '', '   ']) expect(storedFrameworkProvider(none)).toBe('');
  });

  it('shows a stored provider that is not on the list, and does not swap it for another', () => {
    expect(storedFrameworkProvider('Example Cloud')).toBe('Example Cloud');
    const options = frameworkProviderOptions('Example Cloud');
    expect(options.at(-1)).toEqual({ value: 'Example Cloud', label: 'Example Cloud' });
    expect(options).toHaveLength(FRAMEWORK_PROVIDER_OPTIONS.length + 1);
    // A provider the site knows but that has no Frameworks page is shown too.
    expect(frameworkProviderOptions('Github').at(-1).value).toBe('Github');
    expect(frameworkProviderOptions('Azure')).toBe(FRAMEWORK_PROVIDER_OPTIONS);
    expect(frameworkProviderOptions('')).toBe(FRAMEWORK_PROVIDER_OPTIONS);
  });
});

describe('the ways a framework may be organised', () => {
  it('are the server’s list, each with a name', () => {
    expect(FRAMEWORK_STRUCTURE_OPTIONS.map((option) => option.value)).toEqual([
      ...FRAMEWORK_STRUCTURES,
    ]);
    expect(FRAMEWORK_STRUCTURE_OPTIONS.map((option) => option.label)).toEqual([
      'Pillars',
      'Lifecycle',
      'Domains',
      'Layers',
      'Perspectives',
      'Maturity',
    ]);
  });
});
