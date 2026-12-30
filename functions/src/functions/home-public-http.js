/**
 * home-public-http.js — the anonymous home page route. Registration only.
 *
 * `GET public/home/featured` (api-surface.json rest.publicReads), semantics
 * in lib/home/featured.js: no guard, deliberately, because every visitor to
 * the home page asks, and it is bounded the way the labs referral read is:
 * one point read of one small settings document, cached five minutes, and
 * an answer built by naming each field. It always answers 200; a read
 * failure answers empty lists, which the home page shows as its default.
 *
 * Listed in PUBLIC_ROUTES in route-inventory.test.js with its reason.
 */
import { httpRoute } from '../lib/auth/http-route.js';
import { readDoc } from '../lib/cosmos-client.js';
import { createHomeFeaturedHandler } from '../lib/home/featured.js';

httpRoute('publicGetHomeFeatured', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'public/home/featured',
  handler: createHomeFeaturedHandler({ store: { readDoc } }),
});
