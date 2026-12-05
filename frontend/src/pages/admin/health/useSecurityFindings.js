/**
 * The Security findings tab's read: `GET cms/security-findings`.
 *
 * The route reads Aikido's open issues on the server and caches the answer,
 * so it is read the first time the tab is opened and on Refresh, never on
 * page load. The read itself (newest wins; a failure empties what was shown;
 * "not configured" is an answer, not an error) is written once in
 * useServerSummary, which the Code and Security tab shares.
 */

import useServerSummary from './useServerSummary';

export const SECURITY_FINDINGS_ROUTE = 'cms/security-findings';

const FAIL_MESSAGE = 'The security findings summary could not be read.';

export default function useSecurityFindings(enabled) {
  return useServerSummary(SECURITY_FINDINGS_ROUTE, enabled, FAIL_MESSAGE);
}
