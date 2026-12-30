/**
 * public-setting-read.js — the one way an anonymous route reads a few named
 * fields of an admin setting (public/newsletter/signup-config,
 * public/labs/host-referral, public/home/featured).
 *
 * The answer is a projection built by naming its fields (`project`), never a
 * copy of the settings document. It never fails the page: a store error, a
 * missing document or a document that does not validate all answer 200 with
 * the route's fallback, and why is written to the log, never the answer. A
 * short public Cache-Control lets an owner's change reach visitors within
 * minutes; no rate limit, because the answer is one cached point read.
 */
import { ADMIN_CONFIG_PARTITION } from './cosmos-client.js';
import { presentSetting } from './platform-settings.js';
import { errorFacts } from './http/error-response.js';

const answerWith = (cacheSeconds) => (body) => ({
  status: 200,
  headers: {
    'Content-Type': 'application/json',
    'Cache-Control': `public, max-age=${cacheSeconds}`,
  },
  body: JSON.stringify(body),
});

/**
 * @param {object} options
 * @param {{ readDoc: Function }} options.store
 * @param {string} options.setting the platform setting's name (its registry key)
 * @param {string} options.configId the admin_config document id
 * @param {(value: object) => object} options.project the only fields the route may say
 * @param {object} options.fallback what is answered when the read fails
 * @param {number} options.cacheSeconds the public Cache-Control max-age
 * @param {string} options.logName the handler's name at the start of each log line
 * @param {string} options.servingWhat what the fallback is, in the log ("no referral link")
 * @param {string} options.settingsWhat which settings, in the log ("labs settings")
 */
export function createPublicSettingRead({
  store,
  setting,
  configId,
  project,
  fallback,
  cacheSeconds,
  logName,
  servingWhat,
  settingsWhat,
}) {
  const answer = answerWith(cacheSeconds);
  return async function readPublicSetting(_request, context) {
    let presented;
    try {
      const doc = await store.readDoc('admin_config', configId, ADMIN_CONFIG_PARTITION);
      presented = presentSetting(setting, doc);
    } catch (error) {
      context?.warn?.(
        `${logName}: settings read failed, serving ${servingWhat}: ${errorFacts(error)}`
      );
      return answer({ ...fallback });
    }
    if (presented.stored === 'invalid') {
      // The problem names a field, never a stored value, so it is safe to log.
      context?.warn?.(
        `${logName}: stored ${settingsWhat} do not validate, serving ${servingWhat}: ${presented.problem}`
      );
    }
    return answer(project(presented.value));
  };
}
