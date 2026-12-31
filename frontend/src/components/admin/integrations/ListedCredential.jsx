/**
 * A credential this hub LISTS and does not hold (owner instruction
 * 2026-11-22: "if it is not needed, do not add exposure; just list when
 * possible").
 *
 * Some sign-ins the estate depends on have no Key Vault row: a key that only
 * GitHub reads, a connection the AI engine keeps for itself, or a secret
 * Terraform makes for an outside system (Muse's Azure reader). Until now
 * they appeared only on the Credentials tab, as a name and a date. Each gets
 * a titled box on its vendor's card, with the same five lines every time,
 * so the owner can find it where the vendor's other keys are:
 *
 *   Stored in  where the value lives, and that this tab does not hold it
 *   Cost       a bill per call, a plan's limits, or nothing
 *   Test       how to check it, or that this page cannot and what to do
 *   Replace    the shortest way to replace or reconnect it
 *   Expires    when it runs out and what renews it
 *
 * A line that does not apply SAYS so; none is left out. Static on purpose:
 * no read and no state, so listing a credential adds no way to reach it.
 * The facts are the credential register's (`register.js`); change them
 * together. `ClaudeCodeNote.jsx` is the first of these and keeps its own
 * file because it carries the one line that replaces its token.
 */

import React from 'react';
import { Link } from 'react-router';
import { tabHref } from './tabs';
import { navItemById } from '@/config/adminNav';
import { agentKeyTabHref } from '@/components/admin/agents/tabs';
import { AGENT_VAULT_REFERENCES } from './agentVaultReferences';
import { listWords } from '@/components/admin/ai-engine/kodaView';

const LINK = 'underline underline-offset-2 hover:text-foreground';

/** The AI engine tab where an MCP connection is connected, tested and reconnected. */
export const MCP_SERVERS_HREF = '/admin/ai-engine?tab=mcp';

/** The runbook with the steps for the Copilot review App's key. */
export const COPILOT_REVIEW_RUNBOOK_URL =
  'https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/runbooks/copilot-code-review-mcp.md';

/** The runbook that turns Muse's read-only Azure access on, rotates it and takes it away. */
export const MUSE_READER_RUNBOOK_URL =
  'https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/runbooks/muse-azure-reader.md';

/** Where the Terraform workspace's variables are changed and its runs are started. */
export const TFC_AZURE_VARIABLES_URL =
  'https://app.terraform.io/app/hcw/workspaces/hcw-azure/variables';
export const TFC_AZURE_RUNS_URL = 'https://app.terraform.io/app/hcw/workspaces/hcw-azure/runs';

/**
 * Microsoft's pages for the three "it costs nothing" facts below (opened
 * 2026-11-24): the free directory has no product charges, Azure role
 * assignments are free and included in the subscription, and querying
 * Analytics-plan logs is not charged.
 */
export const ENTRA_FREE_DOCS_URL =
  'https://learn.microsoft.com/azure/cost-management-billing/manage/microsoft-entra-id-free';
export const AZURE_RBAC_DOCS_URL =
  'https://learn.microsoft.com/azure/role-based-access-control/overview';
export const AZURE_MONITOR_COST_DOCS_URL =
  'https://learn.microsoft.com/azure/azure-monitor/fundamentals/cost-usage';

/** What the Graph permission the Terraform run identity holds allows, in Microsoft's words. */
export const GRAPH_OWNED_BY_DOCS_URL =
  'https://learn.microsoft.com/en-us/graph/permissions-reference#applicationreadwriteownedby';

/** The standards page whose "Why OIDC federation…" table lists every keyless sign-in. */
export const KEYLESS_SIGN_INS_URL =
  'https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/standards/variables-and-secrets.md';

export const LISTED_FACT_LABELS = Object.freeze([
  'Stored in',
  'Cost',
  'Test',
  'Replace',
  'Expires',
]);

function External({ href, children }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={LINK}>
      {children}
    </a>
  );
}

function Internal({ to, children }) {
  return (
    <Link to={to} className={LINK}>
      {children}
    </Link>
  );
}

