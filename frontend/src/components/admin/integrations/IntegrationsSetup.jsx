/**
 * Setup tab: everything Admin needs connected, from Admin itself. It took the
 * place of scripts that ran on the owner's computer (2026-12-30).
 *
 *   the picture   what is joined to the site right now
 *   Connect       a card each: the two calendars, the newsletter, the
 *                 Telegram bot, and the assistant's two sign-ins
 *   Keys          one paste for each company that works with a key
 *   Switches      what the site does by itself
 *
 * Nothing here is a second copy: each part reads and changes what its own
 * page does (the Calendar, the AI engine, the Keys tab). Each reads on its
 * own, so one that fails or is newer than the server never blanks another.
 *
 * NOT HERE, ON PURPOSE: Azure, Terraform, the lab server and GitHub. They
 * are what the site stands on, and stay outside it.
 */
import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { McpOAuthResultBanner } from '@/components/admin/ai-engine/McpOAuth';
import CodeDialog from './setup/CodeDialog';
import ConnectCard from './setup/ConnectCard';
import HubPicture from './setup/HubPicture';
import KeyDialog from './setup/KeyDialog';
import KeyList from './setup/KeyList';
import SwitchList from './setup/SwitchList';
import { useBusinessCard, usePersonalCard } from './setup/calendarCards';
import { newsCard, useTelegramCard } from './setup/serviceCards';
import { useHostingerCard, useReplicateCard } from './setup/toolCards';
import { KEY_ROWS, keyRow } from './setup/setupModel';
import { useSwitches, useTelegram, useTools } from './setup/useSetup';
import { CREDENTIALS_ROUTE } from './credentialsView';
import { serviceById } from './serviceRegistry';
import useGuardedRouteRead from './useGuardedRouteRead';
import useKeyActions from './useKeyActions';
import useSecretStatus from './useSecretStatus';

/** The two cards whose key opens from the card and not from the list. */
const CARD_KEYS = [{ id: 'resend' }, { id: 'telegram' }];

/** The Keys list and what a paste does. The dates are an extra: without them a row says less. */
function useKeys(tests) {
  const keys = useSecretStatus();
  const { data: register } = useGuardedRouteRead(CREDENTIALS_ROUTE, '');
  const activation = keys.data?.activation ?? null;
  const activationOn = activation?.enabled === true;
  const actions = useKeyActions({ reload: keys.reload, tests, activationOn });
  const [openId, setOpenId] = useState(null);
  const secrets = keys.data?.secrets ?? [];
  const present = (row) => keyRow(row, serviceById(row.id), secrets, register?.credentials);
  const rows = KEY_ROWS.map(present);
  const opened = [...KEY_ROWS, ...CARD_KEYS].find((row) => row.id === openId);
  return {
    keys,
    rows,
    actions,
    activation,
    activationOn,
    open: setOpenId,
    opened: opened ? present(opened) : null,
  };
}

export default function IntegrationsSetup({ tests }) {
  const { state } = useLocation();
  const { ensurePersisted } = tests;
  useEffect(() => ensurePersisted?.(), [ensurePersisted]);

  const [codeShown, setCodeShown] = useState(false);
  const { keys, rows, actions, activation, activationOn, open, opened } = useKeys(tests);
  const tools = useTools();
  const switches = useSwitches();
  const personal = usePersonalCard(() => setCodeShown(true));
  const business = useBusinessCard(state?.business?.problem);
  const telegram = useTelegramCard(useTelegram(), open);
  const replicate = useReplicateCard(tools);
  const hostinger = useHostingerCard(tools);
  const cards = [
    personal.card,
    business,
    newsCard(keys, tests, open),
    telegram,
    replicate,
    hostinger,
  ];

  return (
    <div className="space-y-10">
      <div className="space-y-4">
        <McpOAuthResultBanner />
        <HubPicture cards={cards} />
      </div>

      <section aria-labelledby="setup-connect">
        <h2 id="setup-connect" className="type-section-title m-0">
          Connect
        </h2>
        <p className="m-0 mt-1 max-w-3xl text-muted-foreground">
          Press the button and sign in on the company’s own page. HCW never sees your password.
        </p>
        <div className="mt-4 grid gap-4 lg:grid-cols-2 lg:gap-6">
          {cards.map((card) => (
            <ConnectCard key={card.id} card={card} />
          ))}
        </div>
      </section>

      <KeyList keys={keys} rows={rows} busy={Boolean(actions.doing)} onOpen={open} />

      <SwitchList
        switches={switches}
        activation={activation}
        keyBusy={Boolean(actions.doing)}
        onActivation={actions.setActivation}
      />

      <CodeDialog code={personal.code} open={codeShown} onClose={() => setCodeShown(false)} />
      <KeyDialog
        row={opened}
        actions={actions}
        activationOn={activationOn}
        onClose={() => open(null)}
      />
    </div>
  );
}
