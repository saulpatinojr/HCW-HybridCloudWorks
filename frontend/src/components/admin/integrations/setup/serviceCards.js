/**
 * The newsletter and the Telegram bot as Setup cards. Both work with a key
 * and not with a sign-in. The newsletter's card therefore offers a check and
 * the place to replace the key. The bot's card has the one step a key does
 * not cover: telling Telegram where this site listens, which was a script.
 */
import { Bell, Mail } from 'lucide-react';
import { useSaid } from '@/components/admin/calendar/outside/useBusiness';
import { serviceById } from '../serviceRegistry';
import { readState } from './calendarCards';

const NEWS = Object.freeze({
  id: 'news',
  name: 'Newsletter',
  where: 'Resend',
  Icon: Mail,
  about: 'Resend sends your newsletter and keeps its list.',
  may: 'Send your newsletter and keep its list.',
  cant: 'Nothing goes out until you send it or give it a date.',
  kept: 'Resend’s key, in Azure Key Vault. Nobody can read it back.',
});

const NEWS_STATE = Object.freeze({ live: 'on', pending: 'on', failing: 'needs', never: 'off' });
const NEWS_DETAIL = Object.freeze({
  live: 'It sends with a key, and the key works.',
  pending: 'It sends with a key. A new one is saved and isn’t in use yet.',
  failing: 'Resend refused the key, so nothing can be sent. Paste a new one.',
});

/**
 * @param {object} keys the answer of useSecretStatus
 * @param {object} tests the page's connection tests
 * @param {(id: string) => void} openKey opens the box to paste a key
 */
export function newsCard(keys, tests, openKey) {
  const service = serviceById('resend');
  const item = keys.data?.secrets?.find((one) => one.secret === service.secrets[0]);
  if (!item) {
    return {
      ...NEWS,
      state: keys.loading && !keys.error ? 'reading' : 'failed',
      problem: keys.error ?? '',
      actions: [],
      retry: keys.reload,
    };
  }
  const state = NEWS_STATE[item.state] ?? 'off';
  const paste = {
    label: item.state === 'never' ? 'Add key' : 'Replace key',
    onPress: () => openKey('resend'),
    main: state !== 'on',
  };
  // This visit's check only: an earlier failure may be from before the key was replaced.
  const result = tests.results?.resend;
  const check = { label: 'Check now', onPress: () => tests.runTest(service) };
  return {
    ...NEWS,
    state,
    title: state === 'on' ? 'Connected.' : '',
    detail: NEWS_DETAIL[item.state],
    said: result?.ok ? result.message : '',
    problem: result && !result.ok ? result.message : '',
    busy: Boolean(tests.testing?.has('resend')),
    actions: state === 'on' ? [check, paste] : [paste],
  };
}

const TELEGRAM = Object.freeze({
  id: 'telegram',
  name: 'Messages to you',
  where: 'Telegram',
  Icon: Bell,
  about: 'Your Telegram bot tells you what needs a decision, and takes your answer.',
  may: 'Send you messages, and read your answers to them.',
  cant: 'It answers nobody else.',
  kept: 'The bot’s key, on the server only.',
  leave:
    'The bot stops hearing your answers. It can still send you messages, and you can connect it again.',
});

const TELEGRAM_STATE = Object.freeze({
  connected: 'on',
  off: 'off',
  elsewhere: 'needs',
  'no-token': 'off',
});
const TELEGRAM_DETAIL = Object.freeze({
  elsewhere: 'Your answers go to another address, not to this site.',
  'no-token': 'Paste the bot’s key first. BotFather, in Telegram, gives you one.',
});
const TIME = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });

const heard = (failedAt) =>
  failedAt
    ? `Telegram last failed to bring an answer here ${TIME.format(new Date(failedAt))}.`
    : 'Your answers come to this site.';

const TOLD = 'Telegram has a message for you.';
const NOT_TOLD =
  'The bot is connected, but its message to you didn’t go out. Check the chat id on the Keys tab.';

/** Connect is also the check: it sets the address again and sends the owner one message. */
async function connect(step) {
  const { told } = await step('connect');
  if (told === false) throw new Error(NOT_TOLD);
  return TOLD;
}

export function useTelegramCard(telegram, openKey) {
  const { busy, said, problem, run } = useSaid();
  const { value, step } = telegram;
  if (!value) {
    return {
      ...TELEGRAM,
      state: readState(telegram),
      detail: telegram.missing ? 'Messages still reach you as before.' : '',
      problem: telegram.error,
      actions: [],
      retry: telegram.refresh,
    };
  }
  const state = TELEGRAM_STATE[value.status] ?? 'off';
  const on = state === 'on';
  const press = () => run(() => connect(step));
  const first =
    value.status === 'no-token'
      ? { label: 'Add key', onPress: () => openKey('telegram'), main: true }
      : { label: on ? 'Send a test' : 'Connect', onPress: press, main: !on };
  return {
    ...TELEGRAM,
    state,
    title: on ? 'Connected to your bot.' : '',
    detail: on ? heard(value.failedAt) : TELEGRAM_DETAIL[value.status],
    said,
    problem,
    busy,
    actions: [first],
    onLeave: on
      ? () =>
          run(async () => {
            await step('disconnect');
            return 'Disconnected.';
          })
      : null,
  };
}