const credentialsTab = <Internal to={tabHref('credentials')}>Credentials tab</Internal>;

/** The five lines, in their fixed order; `facts` maps each label to what to show. */
export function ListedCredential({ intro, facts }) {
  return (
    <div className="space-y-2 pb-2 pt-1 text-muted-foreground">
      <p>{intro}</p>
      <dl className="space-y-1">
        {LISTED_FACT_LABELS.map((label) => (
          <div key={label} className="grid grid-cols-[5.5rem_1fr] gap-x-2">
            <dt className="font-medium text-foreground">{label}</dt>
            <dd className="min-w-0 break-words">{facts[label]}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** What the two MCP boxes share: the AI engine keeps the connection and renews it. */
function McpConnection({ vendor, intro, cost }) {
  return (
    <ListedCredential
      intro={intro}
      facts={{
        'Stored in': (
          <>
            The site’s own database, as the AI engine’s {vendor} connection. Not in Key Vault, so it
            is not on the Keys tab: it is a sign-in the AI engine makes and keeps, not a key you
            paste.
          </>
        ),
        Cost: cost,
        Test: (
          <>
            Not from this card. Open{' '}
            <Internal to={MCP_SERVERS_HREF}>AI engine → MCP servers</Internal>: the {vendor} card
            there shows whether it is connected and has its own Test.
          </>
        ),
        Replace: (
          <>
            Nothing to paste. If it stops working, press Connect on its card under{' '}
            <Internal to={MCP_SERVERS_HREF}>AI engine → MCP servers</Internal> and sign in at{' '}
            {vendor} again.
          </>
        ),
        Expires: (
          <>
            The site renews it by itself before it runs out. Its dates are on the {credentialsTab}.
          </>
        ),
      }}
    />
  );
}

export function ReplicateMcpNote() {
  return (
    <McpConnection
      vendor="Replicate"
      intro="Lets the AI engine’s assistant use Replicate’s tools (search models, start a run). A separate sign-in from the API key above."
      cost="Nothing for the connection. A tool call that runs a model is billed to the Replicate account, the same as the API key’s runs."
    />
  );
}

export function HostingerMcpNote() {
  return (
    <McpConnection
      vendor="Hostinger"
      intro="Lets the AI engine’s assistant use Hostinger’s tools for the account that rents the lab host."
      cost="Nothing for the connection. What the tools can change (servers, domains) is billed by Hostinger as usual."
    />
  );
}

export function CopilotReviewNote() {
  return (
    <ListedCredential
      intro="A private key that lets GitHub Copilot’s code review read this repository’s CI results and security alerts while it reviews a pull request."
      facts={{
        'Stored in': (
          <>
            GitHub, as the Agents secret <code>COPILOT_REVIEW_APP_PRIVATE_KEY</code> (the
            repository’s Settings → Secrets and variables → Agents, which is a different list from
            the Actions secrets). Not in Key Vault, so it is not on the Keys tab: only GitHub reads
            it.
          </>
        ),
        Cost: 'Nothing for the key. Copilot code review itself comes with the GitHub Copilot subscription.',
        Test: (
          <>
            This page cannot test it, because the site does not hold it. Open a pull request and
            look for a Copilot review that mentions CI or alert results.
          </>
        ),
        Replace: (
          <>
            Make a new private key on the GitHub App’s settings page and store it as the Agents
            secret, then delete the old key. The steps are in{' '}
            <External href={COPILOT_REVIEW_RUNBOOK_URL}>the runbook</External> (step 4).
          </>
        ),
        Expires: (
          <>
            It does not expire by itself. The house rule is to replace it every 180 days; the date
            and the reminder are on the {credentialsTab}.
          </>
        ),
      }}
    />
  );
}

/**
 * Muse's read-only Azure sign-in (#1763, ADR 0043): a client secret Terraform
 * makes and keeps in its own state. The site never reads it. The numbers are
 * `infra/muse-reader.tf`'s (180 days to the reminder, 30 more before it stops
 * working) and the register row is `tfc-azure-muse-reader-secret`.
 */
export function MuseReaderNote() {
  return (
    <ListedCredential
      intro={
        <>
          A password for a program (a client secret) that lets Muse, the outside system that runs
          Koda, sign in to Azure as <code>sp-muse-reader-plat-prod-cus-01</code> and look at the
          evidence behind an alert: logs, alert rules, costs and resource health in the three
          subscriptions. It holds the built-in Reader role only, so it can change nothing and cannot
          read Key Vault secrets, stored files or database documents.
        </>
      }
      facts={{
        'Stored in': (
          <>
            The Terraform workspace <code>hcw-azure</code>, in its saved state, as the hidden output{' '}
            <code>muse_reader_client_secret</code>, with a copy in Muse’s own vault. Not in Key
            Vault, so it is not on the Keys tab: nothing on this site reads it, and a copy here
            would add a way in that nothing needs.
          </>
        ),
        Cost: (
          <>
            Nothing. The directory entry (
            <External href={ENTRA_FREE_DOCS_URL}>no product charges</External>) and the three Reader
            grants (<External href={AZURE_RBAC_DOCS_URL}>free with the subscription</External>) are
            not billed, and Muse’s log queries are{' '}
            <External href={AZURE_MONITOR_COST_DOCS_URL}>not charged</External> on the standard log
            tables this estate uses.
          </>
        ),
        Test: (
          <>
            This page cannot test it, because the site does not hold it. Run the last step of “Turn
            it on” in <External href={MUSE_READER_RUNBOOK_URL}>the runbook</External> (“Check the
            three grants”): three rows that each say Reader mean the access is in place. Whether the
            copy in Muse’s vault works shows only in Muse.
          </>
        ),
        Replace: (
          <>
            On <External href={TFC_AZURE_VARIABLES_URL}>the workspace’s Variables page</External>,
            raise <code>muse_reader_secret_generation</code> by one, then start a run on{' '}
            <External href={TFC_AZURE_RUNS_URL}>its Runs page</External> and confirm it. The old
            secret stops working in that run, so copy the new one into Muse’s vault straight after
            with the one line in <External href={MUSE_READER_RUNBOOK_URL}>the runbook</External>{' '}
            (“Rotate the secret”). That line copies a sign-in header built from the secret, not the
            plain secret, because a header is the only form Muse can send.
          </>
        ),
        Expires: (
          <>
            Each secret works for 210 days and nothing renews it. The reminder is due at day 180,
            which leaves 30 days to replace it. The date and the reminder are on the{' '}
            {credentialsTab}; record the new date there after replacing it.
          </>
        ),
      }}
    />
  );
}

/** The secret's name in GitHub, and the environment (a named group of settings a job must be let into) that holds it. */
export const CLOUDFLARE_AUDIT_LOG_SECRET = 'CLOUDFLARE_AUDIT_LOG_TOKEN';
export const CLOUDFLARE_AUDIT_LOG_ENVIRONMENT = 'automation';

/**
 * The one line that stores a new token (PowerShell or bash). `gh` asks for
 * the value and hides the paste, so the token is never on a command line, on
 * screen or in the shell's history.
 */
export const CLOUDFLARE_AUDIT_LOG_SET_LINE = `gh secret set ${CLOUDFLARE_AUDIT_LOG_SECRET} --env ${CLOUDFLARE_AUDIT_LOG_ENVIRONMENT} --repo saulpatinojr/HCW-HybridCloudWorks`;

/** The daily workflow whose DNS audit job is the only reader, and so the only test. */
export const CLOUDFLARE_AUDIT_LOG_RUNS_URL =
  'https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/checks-daily.yml';

/** The runbook section on the daily DNS audit: what it reads and what to do when it fails. */
export const CLOUDFLARE_AUDIT_LOG_RUNBOOK_URL =
  'https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/runbooks/edge-dns-verification.md#the-daily-dns-audit';

/** Cloudflare's page for making a token, with the optional expiry step (read 2026-12-30). */
export const CLOUDFLARE_CREATE_TOKEN_DOCS_URL =
  'https://developers.cloudflare.com/fundamentals/api/get-started/create-token/';

/** Cloudflare's page for the audit log read, which lists the permissions it accepts (read 2026-12-30). */
export const CLOUDFLARE_AUDIT_LOG_API_DOCS_URL =
  'https://developers.cloudflare.com/api/resources/accounts/subresources/logs/subresources/audit/methods/list/';

/**
 * The read-only Cloudflare token the daily DNS audit uses. Only that one
 * GitHub job reads it, so it stays in GitHub and is never copied to Key
 * Vault, and the site is given no way to write GitHub's secrets ("never add
 * exposure to make a tab work"). The register row is
 * `gh-cloudflare-audit-log-token`; change the two together.
 */
export function CloudflareAuditLogNote() {
  return (
    <ListedCredential
      intro={
        <>
          A read-only token for a job that runs once a day in GitHub: it reads the account’s audit
          log (Cloudflare’s record of who changed what) and checks every DNS change on the site’s
          zone against a list of expected ones. It holds one permission, Account Settings Read, on
          the one account (
          <External href={CLOUDFLARE_AUDIT_LOG_API_DOCS_URL}>what the read accepts</External>), so
          it can change nothing. The site never reads it.
        </>
      }
      facts={{
        'Stored in': (
          <>
            GitHub, as the secret <code>{CLOUDFLARE_AUDIT_LOG_SECRET}</code> of the{' '}
            <code>{CLOUDFLARE_AUDIT_LOG_ENVIRONMENT}</code> environment. Not in Key Vault, so it is
            not on the Keys tab: only that GitHub job reads it, and a copy here would add a way in
            that nothing needs. A secret of the same name at repository level is a leftover the job
            does not use; remove it if it is still there.
          </>
        ),
        Cost: 'Nothing: a token is not billed, and the daily read runs on the Free plan the account is on.',
        Test: (
          <>
            This page cannot test it, because the site does not hold it. The daily check is the
            test: open <External href={CLOUDFLARE_AUDIT_LOG_RUNS_URL}>the run list</External> and
            look at the DNS audit job. A passing job means the token read the log; a job that says
            the log was not read means the token is missing, expired or revoked (
            <External href={CLOUDFLARE_AUDIT_LOG_RUNBOOK_URL}>the runbook</External>).
          </>
        ),
        Replace: (
          <>
            Make a new token in the Cloudflare dashboard with the same one permission and an end
            date at most a year out (
            <External href={CLOUDFLARE_CREATE_TOKEN_DOCS_URL}>how to make one</External>), then run
            this one line, in PowerShell or bash, and paste the token when it asks:
            <code className="mt-1 block select-all whitespace-pre-wrap break-words rounded-md bg-muted px-2 py-1 text-xs text-foreground">
              {CLOUDFLARE_AUDIT_LOG_SET_LINE}
            </code>
            Start the daily check by hand from the run list to test it, then delete the old token in
            Cloudflare.
          </>
        ),
        Expires: (
          <>
            On the end date set when it was made, at most a year later. Nothing renews it, and the
            daily check fails every day once it has run out. The date and the reminder are on the{' '}
            {credentialsTab}; record the new date there after replacing it.
          </>
        ),
      }}
    />
  );
}

/** Tailscale's Keys page, where an auth key is made and revoked. */
export const TAILSCALE_KEYS_URL = 'https://console.tailscale.com/admin/settings/keys';

/** Tailscale's own page on auth keys: their types, their expiry, and what happens when one expires. */
export const TAILSCALE_AUTH_KEYS_DOCS_URL =
  'https://tailscale.com/docs/features/access-control/auth-keys';

/** The one line (PowerShell) that stores a new auth key in the lab host's vault, read from the clipboard. */
export const TAILSCALE_AUTH_KEY_SET_LINE =
  '(Get-Clipboard -Raw) | ssh hcw-lab "sudo -n /usr/local/sbin/hcw-vault-set vault_tailscale_auth_key"';

/**
 * The key the lab host joins the Tailscale network with (#2140). Only the
 * lab host reads it, so it stays in the lab host's vault and is never copied
 * to Key Vault ("never add exposure to make a tab work"). The register row is
 * `lab-tailscale-auth-key`. Tailscale's facts (1 to 90 days, a one-off key
 * spent on use, a joined device stays joined) are from its auth keys page,
 * read 2026-12-05.
 */
export function TailscaleAuthKeyNote() {
  return (
    <ListedCredential
      intro="A one-time key (an auth key) that lets the lab host join the private network without anyone signing in on it in a browser. It is used once, when the host joins; after that the host stays on the network by itself."
      facts={{
        'Stored in': (
          <>
            The lab host’s own vault, as <code>vault_tailscale_auth_key</code>. Not in Key Vault, so
            it is not on the Keys tab: only the lab host reads it, and a copy here would add a way
            in that nothing needs.
          </>
        ),
        Cost: 'Nothing: auth keys come with every Tailscale plan.',
        Test: (
          <>
            This page cannot test it, because the site does not hold it. The Test on this card is
            the check that matters: it says whether the lab host is connected.
          </>
        ),
        Replace: (
          <>
            Only when the lab host has to join again (a rebuilt host, or a host removed from the
            network). Make a one-off, pre-approved key on{' '}
            <External href={TAILSCALE_KEYS_URL}>Tailscale’s Keys page</External>, copy it, then in
            PowerShell run <code>{TAILSCALE_AUTH_KEY_SET_LINE}</code> and run the lab host’s
            playbook again.
          </>
        ),
        Expires: (
          <>
            An auth key runs out after 1 to 90 days, and a one-off key as soon as it is used, but
            the host it let in stays on the network (
            <External href={TAILSCALE_AUTH_KEYS_DOCS_URL}>Tailscale’s page</External>). So nothing
            is waiting on it and it has no reminder; its row is on the {credentialsTab}.
          </>
        ),
      }}
    />
  );
}

/**
 * The Agent Vault's four lab-host keys, on its card. The line that replaces
 * each is on its Keys tab row, so it is written once.
 */
export function AgentVaultKeysNote() {
  return (
    <ListedCredential
      intro={`${listWords(AGENT_VAULT_REFERENCES.map((item) => item.label))}. Only the lab host reads them.`}
      facts={{
        'Stored in': (
          <>
            The lab host’s own vault, as{' '}
            {AGENT_VAULT_REFERENCES.map((item, index) => (
              <React.Fragment key={item.secret}>
                {index > 0 ? ', ' : null}
                <code>{item.secret}</code>
              </React.Fragment>
            ))}
            . Not in Key Vault: a copy here would add a way in that nothing needs.
          </>
        ),
        Cost: 'Nothing: you make these yourself.',
        Test: 'Not one by one, because the site does not hold them. The lab host will not start the vault without Koda’s, Claude’s and its own, so a passed Test on this card shows those three are there. It does not show that each agent has the matching value. Gemini’s is optional and is not covered by the Test.',
        Replace: (
          <>
            Open the key’s row on the <Internal to={tabHref('keys')}>Keys tab</Internal> and copy
            its line.
          </>
        ),
        Expires: (
          <>
            They do not expire. Replace one if it may have leaked. Each has a row on the{' '}
            {credentialsTab}.
          </>
        ),
      }}
    />
  );
}

/** The runbook for the agent keys: what each can reach, how to make, rotate and revoke it. */
export const AGENT_KEYS_RUNBOOK_URL =
  'https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/runbooks/agent-content-api.md';

/**
 * An agent key's own tab on the Agents page, where it is made, switched,
 * rotated and revoked (it was on the AI engine until #1905).
 */
export { agentKeyTabHref };

/** The Agents page's name, from the nav registry. */
const AGENTS_LABEL = navItemById('agents').label;

/**
 * One agent key the site issues itself (agentKeys.js lists them). The site
 * makes the key, shows it once, and keeps only a hash in its database; its
 * tab on the Agents page is where it is made, switched, rotated and revoked.
 * The register row is `agent-key-<id>`.
 *
 * @param {{ agent: { id: string, displayName: string, switchesOnWhenMade: true|string[] } }} props
 */
export function AgentKeyNote({ agent }) {
  const tab = (
    <Internal to={agentKeyTabHref(agent.id)}>
      {AGENTS_LABEL} → {agent.displayName}
    </Internal>
  );
  return (
    <ListedCredential
      intro={
        <>
          {agent.description ||
            'A key this site makes for an outside agent, so it can call the site’s agent API and the admin routes this key’s switches open.'}{' '}
          It has its own record, switches and audit trail, apart from every other agent key.{' '}
          {agent.switchesOnWhenMade === true
            ? 'Its key started with every switch on.'
            : `A new key starts with only ${listWords(agent.switchesOnWhenMade || []) || 'nothing'} on; anything more is yours to turn on.`}
        </>
      }
      facts={{
        'Stored in': (
          <>
            The site’s own database, as a fingerprint (a SHA-256 hash) in <code>admin_config</code>,
            never the key itself. Not in Key Vault, so it is not on the Keys tab: the site does not
            use this key, it only checks it. The key is shown once, on {tab}, when it is made.
          </>
        ),
        Cost: 'Nothing: the site makes the key itself, and no outside service bills for it.',
        Test: (
          <>
            This page cannot test it, because the site keeps only a fingerprint. Open {tab}: it
            shows whether the key is active and when it was last used, and the client’s first call
            to <code>/status</code> answers with this key’s name.
          </>
        ),
        Replace: (
          <>
            Press Rotate key on {tab} and paste the new key (shown once) where the old one was kept.
            The old key stops working on its next request. Revoke key there switches it off
            altogether. The steps are in{' '}
            <External href={AGENT_KEYS_RUNBOOK_URL}>the runbook</External>.
          </>
        ),
        Expires: (
          <>
            It does not expire by itself. The house rule is to replace it every 180 days; the date
            and the reminder are on the {credentialsTab}.
          </>
        ),
      }}
    />
  );
}

/**
 * The sign-in Terraform runs with. No secret exists, so this box is here for
 * the other half of the question a card answers: what the sign-in can reach.
 * Since #1763 that includes one Microsoft Graph permission, because
 * Terraform manages Muse's app registration through Microsoft Graph. The
 * register row is `tfc-azure-dynamic-credentials`.
 */
export function TerraformRunIdentityNote() {
  return (
    <ListedCredential
      intro={
        <>
          How Terraform, the tool that builds this estate’s Azure resources, signs in when a run
          plans or applies: as the identity <code>id-plat-terraform-prod-cus-01</code>. It manages
          the Azure resources in the three subscriptions, and it holds one permission on Microsoft
          Graph (the API that directory entries are managed through),{' '}
          <External href={GRAPH_OWNED_BY_DOCS_URL}>Application.ReadWrite.OwnedBy</External>: it can
          create app registrations and change or delete only the ones it owns, which today is
          Muse’s.
        </>
      }
      facts={{
        'Stored in': (
          <>
            Nowhere: there is no password or key. HCP Terraform proves who it is to Microsoft Entra
            with a short-lived token for each run, so it is not on the Keys tab and there is nothing
            to leak. The trust is listed with the other keyless sign-ins in{' '}
            <External href={KEYLESS_SIGN_INS_URL}>the standards page</External> (“Why OIDC
            federation means zero long-lived cloud credentials”).
          </>
        ),
        Cost: 'Nothing: neither the sign-in nor the Graph permission is billed.',
        Test: (
          <>
            This page cannot test it. Every run on{' '}
            <External href={TFC_AZURE_RUNS_URL}>the workspace’s Runs page</External> is the test: a
            plan that finishes means the sign-in worked. The runbook’s first step has a read-only
            line that prints the Graph permissions it holds (
            <External href={MUSE_READER_RUNBOOK_URL}>the runbook</External>).
          </>
        ),
        Replace: (
          <>
            Nothing to replace. To take the Graph permission away, use the line under “Revoke it” in{' '}
            <External href={MUSE_READER_RUNBOOK_URL}>the runbook</External>; Terraform then can no
            longer manage Muse’s app registration.
          </>
        ),
        Expires: (
          <>It does not expire. Its row is on the {credentialsTab}, marked as renewing itself.</>
        ),
      }}
    />
  );
}
