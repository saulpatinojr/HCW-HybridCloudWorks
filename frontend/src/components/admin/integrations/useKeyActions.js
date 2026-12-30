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

export default function useKeyActions({ reload, tests = null, activationOn = false }) {
  const { toast } = useToast();
  // `{ kind: 'save' | 'activate' | 'switch', secret }` while one is going.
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

  const runActivation = async (item) => {
    const answer = await sendJSON(ACTIVATION_ROUTE, 'POST', { secret: item.secret });
    toast({
      title: answer?.activated ? `${item.label} is active` : `${item.label} was not activated`,
      description: answer?.message,
      ...(answer?.activated ? {} : { variant: 'destructive' }),
    });
    await reload();
    return answer;
  };

  const activate = (item) =>
    once(
      { kind: 'activate', secret: item.secret },
      () => runActivation(item),
      `${item.label} was not activated`
    );

  /** What to do next when the key just saved is only one half of a pair. */
  const halfOfAPair = (item) => {
    const partners = item.activation?.checkedWith ?? [];
    if (!activationOn || !item.activation?.available || !partners.length) return null;
    return `It works together with ${partners.join(' and ')}. If you are replacing both, save both, then press Activate now.`;
  };

  const save = async (item, payload) => {
    const stored = await once(
      { kind: 'save', secret: item.secret },
      async () => {
        const response = await sendJSON(SECRETS_ROUTE, 'PUT', { secret: item.secret, ...payload });
        toast({
          title: `${item.secret} stored`,
          description: [response?.message, halfOfAPair(item)].filter(Boolean).join(' '),
        });
        await reload();
        return true;
      },
      `${item.secret} was not stored`
    );
    if (!stored) return false;
    // With activation on, saving is the only step. A key checked together with
    // another waits: its other half may be the next thing pasted.
    const { available, checkedWith } = item.activation ?? {};
    if (activationOn && available && !checkedWith?.length) await activate(item);
    return true;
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

  const test = async (item) => {
    for (const id of item.testedByIds ?? []) {
      const service = serviceById(id);
      const result = await tests.runTest(service);
      if (!result) continue;
      toast({
        title: result.ok ? `${service.name} answered` : `${service.name} did not pass`,
        description: result.message,
        ...(result.ok ? {} : { variant: 'destructive' }),
      });
    }
  };

  return { doing, save, activate, setActivation, test: tests ? test : null };
}
