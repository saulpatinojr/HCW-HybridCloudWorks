/**
 * integrations/coder-visitor-probe.js — the Hybrid Lab card's Test of the two
 * visitor accounts' Coder tokens (ADR 0065): what connection-probe.js needs to
 * build one probe for each, kept apart so the probe table stays a table.
 *
 * Each reads the token's own account (`GET /api/v2/users/me`) and passes only
 * when it is the account of that place, a plain member with the sign-in type
 * GitHub: the same rule a visitor's start applies (labs/visitor-account.js).
 * So a token pasted in the wrong row, or an `Owner`'s, is found here and not by
 * a visitor. It makes and changes nothing, and relays nothing of the answer.
 */
import { readCoderConfig } from '../labs/coder-api.js';
import { accountProblem } from '../labs/visitor-account.js';
import { VISITOR_PLACES } from '../labs/visitor-model.js';

/** One place's probe, as `createProbe` takes it. */
function visitorPlaceProbe({ account, tokenSetting }, name) {
  const secret = tokenSetting.replaceAll('_', '-');
  return {
    name,
    service: 'Coder',
    settings: [tokenSetting, 'CODER_URL'],
    buildRequest: ({ values }) => ({
      // The address as the broker reads it: https, and no trailing slash.
      url: `${readCoderConfig({ CODER_URL: values.CODER_URL })?.base ?? 'https://coder.invalid'}/api/v2/users/me`,
      // Not `Coder-Session-Token`: see `coderHeaders` in labs/visitor-coder.js.
      headers: { Accept: 'application/json', Authorization: `Bearer ${values[tokenSetting]}` },
    }),
    notConfigured: (unset) =>
      unset.includes(tokenSetting)
        ? `No token yet: ${secret} has not been pasted on the Keys tab`
        : 'The Coder address (CODER-URL) is not set',
    failureSentence: (status) =>
      status === 401 ? `Coder did not accept ${secret}: it has expired, was deleted, or was not pasted whole` : null,
    accepts: (data) => accountProblem(data, account) === null,
    // Coder's API does not redirect, and the token must reach nobody else.
    redirect: 'manual',
    summarize: () => ({}),
  };
}

/** The probes' names, in the order of the places. */
export const VISITOR_PROBE_NAMES = Object.freeze(['coderVisitorFirst', 'coderVisitorSecond']);
export const VISITOR_PLACE_PROBES = VISITOR_PLACES.map((place, index) => visitorPlaceProbe(place, VISITOR_PROBE_NAMES[index]));
