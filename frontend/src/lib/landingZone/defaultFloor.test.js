import { describe, expect, it } from 'vitest';
import { DEFAULT_BUILD_FLOOR_USD, DEFAULT_BUILD_PARTS_USD } from './defaultFloor';
import { STANDING_COSTS_USD, estimateMonthlyBaseline } from './presets';

describe('DEFAULT_BUILD_FLOOR_USD', () => {
  it('is the cost floor the Builder works out for its default build', () => {
    // The homepage card shows this number without loading the Builder. If
    // this fails, write the Builder's figure (the second value) into
    // defaultFloor.js.
    expect(DEFAULT_BUILD_FLOOR_USD).toBe(estimateMonthlyBaseline().totalMonthlyUsd);
  });
});

describe('DEFAULT_BUILD_PARTS_USD', () => {
  it('holds the Builder’s own price for every part, and adds up to the floor', () => {
    expect(DEFAULT_BUILD_PARTS_USD).toEqual({
      management: STANDING_COSTS_USD.managementWorkspaceBase,
      hub: STANDING_COSTS_USD.hubBastionBasic,
      dns: STANDING_COSTS_USD.privateDnsZonesSet,
      firewall: STANDING_COSTS_USD.firewallSku.Standard,
      spoke: STANDING_COSTS_USD.peeredSpokeBaseline,
    });
    const { management, hub, dns, firewall, spoke } = DEFAULT_BUILD_PARTS_USD;
    // The default build joins three networks to the hub.
    expect(management + hub + dns + firewall + 3 * spoke).toBe(DEFAULT_BUILD_FLOOR_USD);
  });
});
