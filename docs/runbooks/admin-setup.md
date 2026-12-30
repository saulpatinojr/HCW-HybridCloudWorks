# Setup: connect everything from Admin

**Scope:** the **Setup** tab of Integrations. It is the one page where the
owner connects what Admin needs: the two calendars, the newsletter, the
Telegram bot, the assistant's two sign-ins, the keys that are pasted, and the
timers that can be switched. Only a super admin can use it.

Open [Integrations → Setup](https://hybridcloudworks.com/admin/integrations?tab=setup).

## What you see

- **The picture** says how many of the six are connected. A whole line is one
  that works, a dotted line is one that is not connected, and a dashed line is
  one that stopped.
- **Connect** has a card for each of the six. Press **What it can do** on a card to
  read what the site may do with that account, what it can't, and what it keeps.
- **Keys** has the companies that work with a key. Every other key is on the
  [Keys tab](https://hybridcloudworks.com/admin/integrations?tab=keys).
- **Switches** has what the site does by itself.

## Connect something

| Card | What pressing Connect does |
|---|---|
| Personal calendar | Shows a short code. Press **Open Microsoft's page**, type the code and sign in. The page moves on by itself. More: [Your other calendars](outlook-calendar.md) |
| Business calendar | Opens Microsoft's page. Sign in, and you come back to Setup. More: [Bookings](work-bookings.md) |
| Newsletter | Works with a key, so the button is **Add key** or **Replace key** |
| Messages to you | Tells Telegram to bring your answers to this site, and sends you one message to prove it |
| Replicate, Hostinger | Opens the company's page. Sign in, and you come back to Setup. More: [OAuth Connect](mcp-oauth-connect.md) |

A calendar card says **Set it up** in place of **Connect** when it has never
been told which Microsoft app to sign in with. That is one step on the
Calendar, once. After that, Connect and Disconnect are enough.

## Paste a key

1. Press **Add key** or **Replace** beside the company.
2. Press **Open key page**, make or copy the key there, and paste it in the box.
3. Press **Save and check**. You should see that the company accepted it, and
   the line says **Works**.

If the button says only **Save**, the switch **Use a new key at once** is off.
The key is kept, the line says **Saved, waiting**, and the site starts using it
when its server next restarts. [ADR 0059](../decisions/0059-activate-a-saved-key.md)
says what that switch allows.

After a new **Telegram** key, press **Connect** on **Messages to you** again.
Telegram forgets where to send your answers when the bot's key changes.

## Turn a timer on or off

Press its switch. It counts from the next time that timer would run.

- The switches are kept in the database (`admin_config`, `timer_switches`), so
  no Terraform run is needed. Your choice wins over the `enabled_timers` list
  for the timers on this page.
- Until you press one, it stands where `enabled_timers` has it.
- Terraform's master switch (`schedulers_master_enabled`) still stops every
  timer. The page says so when it is off.
- Timers that delete, publish, send to subscribers or keep the site running are
  not on the page. They stay in Terraform.
  [ADR 0061](../decisions/0061-timers-the-owner-can-switch.md) says why.

## When something is wrong

| What the page says | What to do |
|---|---|
| **This starts after the next server deploy** | The website is newer than its server. Approve the next server deploy. Everything else on the page works |
| **Needs you** | The card says why. Usually the sign-in ran out: press **Connect again** |
| **Not checked** | Its state could not be read. Press **Try again** |
| The bot is connected, but its message to you didn't go out | The chat id is wrong. Replace **Telegram: chat id** on the Keys tab |
| Telegram did not accept the bot's token | Make a new one in BotFather, save it on the Keys tab, then press **Connect** |
| Your answers go to another address | Something else took the bot over. Press **Connect** to bring it back |
| **Refused**, on a key | The company turned the key down. Paste a new one |

## What is not here

Azure, Terraform, the lab server and GitHub's own secrets. The site stands on
them, so it does not hold the keys to them.

## Where the code is

| What | Where |
|---|---|
| The page | `frontend/src/components/admin/integrations/IntegrationsSetup.jsx` and `setup/` beside it |
| The way back after a sign-in | `frontend/src/lib/signInReturn.js` |
| Telegram and the switches, on the server | `functions/src/lib/setup/handlers.js`, `functions/src/lib/telegram/webhook.js`, `functions/src/lib/timers/timer-switches.js` |
| The Telegram step as a script, for a day when Admin can't be opened | `scripts/cutover/04-telegram-webhook.ps1` |
