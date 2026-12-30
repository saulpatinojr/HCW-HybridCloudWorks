/**
 * The Cert tracker Page's tab resolver (#2436): the shared contract, and the
 * route read from the nav registry.
 */
import { describe, expect, it } from 'vitest';
import * as tabs from './tabs';
import { describeTabResolver } from '../tabContract';
import { navItemById } from '@/config/adminNav';

describeTabResolver(tabs, {
  route: '/admin/cert-tracker',
  redirects: { portal: 'portal-checks', checks: 'portal-checks', done: 'passed' },
});

describe('the Cert tracker route', () => {
  it('is the nav registry row, open to the owner only', () => {
    const item = navItemById('cert-tracker');
    expect(tabs.CERT_TRACKER_PATH).toBe(item.to);
    expect(item.minRole).toBe('super_admin');
  });
});
