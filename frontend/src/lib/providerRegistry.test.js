// @vitest-environment node
/**
 * The one provider list: nine providers, three groups, one order, and every
 * place that lists providers reading the same thing.
 */
import { describe, expect, it } from 'vitest';
import { VALID_PROVIDERS } from '@/context/ProviderContext';
import { PROVIDER_GUIDE, PROVIDER_TYPES } from '@/components/home/providerGuide';
import { PROVIDER_NAMES } from '@/components/labs/labsWords';
import { ALL_TIER_PROVIDERS, PROVIDER_TIERS } from '@/data/providerTiers';
import { CANONICAL_PROVIDERS } from '@/lib/providers';
import {
  PROVIDER_GROUPS,
  PROVIDER_IDS,
  PROVIDER_LABELS,
  PROVIDER_TILE_LABELS,
  PROVIDERS,
  PROVIDERS_BY_GROUP,
  providerLabel,
  providerPlace,
} from './providerRegistry';

describe('the provider registry', () => {
  it('holds each provider once, with a short name, a full name and a group', () => {
    expect(new Set(PROVIDER_IDS).size).toBe(PROVIDERS.length);
    const groups = PROVIDER_GROUPS.map((group) => group.id);
    for (const entry of PROVIDERS) {
      expect(entry.label, entry.id).toBeTruthy();
      expect(entry.name, entry.id).toBeTruthy();
      expect(groups, entry.id).toContain(entry.group);
    }
  });

  it('keeps the order and the groups of the home page’s provider strip', () => {
    expect(
      PROVIDERS_BY_GROUP.map((group) => [group.id, group.providers.map((entry) => entry.id)])
    ).toEqual([
      ['cloud', ['azure', 'aws', 'gcp', 'vmware']],
      ['framework', ['github', 'finops']],
      ['service', ['terraform', 'docker', 'ansible']],
    ]);
    expect(PROVIDER_IDS).toEqual(PROVIDERS_BY_GROUP.flatMap((g) => g.providers.map((p) => p.id)));
  });

  it('keeps the words three places show a provider under, as they were', () => {
    const differs = PROVIDERS.filter(
      (e) => e.tileLabel !== e.label || e.listLabel !== e.label || e.stripName !== e.name
    ).map((e) => [e.id, e.tileLabel, e.listLabel, e.stripName]);
    expect(differs).toEqual([
      ['gcp', 'GCP', 'Google Cloud (GCP)', 'Google Cloud'],
      ['terraform', 'Terraform', 'Terraform', 'Terraform'],
    ]);
  });

  it('names a provider, and answers the id itself for one it does not have', () => {
    expect(providerLabel('gcp')).toBe('Google Cloud');
    expect(providerLabel('not-a-provider')).toBe('not-a-provider');
    expect(providerLabel(undefined)).toBe('');
  });

  it('places a provider it does not have after every one it has', () => {
    expect(providerPlace(PROVIDER_IDS[0])).toBe(0);
    expect(providerPlace('not-a-provider')).toBe(PROVIDER_IDS.length);
  });
});

describe('every place that lists providers', () => {
  it('serves and recognises exactly the registry’s providers, in its order', () => {
    expect(VALID_PROVIDERS).toEqual(PROVIDER_IDS);
    expect(CANONICAL_PROVIDERS).toEqual(PROVIDER_IDS);
  });

  it('groups them the same way on the home page and in the search list', () => {
    const homeGroups = Object.fromEntries(PROVIDER_GUIDE.map((e) => [e.provider, e.type]));
    const searchGroups = Object.fromEntries(
      PROVIDER_TIERS.flatMap((tier) => tier.providers.map((p) => [p.id, tier.id]))
    );
    expect(searchGroups).toEqual(homeGroups);
    expect(Object.keys(PROVIDER_TYPES)).toEqual(PROVIDER_TIERS.map((tier) => tier.id));
  });

  it('orders and names them the same way', () => {
    expect(PROVIDER_GUIDE.map((entry) => entry.provider)).toEqual(PROVIDER_IDS);
    expect(ALL_TIER_PROVIDERS.map((entry) => entry.id)).toEqual(PROVIDER_IDS);
    expect(Object.fromEntries(PROVIDER_GUIDE.map((e) => [e.provider, e.label]))).toEqual(
      PROVIDER_TILE_LABELS
    );
    expect(ALL_TIER_PROVIDERS.map((e) => e.name)).toEqual(PROVIDERS.map((e) => e.listLabel));
    expect(PROVIDER_NAMES).toEqual(PROVIDER_LABELS);
  });

  it('has the search list’s own words for every provider', () => {
    for (const entry of ALL_TIER_PROVIDERS) {
      expect(entry.fullName, entry.id).toBeTruthy();
      expect(entry.icon, entry.id).toBeTruthy();
      expect(entry.role, entry.id).toBeTruthy();
      expect(entry.path, entry.id).toBe(`/${entry.id}`);
    }
  });
});
