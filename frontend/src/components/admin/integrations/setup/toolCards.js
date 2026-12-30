/**
 * Replicate and Hostinger as Setup cards: tools for the assistant that sign
 * in at the company's own page. They are the same two servers as on the AI
 * engine page, with the same Connect; that page also says which of their
 * tools the assistant may use, and nothing here turns one on.
 */
import { Image, Server } from 'lucide-react';
import { useSaid } from '@/components/admin/calendar/outside/useBusiness';
import { disconnectToast, oauthCardState } from '@/components/admin/ai-engine/McpOAuth';
import { tabHref as aiEngineHref } from '@/components/admin/ai-engine/tabs';
import { aiEngine } from '@/lib/aiEngine';
import { hardAssign } from '@/lib/hardNavigate';
import { rememberReturn } from '@/lib/signInReturn';
import { readState } from './calendarCards';
import { SETUP_ADDRESS } from './setupModel';

export const TOOLS_ADDRESS = aiEngineHref('mcp');
const LEAVE =
  'HCW forgets the sign-in, and the assistant can’t use these tools until you connect again.';

const REPLICATE = Object.freeze({
  id: 'replicate',
  server: 'replicate-mcp',
  name: 'Replicate',
  where: 'Replicate',
  Icon: Image,
  about: 'Image tools for the assistant in the AI engine.',
  may: 'Use the image tools of your account.',
  cant: 'Nothing outside those tools.',
  kept: 'The sign-in, never your password.',
  leave: LEAVE,
});
const HOSTINGER = Object.freeze({
  id: 'hostinger',
  server: 'hostinger-mcp',
  name: 'Hostinger',
  where: 'Hostinger',
  Icon: Server,
  about: 'Domains and hosting, for the assistant in the AI engine.',
  may: 'Use its tools once you turn it on, on the AI engine page.',
  cant: 'While it is off there, the assistant can’t use it.',
  kept: 'The sign-in, never your password.',
  leave: LEAVE,
});

const STATE = Object.freeze({ connected: 'on', expired: 'needs', not_connected: 'off' });

async function connect(server) {
  const address = await aiEngine.startMcpOAuth(server.id);
  if (!/^https:\/\//.test(address ?? '')) throw new Error('No sign-in page came back. Try again.');
  rememberReturn(SETUP_ADDRESS);
  hardAssign(address);
}

async function check(server) {
  const answer = await aiEngine.syncMcpTools(server.id);
  if (answer?.ok === false) throw new Error(answer.error || 'Its tools did not answer.');
  const count = answer?.tools?.length ?? 0;
  return `It answered, with ${count} ${count === 1 ? 'tool' : 'tools'}.`;
}

function useToolCard(about, tools) {
  const { busy, said, problem, run } = useSaid();
  if (!tools.value) {
    return {
      ...about,
      state: readState(tools),
      problem: tools.error,
      actions: [],
      retry: tools.refresh,
    };
  }
  const server = tools.value.find((one) => one.id === about.server);
  if (!server) {
    return {
      ...about,
      state: 'off',
      detail: 'It isn’t on the AI engine page’s list yet.',
      actions: [{ label: 'Open AI engine', to: TOOLS_ADDRESS }],
    };
  }
  const state = STATE[oauthCardState(server)];
  const on = state === 'on';
  const sign = {
    label: state === 'needs' ? 'Connect again' : 'Connect',
    onPress: () => run(() => connect(server)),
    main: true,
  };
  return {
    ...about,
    state,
    title: on ? 'Connected.' : '',
    detail: {
      on: server.enabled
        ? 'The assistant can use it.'
        : 'It’s switched off on the AI engine page, so the assistant can’t use it yet.',
      needs: 'This sign-in ran out, so the assistant can’t use it.',
    }[state],
    said,
    problem,
    busy,
    actions: on ? [{ label: 'Check now', onPress: () => run(() => check(server)) }] : [sign],
    onLeave: on
      ? () =>
          run(async () => {
            const result = disconnectToast(
              about.name,
              await aiEngine.disconnectMcpOAuth(server.id)
            );
            await tools.refresh();
            return result.description ?? result.title;
          })
      : null,
  };
}

export const useReplicateCard = (tools) => useToolCard(REPLICATE, tools);
export const useHostingerCard = (tools) => useToolCard(HOSTINGER, tools);
