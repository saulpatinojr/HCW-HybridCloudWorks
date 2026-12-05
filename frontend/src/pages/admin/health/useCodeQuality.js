/**
 * The Code and Security tab's read: `GET cms/code-quality` (#569).
 *
 * The read itself (once, when the tab first opens; newest wins; a failure
 * empties what was shown; "not configured" is an answer) is written once in
 * useServerSummary, which the Security findings tab shares.
 */

import useServerSummary from './useServerSummary';

export const CODE_QUALITY_ROUTE = 'cms/code-quality';

const FAIL_MESSAGE = 'The Code and Security summary could not be read.';

export default function useCodeQuality(enabled) {
  return useServerSummary(CODE_QUALITY_ROUTE, enabled, FAIL_MESSAGE);
}
