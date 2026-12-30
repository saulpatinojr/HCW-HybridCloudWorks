/**
 * Sending a pass or a fail from its dialog (#2436, T4c). One request at a
 * time: the button is off while it is out, and a second press before the
 * screen has drawn again is dropped here.
 */
import { useRef, useState } from 'react';
import { routeMissing, sentence } from '@/lib/adminWrite';

const NOT_DEPLOYED =
  'The server does not have this button’s step yet, so nothing was saved. It works after the next server deploy.';

/** What to say about a refusal, and whether the record on screen is behind the stored one. */
export function describeRefusal(error) {
  if (routeMissing(error)) return { text: NOT_DEPLOYED, stale: false };
  return {
    text: sentence(error, 'The result could not be saved.'),
    stale: error?.code === 'CONFLICT' || error?.code === 'ALREADY_RECORDED',
  };
}

/**
 * @param {(body: object) => Promise<object>} send
 * @returns {{ busy: boolean, problem: object|null, matches: object[], press: Function }}
 *   `matches` are the Certifications entries to pick from, when several fit
 */
export function useSendResult(send) {
  const [state, setState] = useState({ busy: false, problem: null, matches: [] });
  const out = useRef(false);

  const press = async (body) => {
    if (out.current) return null;
    out.current = true;
    setState((now) => ({ ...now, busy: true, problem: null }));
    try {
      const answer = await send(body);
      setState({ busy: false, problem: null, matches: [] });
      return answer;
    } catch (error) {
      setState((now) => ({
        busy: false,
        problem: describeRefusal(error),
        matches: error?.certifications ?? now.matches,
      }));
      return null;
    } finally {
      out.current = false;
    }
  };

  return { ...state, press };
}
