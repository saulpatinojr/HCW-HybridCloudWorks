import { describe, expect, it } from 'vitest';
import { DEFAULT_BUILD_FLOOR_USD } from './defaultFloor';
import { estimateMonthlyBaseline } from './presets';

describe('DEFAULT_BUILD_FLOOR_USD', () => {
  it('is the cost floor the Builder works out for its default build', () => {
    // The homepage card shows this number without loading the Builder. If
    // this fails, write the Builder's figure (the second value) into
    // defaultFloor.js.
    expect(DEFAULT_BUILD_FLOOR_USD).toBe(estimateMonthlyBaseline().totalMonthlyUsd);
  });
});
