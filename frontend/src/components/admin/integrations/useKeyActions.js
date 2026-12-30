/**
 * What the Keys tab can do to a key: save a value, activate a saved one,
 * turn activation on or off, and run a service's Test.
 *
 * One change at a time. A ref, not the button's disabled state, is what
 * refuses the second press: two presses can land before the page redraws.
 */
import { useRef, useState } from 'react';
import { useToast } from '@/components/ui/use-toast';
import { sendJSON } from '@/lib/api';
import { SECRETS_ROUTE } from './useSecretStatus';
import { serviceById } from './serviceRegistry';

export const ACTIVATION_ROUTE = 'cms/secrets/activation';

/** One change at a time: `{ doing, once }`. `doing` is `{ kind: 'save' | 'activate' | 'switch', secret }` while one is going. */
function useOneAtATime(toast, reload) {
  const [doing, setDoing] = useState(null);
  const inFlight = useRef(false);

  /** Run one change; a second while it runs is refused. Resolves to its result, or null. */
  const once = async (what, work, failedTitle) => {
    if (inFlight.current) {
      toast({
        title: 'Another key is still being handled',
        description: 'Try again when it is done.',
      });
      return null;
    }
    inFlight.current = true;
    setDoing(what);
    try {
      return await work();
    } catch (err) {
      toast({
        title: failedTitle,
        description: err?.message ?? 'The server refused it.',
        variant: 'destructive',
      });
      // The server may have finished after all (a timeout), or know something newer (a refusal).
      if (what.kind !== 'save') await reload();
      return null;
    } finally {
      inFlight.current = false;
      setDoing(null);
    }
  };
  return { doing, once };
}

/** A toast for something that either worked or did not. */
const verdictToast = (ok, passed, failed, description) => ({
  title: ok ? passed : failed,
  description,
  ...(ok ? {} : { variant: 'destructive' }),
});

/** What to do next when the key just saved is only one half of a pair, or null. */
function halfOfAPair(item) {
  const partners = item.activation?.checkedWith ?? [];
  if (!item.activation?.available || !partners.length) return null;
  return `It works together with ${partners.join(' and ')}. If you are replacing both, save both, then press Activate now.`;
}

/** Saving is the only step for a key that stands alone. A half waits: the other may be pasted next. */
const activatesOnSave = (item) =>
  Boolean(item.activation?.available) && !item.activation.checkedWith?.length;

/** Run every Test that covers a key, one after another, saying how each went. */
async function runTests(item, tests, toast) {
  for (const id of item.testedByIds ?? []) {
    const service = serviceById(id);
    const { name } = service;
    const result = await tests.runTest(service);
    if (result) {
      toast(verdictToast(result.ok, `${name} answered`, `${name} did not pass`, result.message));
    }
  }
}

export default function useKeyActions({ reload, tests = null, activationOn = false }) {
  const { toast } = useToast();
  const { doing, once } = useOneAtATime(toast, reload);

  const activate = (item) => {
    const failed = `${item.label} was not activated`;
    return once(
      { kind: 'activate', secret: item.secret },
      async () => {
        const answer = await sendJSON(ACTIVATION_ROUTE, 'POST', { secret: item.secret });
        toast(verdictToast(answer?.activated, `${item.label} is active`, failed, answer?.message));
        await reload();
        return answer;
      },
      failed
    );
  };

  const store = (item, payload) =>
    once(
      { kind: 'save', secret: item.secret },
      async () => {
        const response = await sendJSON(SECRETS_ROUTE, 'PUT', { secret: item.secret, ...payload });
        const hint = activationOn ? halfOfAPair(item) : null;
        toast({
          title: `${item.secret} stored`,
          description: [response?.message, hint].filter(Boolean).join(' '),
        });
        await reload();
        return true;
      },
      `${item.secret} was not stored`
    );

  const save = async (item, payload) => {
    const stored = await store(item, payload);
    if (stored && activationOn && activatesOnSave(item)) await activate(item);
    return Boolean(stored);
  };

  const setActivation = (enabled) =>
    once(
      { kind: 'switch' },
      async () => {
        await sendJSON(ACTIVATION_ROUTE, 'PUT', { enabled });
        toast({ title: enabled ? 'Immediate activation is on' : 'Immediate activation is off' });
        await reload();
        return true;
      },
      'The switch was not changed'
    );

  const test = tests ? (item) => runTests(item, tests, toast) : null;
  return { doing, save, activate, setActivation, test };
}
