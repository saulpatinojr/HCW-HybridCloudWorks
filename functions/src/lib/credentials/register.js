/**
 * The credential register: every credential the site, its workflows and the
 * lab host use, by NAME AND METADATA ONLY (#1026, owner approval 2026-10-08).
 *
 * ## Why one list
 *
 * The estate keeps credentials in a dozen places, and until now each place
 * knew only about itself: the Keys tab knew Key Vault, the Hybrid Lab card
 * knew the Coder tokens, a runbook knew the lab agent's certificate expires
 * after 730 days, TODO.md knew the Static Web Apps deployment token should be
 * reset every 90. Nothing could answer "what expires next, and is anything
 * renewing it". This list is that answer's input; `status.js` turns it and the
 * live dates into an age, an expiry and a state, Admin → Integrations →
 * Credentials shows it, and `reminders.js` turns the hand-only ones into rows
 * on the reminders sheet.
 *
 * ## What an entry is
 *
 *   id            stable, lower-case kebab, at most 53 characters, because a
 *                 reminder's id is `credential-<id>` and the sheet allows 64
 *   name          what the credential is called IN ITS STORE: the secret,
 *                 variable, vault key or file, so the owner can find it there
 *   store         one of CREDENTIAL_STORES below: where it lives
 *   consumer      what uses it
 *   issuer        who issues it: a vendor, a system, or this estate
 *   renewal       RENEWAL below: whether anything renews it
 *   lifetimeDays  where a fixed policy exists, the days between rotations:
 *                 a vendor's expiry or a rotation rule; null where none does
 *   source        where live dates come from (`status.js` resolveLive):
 *                 `secret` a Key Vault name in admin_config/secret_state,
 *                 `coder` a token the lab host reports in
 *                 admin_config/coder_automation, `mcpServer` an mcp_servers
 *                 document. Absent means only an owner-recorded date exists.
 *   rotate        one sentence on how it is rotated, for the reminder
 *
 * NEVER A VALUE. Nothing here, and nothing built from it, reads, holds or
 * returns a credential. The live sources are read for dates and states by
 * field name (`status.js`), and the one document this feature writes,
 * admin_config/credential_register, holds a date per credential.
 *
 * ## The Key Vault part cannot drift from the Keys tab
 *
 * Its rows are not written out here: they are BUILT from secret-catalog.js,
 * the list the Keys tab seeds and CI holds to the `infra/` module, with the
 * metadata below added by secret name. register.test.js holds the metadata to
 * exactly the catalogue's names, so a secret added to (or retired from) the
 * catalogue fails CI until the register says who issues it and whether
 * anything renews it.
 *
 * ## Where the rest came from
 *
 * docs/standards/required-inputs.md (§4.1 HCP Terraform, §4.3 the Actions and
 * Agents secrets, §4.4 environments, §4.7 the lab host),
 * docs/standards/variables-and-secrets.md, the `secrets.*` the workflows in
 * .github/workflows read, lab-host/README.md and the lab host roles' READMEs
 * (the 730-day certificates, the Coder rotation credential), TODO.md's
 * accepted risk for #834 (the 90-day deployment-token reset), and the MCP
 * servers that keep tokens (lib/ai/mcp-oauth.js, lib/timers/plaud-token.js).
 * Identifiers that are not credentials are left out, except in Key Vault,
 * where the register mirrors the catalogue whole.
 */

import { SECRET_CATALOG } from "../secret-catalog.js";
import { AGENT_KEYS } from "../agent-content/agent-keys.js";
import { EXPECTED_UNRESOLVED } from "../expected-unresolved.js";

/**
 * Where a credential lives, in the order the tab lists them. `label` is what
 * the tab shows as the group heading.
 */
export const CREDENTIAL_STORES = Object.freeze(
  [
    { id: "key-vault", label: "Key Vault kv-site-prod-cus-01" },
    { id: "cosmos", label: "Cosmos mcp_servers" },
    { id: "site-agent-keys", label: "Cosmos admin_config (agent keys, hash only)" },
    {
      id: "site-agentic-worker",
      label: "Cosmos admin_config (Agentic AI worker token, hash only)",
    },
    { id: "site-outlook", label: "Cosmos admin_config (Microsoft calendar sign-ins)" },
    { id: "github-actions", label: "GitHub Actions secret" },
    { id: "github-agents", label: "GitHub Agents secret" },
    {
      id: "github-environment",
      label: "GitHub environment (OIDC, no stored secret)",
    },
    { id: "tfc-azure", label: "HCP Terraform hcw/hcw-azure" },
    { id: "tfc-lab", label: "HCP Terraform hcw/hcw-lab" },
    { id: "azure", label: "Azure Static Web App" },
    { id: "entra", label: "Entra" },
    { id: "docker", label: "Docker Home" },
    { id: "lab-vault", label: "Lab host Ansible Vault" },
    { id: "lab-file", label: "Lab host file" },
    {
      id: "claude-environment",
      label: "Claude cloud environment HCW Network Guy (network secret)",
    },
    {
      id: "owner-computer",
      label: "Owner’s own computer (a file a CLI sign-in writes)",
    },
    { id: "owner", label: "Owner’s password manager" },
  ].map(Object.freeze),
);

/**
 * Whether anything renews a credential.
 *
 *   self        nothing is stored to rotate: a federated or managed identity,
 *               or a certificate its server renews itself
 *   automation  a job in this estate renews it (a timer, the lab host)
 *   hand        only the owner can, by minting a new one and storing it
 *   none        not a credential: an identifier or an address that the Key
 *               Vault catalogue keeps beside one. The issue's vocabulary had
 *               the first three; an identifier is none of them, and calling it
 *               "hand" would ask the owner to rotate a chat id.
 */
export const RENEWAL = Object.freeze(["self", "automation", "hand", "none"]);

/**
 * The rotation rule for a hand-only credential whose issuer sets no expiry.
 *
 * The issue names Anthropic, the Telegram bot token, the two GitHub App
 * private keys and the Coder GitHub OAuth secret as credentials no API can
 * renew, and asks for a reminder for each; none of them expires, so a
 * reminder needs a rule to be due by. 180 days is that rule: the owner's
 * decision of 2026-10-09, on the review of #1039, which had proposed a year.
 * It lives here, in one constant, so changing it is one line.
 */
export const HAND_ROTATION_DAYS = 180;

/** The Static Web Apps deployment token's reset rule: TODO.md, accepted risk for #834. */
export const SWA_TOKEN_RESET_DAYS = 90;

/** The lab host's generated certificates: `labs_agent_certificate_days`, `vault_certificate_days`. */
export const LAB_CERTIFICATE_DAYS = 180;

/** What the lab host mints: a 90-day status token, a year-long rotation credential (lab-host/README.md). */
export const CODER_STATUS_TOKEN_DAYS = 90;
export const CODER_ROTATION_CREDENTIAL_DAYS = 365;

/**
 * The visitor accounts' tokens (ADR 0065): the owner makes each with
 * `--lifetime 1y` (docs/runbooks/labs-host.md, "Opening the visitor labs: the
 * owner's steps"). Coder ends it on that day, and visitor labs stop with it, so
 * this one is a deadline.
 *
 * The reminder starts with the token. While a token's setting is on the list of
 * secrets still waiting for the owner (expected-unresolved.js), it does not
 * exist, and a reminder to renew it would ask for something that cannot be
 * done. Taking it off that list, in the pull request after it is pasted, is
 * what starts the reminder.
 */
export const CODER_VISITOR_TOKEN_DAYS = 365;

const visitorTokenLifetime = (setting) => (EXPECTED_UNRESOLVED.has(setting) ? null : CODER_VISITOR_TOKEN_DAYS);

/** How the owner replaces one visitor account's token, the same for both. */
const visitorTokenRotation = (account) =>
  `Make a new token for ${account} in Coder (docs/runbooks/labs-host.md, "Opening the visitor labs: the owner's steps"), paste it on Integrations → Keys, wait until its light is green, press Test on the Hybrid Lab card, then delete the old token in Coder.`;

/**
 * How long a `claude setup-token` token lasts: one year, the issuer's own
 * expiry (https://code.claude.com/docs/en/authentication.md, "Generate a
 * long-lived token", read 2026-11-14). After it, every `@claude` run fails
 * at sign-in, so this one is a deadline, not a rotation habit.
 */
export const CLAUDE_CODE_OAUTH_TOKEN_DAYS = 365;

/**
 * The Cloudflare admin token's lifetime (#1905): the owner sets a one-year
 * expiry when making it, under "Token expiration" on Cloudflare's page for
 * creating a token
 * (https://developers.cloudflare.com/fundamentals/api/get-started/create-token/).
 * Cloudflare sets no expiry of its own, so this is the owner's choice, and
 * after it the Networking page stops working until a new token is pasted.
 */
export const CLOUDFLARE_ADMIN_TOKEN_DAYS = 365;

/**
 * The Cloudflare audit-log token's lifetime: the owner makes it "with an end
 * date at most a year out" (docs/standards/required-inputs.md, §4.3), so a
 * year is the longest it can last. Cloudflare sets no expiry of its own: the
 * step is optional, and its choices are "No expiration, 7 days, 30 days, 90
 * days, 1 year, or Custom"
 * (https://developers.cloudflare.com/fundamentals/api/get-started/create-token/,
 * step 8, read 2026-12-30). After the end date the daily DNS audit fails
 * every day until a new token is set, so this is a deadline. A token made
 * with a shorter end date stops on that date, earlier than this reminder.
 */
export const CLOUDFLARE_AUDIT_LOG_TOKEN_DAYS = 365;

/**
 * When Muse's Azure secret is due for rotation: `muse_reader_secret_days`
 * in infra/muse-reader.tf, which that file sets to the hand-rotation rule
 * above. Each secret keeps working for `MUSE_READER_GRACE_DAYS` more, so
 * the reminder comes 30 days before Muse would be locked out.
 * register.test.js holds both to the Terraform.
 */
export const MUSE_READER_ROTATION_DAYS = HAND_ROTATION_DAYS;
export const MUSE_READER_GRACE_DAYS = 30;

const KEYS_TAB_ROTATION =
  "Mint a new one from the issuer, paste it on Integrations → Keys, then revoke the old one.";

/**
 * The Key Vault metadata, by secret name. Every name the catalogue declares,
 * and no other: register.test.js holds the two to the same set.
 */
const KEY_VAULT_METADATA = Object.freeze({
  "GEMINI-API-KEY": {
    issuer: "Google AI Studio",
    consumer: "AI router, only where the owner chooses it",
    renewal: "automation",
    rotate:
      "Automated: scripts/roll-cloud-credentials.mjs --target gemini. Manual: mint in Google AI Studio or GCP API Keys, paste on Integrations → Keys, then revoke the old one.",
  },
  "ANTHROPIC-API-KEY": {
    issuer: "Anthropic Console",
    consumer: "AI router",
    lifetimeDays: HAND_ROTATION_DAYS,
  },
  "OPENAI-API-KEY": { issuer: "OpenAI", consumer: "AI router" },
  "NVIDIA-API-KEY": {
    issuer: "NVIDIA API Catalog",
    consumer: "AI router, content features only",
  },
  "ELEVENLABS-API-KEY": { issuer: "ElevenLabs", consumer: "Podcast, Listen & Learn and article voices; intro music; YouTube videos to text" },
  "AZURE-SPEECH-KEY": {
    issuer: "Azure AI Speech",
    consumer: "Listen & Learn spare narrator, not set up on purpose",
  },
  // Firecrawl is a paid service here (owner, 2026-11-25, #1848). The vendor
  // sets no expiry: "Firecrawl API keys do not have permissions or an expiry
  // date" (https://docs.firecrawl.dev/firecrawl-for-platforms, read
  // 2026-11-25). So the reminder uses the owner's rule for a hand-renewed
  // credential that never expires, which is also the 180 days
  // docs/security/credential-rotation-schedule.md gives this key.
  "FIRECRAWL-API-KEY": {
    issuer: "Firecrawl (dashboard, API Keys)",
    consumer:
      "Blog listings timer: finds new articles on blog pages that have no feed; and the Firecrawl tool server on the AI Engine page, when switched on",
    lifetimeDays: HAND_ROTATION_DAYS,
    rotate:
      "Make a new key at firecrawl.dev/app/api-keys, paste it on Integrations → Keys, press Test on the Firecrawl card, then delete the old key at Firecrawl.",
  },
  "REPLICATE-API-KEY": { issuer: "Replicate", consumer: "Post cover images" },
  "PUBLER-API-KEY": { issuer: "Publer", consumer: "Social publishing" },
  "PUBLER-WORKSPACE-ID": {
    issuer: "Publer",
    consumer: "Social publishing",
    renewal: "none",
  },
  "RESEND-API-KEY": {
    issuer: "Resend",
    consumer: "Newsletter list and sending; Speaking email intake receipts",
  },
  "LINKIE-API-KEY": { issuer: "Linkie", consumer: "Link-in-bio page" },
  "TELEGRAM-BOT-TOKEN": {
    issuer: "Telegram BotFather",
    consumer: "Approvals, alerts and reminders on Telegram",
    lifetimeDays: HAND_ROTATION_DAYS,
    // The catalogue's own warning, which a rotation must not miss.
    rotate:
      "Revoke and reissue it in BotFather, paste it on Integrations → Keys, then press Connect on Integrations → Setup, on the card Messages to you: a new token makes Telegram forget where this site listens.",
  },
  "TELEGRAM-CHAT-ID": {
    issuer: "Telegram",
    consumer: "Approvals, alerts and reminders on Telegram",
    renewal: "none",
  },
  "PODBEAN-CLIENT-ID": {
    issuer: "Podbean",
    consumer: "Podcast publishing",
    renewal: "none",
  },
  "PODBEAN-CLIENT-SECRET": {
    issuer: "Podbean",
    consumer: "Podcast publishing",
    rotate:
      "Rotate it by hand in Podbean's developer portal (developers.podbean.com), then paste the new secret on Integrations → Keys.",
  },
  "STREAMYARD-API-KEY": {
    issuer: "StreamYard",
    consumer:
      "StreamYard On-Air webinar registrants, newsletter sync and Telegram alerts",
  },
  // The Community Days developer key (#1823, ADR 0045). Stored in Key Vault
  // because the site's own code reads it (lib/community-days/client.js).
  // Hand-renewed: the owner makes it on the vendor's developers page and no
  // API renews it. The vendor's documentation says a key can expire but not
  // after how long (https://api.communitydays.org/v1/openapi-events.json,
  // the 401 answer, read 2026-11-24). The owner read the real expiry on the
  // "Your keys" tab of the vendor's developers page on 2026-11-24: six
  // months after the day the key is made. Six months is 181 to 184 days, so
  // 180 keeps the reminder on the early side; that page is behind the
  // owner's sign-in, so there is no public page to link for the number.
  "COMMUNITY-DAYS-API-KEY": {
    issuer: "Community Days (developers page, Your keys)",
    consumer:
      "Speaking page, Future Events: reads the list of events with an open call for speakers, and the owner’s talks",
    lifetimeDays: 180,
    rotate:
      "Make a new key on the Community Days developers page (Your keys), paste it on Integrations → Keys, press Test on the Community Days card, then delete the old key on that page. The key can change your events there, so delete the old one the same day.",
  },
  "YOUTUBE-API-KEY": {
    issuer: "Google Cloud",
    consumer: "Listen & Learn “watch next” links",
    renewal: "automation",
    rotate:
      "Automated: scripts/roll-cloud-credentials.mjs --target youtube. Manual: mint in Google Cloud Console Credentials, paste on Integrations → Keys, then revoke the old one.",
  },
  "PLAUD-EMBEDDED-CLIENT-ID": {
    issuer: "Plaud Embedded",
    consumer: "Recording Hub upload transcription",
    renewal: "none",
  },
  "PLAUD-EMBEDDED-API-KEY": {
    issuer: "Plaud Embedded",
    consumer: "Recording Hub upload transcription",
  },
  // The id half of an access key pair: not secret, but it changes whenever
  // the secret half does, so it is rotated with it rather than never.
  "AWS-ACCESS-KEY-ID": {
    issuer: "AWS IAM",
    consumer: "Cloud price comparison (AWS)",
    renewal: "automation",
    rotate:
      "Automated: scripts/roll-cloud-credentials.mjs --target aws. Manual: create in AWS IAM console, paste on Integrations → Keys, then delete the old one.",
  },
  "AWS-SECRET-ACCESS-KEY": {
    issuer: "AWS IAM",
    consumer: "Cloud price comparison (AWS)",
    renewal: "automation",
    rotate:
      "Automated: scripts/roll-cloud-credentials.mjs --target aws. Manual: create in AWS IAM console, paste on Integrations → Keys, then delete the old one.",
  },
  "GCP-BILLING-API-KEY": {
    issuer: "Google Cloud",
    consumer: "Cloud price comparison (Google)",
    renewal: "automation",
    rotate:
      "Automated: scripts/roll-cloud-credentials.mjs --target billing. Manual: mint in Google Cloud Console Credentials, paste on Integrations → Keys, then revoke the old one.",
  },
  "QLTY-API-TOKEN": {
    issuer: "Qlty",
    consumer: "Code and Security tab on the Health page",
  },
  "AIKIDO-CLIENT-ID": {
    issuer: "Aikido",
    consumer: "Security findings tab on the Health page",
    renewal: "none",
  },
  "AIKIDO-CLIENT-SECRET": {
    issuer: "Aikido",
    consumer: "Security findings tab on the Health page",
    // Aikido states no expiry for an API app's secret, so the house rule.
    lifetimeDays: HAND_ROTATION_DAYS,
    rotate:
      "Create a new secret for the private API app in Aikido (Settings → Integrations → API), paste it on Integrations → Keys, press Test on the Aikido card, then revoke the old one.",
  },
  "CF-ORIGIN-SECRET": {
    issuer: "This estate, shared with Cloudflare",
    consumer: "Origin lock for public form submissions",
    rotate:
      "Change it here and in the hcw-azure workspace variable cloudflare_origin_secret together: until both match, public submissions are refused.",
  },
  "CLIENT-IP-SALT": {
    issuer: "This estate (generated)",
    consumer: "Visitor rate limits",
    rotate: "Press Generate on Integrations → Keys. Every rate limit resets.",
  },
  // Speaking email intake (#2163): a value the owner makes and types into two
  // places (Integrations → Keys and the inbound mail service). Nothing issues
  // it and it never expires, so, like the preview signing secret below, it
  // has no lifetime and no reminder row.
  "SPEAKING-INTAKE-SECRET": {
    issuer: "This estate (made by the owner)",
    consumer: "Speaking email intake (the inbound mail service sends it)",
    rotate:
      "Make a new random value, paste it on Integrations → Keys, then put the same value in the mail service's forwarding header. Emails are refused between the two steps.",
  },
  "PREVIEW-SIGNING-SECRET": {
    issuer: "This estate (generated)",
    consumer: "Private preview links",
    rotate:
      "Press Generate on Integrations → Keys. Every preview link already shared stops working.",
  },
  "CODER-URL": {
    issuer: "Lab host",
    consumer: "Labs card and lab panes",
    renewal: "none",
  },
  "CODER-STATUS-TOKEN": {
    issuer: "Coder on the lab host",
    consumer: "Labs card: templates and the running count",
    // The lab host renews it (2026-10-08, lib/labs/coder-automation.js), and
    // says when the token it handed over expires.
    renewal: "automation",
    lifetimeDays: CODER_STATUS_TOKEN_DAYS,
    coder: "statusToken",
    rotate:
      'The lab host renews it daily once its rotation credential is seeded; by hand, mint one as lab-host/README.md, "The status token for the site", says and paste it on Integrations → Keys.',
  },
  // The two visitor accounts' tokens (ADR 0065). By hand and not `automation`:
  // the lab host renews only the status token, and only an Owner of Coder can
  // make a token for another account.
  "CODER-BROKER-TOKEN": {
    issuer: "Coder on the lab host",
    consumer:
      "Visitor lab sessions, first place: makes and deletes the workspaces of the Coder account hcw-visitor-1 and the visitors’ keys to them, and the clean-up timer",
    lifetimeDays: visitorTokenLifetime("CODER_BROKER_TOKEN"),
    rotate: visitorTokenRotation("hcw-visitor-1"),
  },
  "CODER-BROKER-TOKEN-2": {
    issuer: "Coder on the lab host",
    consumer:
      "Visitor lab sessions, second place: the same for the Coder account hcw-visitor-2",
    lifetimeDays: visitorTokenLifetime("CODER_BROKER_TOKEN_2"),
    rotate: visitorTokenRotation("hcw-visitor-2"),
  },
  "TURNSTILE-SECRET-KEY": {
    issuer: "Cloudflare Turnstile",
    consumer: "Landing Zone Builder “Validate on the lab”",
    rotate:
      "Rotate it in the widget’s settings in the Cloudflare dashboard and paste it on Integrations → Keys.",
  },
  // Hand-rotated like the other vendor keys without a rule: the issue's list
  // of rule-bearing hand credentials (#1026) is held to eight by
  // register.test.js, and a read-only analytics token is not one of them.
  "CLOUDFLARE-ANALYTICS-TOKEN": {
    issuer: "Cloudflare user API tokens",
    consumer: "Ambassador page monthly audience figure (page views)",
    rotate:
      "Mint a new read-only token (Account Analytics: Read) under My Profile → API Tokens in the Cloudflare dashboard, paste it on Integrations → Keys, then revoke the old one.",
  },
  // The Networking page's token (#1905): account-owned, limited to the two
  // managed zones (the site's and, since #1911, the lab's), made with a
  // one-year expiry, so its reminder is dated by that.
  "CLOUDFLARE-ADMIN-TOKEN": {
    issuer: "Cloudflare account API tokens",
    consumer:
      "The Networking page and Claude Network Guy: read and change the settings, DNS records, rules and cache of the site's zone and the lab zone; and the daily rate limit check (checkCloudflareRateLimit, #1918), which only reads the site zone's rate limiting rules",
    lifetimeDays: CLOUDFLARE_ADMIN_TOKEN_DAYS,
    rotate:
      "Make a new account-owned token for the site's zone and the lab zone (Manage account → Account API tokens in the Cloudflare dashboard, same permissions and the same two zones, one-year expiry), paste it on Integrations → Keys, press Test on the Cloudflare card, then delete the old token there.",
  },
  // Tailscale's read-only OAuth client (#2140). Tailscale sets no expiry on
  // an OAuth client: its secret "can be used to generate access tokens
  // indefinitely until it is revoked"
  // (https://tailscale.com/docs/reference/trust-credentials, read
  // 2026-12-05). So the owner's rule for a hand-renewed credential that
  // never expires, as for Aikido's API app.
  "TAILSCALE-CLIENT-ID": {
    issuer: "Tailscale (admin console, Trust credentials)",
    consumer: "Tailscale card on Integrations → Services: the private network's device count and the lab host's state",
    renewal: "none",
  },
  "TAILSCALE-CLIENT-SECRET": {
    issuer: "Tailscale (admin console, Trust credentials)",
    consumer: "Tailscale card on Integrations → Services: the private network's device count and the lab host's state",
    lifetimeDays: HAND_ROTATION_DAYS,
    rotate:
      "Make a new OAuth client with the Devices Core read scope (Tailscale admin console → Settings → Trust credentials), paste its client ID and secret on Integrations → Keys, press Test on the Tailscale card, then revoke the old client there.",
  },
  // The owner's Bee (ADR 0058). Bee publishes no lifetime for a token, so the
  // owner's rule for a hand-renewed credential; the collector says on Telegram
  // when Bee refuses it sooner.
  "BEE-API-TOKEN": {
    issuer: "Bee (made by signing in with Bee's own command-line tool)",
    consumer:
      "The Second Brain's Bee view and its timer, and the Bee card on Integrations → Services: read voice notes and conversations",
    lifetimeDays: HAND_ROTATION_DAYS,
    rotate:
      "Sign in again with Bee's command-line tool (docs/runbooks/bee.md has the lines), paste the new token on Integrations → Keys, press Test on the Bee card, then remove the old sign-in in the Bee app.",
  },
  // The agents' shared notes (ADR 0057). The owner makes it, so nothing
  // expires it: the owner's rule for a hand-renewed credential. The lab host's
  // copy is its own row (lab-agent-notes-site-key), and both change together.
  "AGENT-NOTES-SITE-KEY": {
    issuer: "The owner (made in the password manager)",
    consumer:
      "The Agent Vault page and its card on Integrations → Services: read the agents' notes, write in From Owner/, pause an agent",
    lifetimeDays: HAND_ROTATION_DAYS,
    rotate:
      "Make 48 new letters and digits in the password manager. Set them on the lab host first (the lab-agent-notes-site-key row has the line), then paste the same value on Integrations → Keys and press Test on the Agent Vault card.",
  },
});

/** The Key Vault metadata's names, for register.test.js. */
export const KEY_VAULT_METADATA_NAMES = Object.freeze(
  Object.keys(KEY_VAULT_METADATA),
);

/** `kv-` and the secret's name in lower case: `kv-anthropic-api-key`. */
export const keyVaultCredentialId = (secret) =>
  `kv-${String(secret).toLowerCase()}`;

/**
 * One register row per catalogue secret, in the catalogue's order. A secret
 * the metadata does not name still gets a row, with the issuer unknown,
 * rather than leaving the register; the test is what refuses that state.
 */
function keyVaultEntries() {
  return SECRET_CATALOG.map((entry) => {
    const meta = KEY_VAULT_METADATA[entry.secret] ?? {};
    const renewal = meta.renewal ?? "hand";
    return {
      id: keyVaultCredentialId(entry.secret),
      name: entry.secret,
      store: "key-vault",
      consumer: meta.consumer ?? entry.label,
      issuer: meta.issuer ?? "Unknown",
      renewal,
      lifetimeDays: meta.lifetimeDays ?? null,
      source: meta.coder
        ? { secret: entry.secret, coder: meta.coder }
        : { secret: entry.secret },
      rotate: meta.rotate ?? (renewal === "none" ? null : KEYS_TAB_ROTATION),
    };
  });
}

/**
 * Everything outside Key Vault. Grouped by store, in CREDENTIAL_STORES order.
 * `lifetimeDays` is set only where a rule exists; the reminder-bearing ones
 * are the issue's list, each a `hand` credential with a rule.
 */
const OTHER_ENTRIES = [
  // ── Cosmos mcp_servers: OAuth tokens kept on the server documents ───────
  {
    id: "mcp-plaud",
    name: "mcp_servers/plaud (OAuth token pair)",
    store: "cosmos",
    consumer: "Recording Hub Plaud library; podcast scripts from recordings",
    issuer: "Plaud",
    // refreshPlaudToken, every 12 hours (lib/timers/plaud-token.js).
    renewal: "automation",
    lifetimeDays: null,
    source: { mcpServer: "plaud" },
    rotate:
      "Renewed every 12 hours; if it lapses, reconnect on the Recording Hub’s Connect tab.",
  },
  {
    id: "mcp-replicate",
    name: "mcp_servers/replicate-mcp (OAuth Connect)",
    store: "cosmos",
    consumer: "Replicate MCP tools in the AI Engine",
    issuer: "Replicate",
    renewal: "automation",
    lifetimeDays: null,
    source: { mcpServer: "replicate-mcp" },
    rotate:
      "Refreshed before it expires; if a refresh fails, press Connect on its card under AI Engine → MCP Servers.",
  },
  {
    id: "mcp-hostinger",
    name: "mcp_servers/hostinger-mcp (OAuth Connect)",
    store: "cosmos",
    consumer: "Hostinger MCP tools in the AI Engine",
    issuer: "Hostinger",
    renewal: "automation",
    lifetimeDays: null,
    source: { mcpServer: "hostinger-mcp" },
    rotate:
      "Refreshed before it expires; if a refresh fails, press Connect on its card under AI Engine → MCP Servers.",
  },

  // ── Cosmos admin_config: the Agentic AI worker token (ADR 0052) ─────────
  {
    // The site keeps only the token's SHA-256 under a lookup id, and checks
    // its expiry on every call (lib/agentic/worker-guard.js). The worker
    // computer keeps the value; the site shows it once, when it is made.
    id: "agentic-worker-token",
    name: "admin_config/agentic-worker-token-* (hash only)",
    store: "site-agentic-worker",
    consumer:
      "The Agentic AI worker on the owner's own computer: it claims caption jobs and sends back answers (agentic/v1 routes)",
    issuer: "This site (Integrations → Services → Gen AI → Agentic AI)",
    renewal: "hand",
    // The site refuses a token 180 days after it was made (TOKEN_LIFETIME_DAYS in lib/agentic/tokens.js).
    lifetimeDays: 180,
    rotate:
      "Press Replace for the worker on the Agentic AI card (a super admin; the new token is shown once, and the old one stops at once). On the worker's computer run node \"$env:LOCALAPPDATA\\HCW\\agentic-worker\\app\\index.js\" store-token, which keeps it in Windows Credential Manager (never in a settings file), then record the date here.",
  },

  // ── Cosmos admin_config: the owner's calendar sign-ins ──────────────────
  {
    // A refresh token from the owner's own sign-in (outlook-calendar/store.js).
    // Each use, at least every 15 minutes while it is connected, answers a new
    // one with 90 more days, so nothing here is due by a date.
    id: "outlook-calendar",
    name: "admin_config/outlook_calendar (sign-in to your Outlook calendar)",
    store: "site-outlook",
    consumer: "The Calendar's 15-minute check, which keeps the HCW calendar in your Outlook up to date",
    issuer: "Microsoft (your own sign-in, for the app HCW Calendar)",
    renewal: "automation",
    lifetimeDays: null,
    rotate:
      "Renewed by itself while it is connected. If Outlook signs it out, open Calendar, Your other calendars, and press Connect personal account.",
  },
  {
    // A refresh token from the owner's own sign-in (work-bookings/settings.js),
    // renewed once a day while it is connected (work-bookings/connection.js).
    id: "work-bookings",
    name: "admin_config/work_bookings (sign-in to your business calendar)",
    store: "site-outlook",
    consumer: "The Calendar, which reads the meetings people book with you in Microsoft Bookings",
    issuer: "Microsoft (your own sign-in, for the app HCW Bookings)",
    renewal: "automation",
    lifetimeDays: null,
    rotate:
      "Renewed by itself while it is connected. If Microsoft signs it out, open Calendar, Your other calendars, and press Connect business account.",
  },

  // ── GitHub ──────────────────────────────────────────────────────────────
  {
    id: "gh-tfc-token",
    name: "TFC_TOKEN",
    store: "github-actions",
    // terraform-state-copy.yml (ADR 0048, #2171) reads a TFC_TOKEN too, from
    // the terraform-apply environment, once, to copy the state out of HCP
    // Terraform. It is the same kind of token under the same name; it goes
    // away with HCP Terraform at the cutover, and so does this row.
    // terraform-drift.yml is the one reader that also writes to HCP
    // Terraform: once a day it asks for a plan-only run, which cannot be
    // applied. The others only read.
    consumer:
      "tfc-plan-check.yml; terraform-drift.yml’s daily plan-only run; terraform-state-backup.yml’s daily copy of the state; deploy-functions.yml’s apply-in-flight check; checks-daily.yml (the DNS audit); monitor-deploy-drift.yml; terraform-state-copy.yml (once, from the terraform-apply environment)",
    // Today this is a USER API token, github-ci-plan-check, made 2026-08-30
    // with a one-year expiry (2027-08-30), and not the team token this row
    // used to name. HCP Terraform's token list (GET
    // /api/v2/users/:id/authentication-tokens, read 2026-12-15) shows that
    // user token last used minutes after a deploy-functions run, which
    // points to it being the token in TFC_TOKEN, and no team token in the
    // organisation. A user token carries every right on the owner's HCP
    // Terraform account. A team token needs HCP Terraform's Teams feature,
    // which the organisation does not have (ADR 0005, amendment of
    // 2026-10-07); buying it is the owner's decision, and even then a token
    // for the owners team has owner-level rights. So until then a rotation
    // makes a new user token with an expiry.
    issuer: "HCP Terraform (user API token github-ci-plan-check, full account rights)",
    renewal: "hand",
    lifetimeDays: 365,
    rotate:
      "Make a new user API token with an expiry in HCP Terraform (User settings → Tokens), set it as the TFC_TOKEN secret (and in the terraform-apply environment before a state copy), then delete the old token github-ci-plan-check. If the organisation gets HCP Terraform's Teams feature (ADR 0005), a team token for a team other than owners (Organization Settings → API Tokens → Team Tokens) carries fewer rights and is the better choice.",
  },
  {
    id: "gh-manifest-app-private-key",
    name: "MANIFEST_APP_PRIVATE_KEY",
    store: "github-actions",
    consumer:
      "cloudflare-ranges.yml, lab-supply-chain.yml, publish-content-manifest.yml, publish-lab-image.yml, update-avm-versions.yml, update-learn-catalogue.yml, update-version-floors.yml",
    issuer: "GitHub App (MANIFEST_APP_ID)",
    renewal: "hand",
    lifetimeDays: HAND_ROTATION_DAYS,
    rotate:
      "Generate a new private key on the GitHub App’s settings page, set it as MANIFEST_APP_PRIVATE_KEY, then delete the old key there.",
  },
  {
    // One token, saved under the same name in five repositories: this one
    // and the four add-ons. One row, because one `claude setup-token` run
    // replaces all five and they fall due together (#1727, #1758).
    id: "gh-claude-code-oauth-token",
    name: "CLAUDE_CODE_OAUTH_TOKEN",
    store: "github-actions",
    consumer:
      "claude.yml, here and in the four add-on repositories: an @claude mention starts Claude Code",
    issuer: "Anthropic (claude setup-token, the owner’s Claude subscription)",
    renewal: "hand",
    lifetimeDays: CLAUDE_CODE_OAUTH_TOKEN_DAYS,
    rotate:
      "Run claude setup-token on the owner’s computer, then the one PowerShell line on Integrations → Services → Gen AI → Anthropic → Claude Code, which sets the CLAUDE_CODE_OAUTH_TOKEN secret in this repository and the four add-ons. Test it with an @claude comment.",
  },
  {
    // Only one job reads it: the DNS audit in checks-daily.yml, which runs in
    // the `automation` environment, so the secret is that environment's. A
    // secret of the same name at repository level is a leftover: the job
    // takes the environment's, and nothing else reads the name
    // (scripts/credential-register-workflow-users.test.mjs holds that). The
    // site never holds this token, so it has no Key Vault row; its box is on
    // the Cloudflare card (CloudflareAuditLogNote, ListedCredential.jsx).
    // The permission is Account Settings Read on the one account: Cloudflare
    // lists it among the three the Audit Logs endpoint accepts
    // (https://developers.cloudflare.com/api/resources/accounts/subresources/logs/subresources/audit/methods/list/,
    // read 2026-12-30). Whether it is a user token or an account-owned one
    // is not written down anywhere in this repository, so `issuer` does not
    // say: cloudflare-token-kinds.test.js holds a row that names a kind to
    // one of the two, and a guess here would be a wrong fact on the tab.
    id: "gh-cloudflare-audit-log-token",
    name: "CLOUDFLARE_AUDIT_LOG_TOKEN",
    store: "github-actions",
    consumer:
      "checks-daily.yml (the DNS audit job, which reads it from the automation environment): one read of the Cloudflare account’s audit log a day",
    issuer: "Cloudflare (read-only: Account Settings Read on the one account)",
    renewal: "hand",
    lifetimeDays: CLOUDFLARE_AUDIT_LOG_TOKEN_DAYS,
    rotate:
      "Make a new token in the Cloudflare dashboard with the one permission Account Settings Read on the one account and an end date at most a year out, then run gh secret set CLOUDFLARE_AUDIT_LOG_TOKEN --env automation --repo saulpatinojr/HCW-HybridCloudWorks and paste it when asked. Run the DNS audit from the checks-daily workflow to test it, then delete the old token in Cloudflare.",
  },
  {
    id: "gh-copilot-review-app-private-key",
    name: "COPILOT_REVIEW_APP_PRIVATE_KEY",
    store: "github-agents",
    consumer:
      "copilot-setup-steps.yml: the GitHub MCP server Copilot code review reads with",
    issuer: "GitHub App HCW Copilot Review Reader",
    renewal: "hand",
    lifetimeDays: HAND_ROTATION_DAYS,
    rotate:
      "Generate a new private key on the App’s settings page, store it in the Agents store (docs/runbooks/copilot-code-review-mcp.md, step 4), then delete the old key.",
  },
  // Since #1617 each deploy has its own environment and identity: the
  // frontend signs in through `production` as github_frontend_deploy, and
  // the backend through the reviewed `production-backend` as github_deploy.
  {
    id: "gh-oidc-production",
    name: "environment production → github_frontend_deploy",
    store: "github-environment",
    consumer: "deploy-azure-frontend.yml",
    issuer: "GitHub OIDC, trusted by Entra",
    renewal: "self",
    lifetimeDays: null,
  },
  {
    id: "gh-oidc-production-backend",
    name: "environment production-backend → github_deploy",
    store: "github-environment",
    consumer: "deploy-functions.yml",
    issuer: "GitHub OIDC, trusted by Entra",
    renewal: "self",
    lifetimeDays: null,
  },
  {
    id: "gh-oidc-copilot",
    name: "environment copilot → github_copilot_review",
    store: "github-environment",
    consumer: "copilot-setup-steps.yml (Copilot code review and cloud agent)",
    issuer: "GitHub OIDC, trusted by Entra",
    renewal: "self",
    lifetimeDays: null,
  },
  // Terraform from GitHub (ADR 0048, #2171): two environments, both trusted
  // by the Terraform identity's own federated credentials, which
  // scripts/bootstrap-terraform-state.ps1 adds (not infra/oidc.tf: Terraform
  // does not manage the identity it signs in as). terraform-apply waits for
  // the owner's approval.
  {
    id: "gh-oidc-terraform-plan",
    name: "environment terraform-plan → id-plat-terraform-prod-cus-01",
    store: "github-environment",
    consumer: "terraform-github.yml (plan)",
    issuer: "GitHub OIDC, trusted by Entra",
    renewal: "self",
    lifetimeDays: null,
  },
  {
    id: "gh-oidc-terraform-apply",
    name: "environment terraform-apply → id-plat-terraform-prod-cus-01",
    store: "github-environment",
    consumer: "terraform-github.yml (apply, after approval); terraform-state-copy.yml",
    issuer: "GitHub OIDC, trusted by Entra",
    renewal: "self",
    lifetimeDays: null,
  },

  // ── HCP Terraform ───────────────────────────────────────────────────────
  // The value is the ACCOUNT-OWNED token `hcw` (#1927: its "last used" time
  // matched hcw-azure runs on 2026-11-27), not the user token the docs used
  // to name. It rolls through Cloudflare's account route, which
  // scripts/roll-cloudflare-tokens.mjs takes for the azure target
  // (CLOUDFLARE_TARGETS.azure.owner, cloudflare-roll.js);
  // cloudflare-token-kinds.test.js holds this row to that target.
  // RENEWED BY HAND, on the owner's 180-day rule (#1927, decided on review):
  // nothing schedules scripts/roll-cloudflare-tokens.mjs, and a scheduled roll
  // would need a new stored secret able to roll tokens, which is the owner's
  // call. Cloudflare sets no expiry on an API token unless whoever makes it
  // picks one (`expires_on` is optional when a token is created, Cloudflare's
  // API schema read 2026-11-27). `hcw` has none: the account tokens list,
  // read 2026-11-28, shows no `expires_on` for it. So it takes
  // HAND_ROTATION_DAYS and gets a reminder line.
  // ADR 0048 (#2171): the store moves to the GitHub environments in the
  // cutover pull request, once HCP Terraform is gone; until then both hold it.
  {
    id: "tfc-azure-cloudflare-api-token",
    name: "cloudflare_api_token",
    store: "tfc-azure",
    consumer:
      "Cloudflare provider in infra/: the DNS records, the origin transform rule, and the Web Analytics site (#1923). The account-owned token `hcw`",
    issuer: "Cloudflare account API tokens",
    renewal: "hand",
    lifetimeDays: HAND_ROTATION_DAYS,
    rotate:
      "Run scripts/roll-cloudflare-tokens.mjs --target azure yourself (it rolls the account-owned token `hcw` through Cloudflare's account route, so set CLOUDFLARE_ACCOUNT_ID and a roll token with Account API Tokens Write, and writes the new value to the sensitive workspace variable); or by hand: Manage account → Account API tokens → hcw → Roll, then paste it into the variable. Then record the date here. Once the state is copied out of HCP Terraform (ADR 0048), the same value is also the TF_AZURE_CLOUDFLARE_API_TOKEN secret in the terraform-plan and terraform-apply GitHub environments: change it there too (the roll script writes only the workspace variable).",
  },
  // ADR 0048 (#2171): the store moves to the GitHub environments in the
  // cutover pull request, once HCP Terraform is gone; until then both hold it.
  {
    id: "tfc-azure-cloudflare-origin-secret",
    name: "cloudflare_origin_secret",
    store: "tfc-azure",
    consumer: "Cloudflare origin transform rule",
    issuer: "This estate (the same value as CF-ORIGIN-SECRET)",
    renewal: "hand",
    lifetimeDays: null,
    rotate:
      "Change it with CF-ORIGIN-SECRET, never alone: until both match, public submissions are refused. Once the state is copied out of HCP Terraform (ADR 0048), the same value is also the TF_AZURE_CLOUDFLARE_ORIGIN_SECRET secret in the terraform-plan and terraform-apply GitHub environments: change it there too.",
  },
  {
    id: "tfc-azure-dynamic-credentials",
    name: "TFC_AZURE_RUN_CLIENT_ID (dynamic provider credentials)",
    store: "tfc-azure",
    // Since #1763 it also holds one Microsoft Graph application permission,
    // Application.ReadWrite.OwnedBy, so Terraform can manage Muse's app
    // registration (docs/runbooks/muse-azure-reader.md, "Turn it on" step 1).
    consumer:
      "Every hcw-azure plan and apply: the Azure resources, and through Microsoft Graph the app registrations it owns (Application.ReadWrite.OwnedBy)",
    issuer:
      "HCP Terraform OIDC, trusted by Entra (id-plat-terraform-prod-cus-01)",
    renewal: "self",
    lifetimeDays: null,
  },
  {
    // Muse's read-only Azure access (#1763, infra/muse-reader.tf, ADR 0043).
    // Terraform mints it and keeps it in this workspace's state; the owner
    // copies it into Muse's own vault. Each secret works for 210 days; a new
    // one is made only when the owner raises muse_reader_secret_generation,
    // and nothing reaches Muse until the owner copies it: renewed by hand.
    // Listed on the Services tab's Azure card (MuseReaderNote in
    // ListedCredential.jsx), not on the Keys tab: the site never reads it.
    id: "tfc-azure-muse-reader-secret",
    name: "muse_reader_client_secret (Terraform output; sp-muse-reader-plat-prod-cus-01)",
    store: "tfc-azure",
    consumer:
      "Muse (Koda's runtime): Reader on the application, management and connectivity subscriptions, for alert investigations",
    issuer: "Entra, created by Terraform (azuread_application_password)",
    renewal: "hand",
    // The days until the reminder is DUE, not the days the secret works.
    // status.js adds this number to the recorded date to get the due date
    // and reminders.js puts the reminder on that day. The secret's real
    // expiry is 30 days later: infra/muse-reader.tf sets its end date to
    // muse_reader_secret_days (180) + muse_reader_secret_grace_days (30),
    // https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/infra/muse-reader.tf
    // 210 here would put the reminder on the day Muse is locked out. Entra
    // itself sets no fixed lifetime for a client secret; Microsoft
    // recommends less than twelve months:
    // https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-credentials
    lifetimeDays: MUSE_READER_ROTATION_DAYS,
    rotate:
      "Raise muse_reader_secret_generation by one in hcw-azure, plan and apply, then copy muse_reader_client_secret into Muse's vault; it stops working 30 days after this reminder: docs/runbooks/muse-azure-reader.md.",
  },
  // ADR 0048 (#2171): the store moves to the GitHub environments in the
  // cutover pull request, once HCP Terraform is gone; until then both hold it.
  {
    id: "tfc-lab-hostinger-api-token",
    name: "hostinger_api_token",
    store: "tfc-lab",
    consumer: "infra-lab Hostinger provider",
    issuer: "Hostinger",
    renewal: "hand",
    lifetimeDays: null,
    rotate:
      "Issue a new token in the Hostinger panel and update the sensitive workspace variable. Once the state is copied out of HCP Terraform (ADR 0048), the same value is also the TF_LAB_HOSTINGER_API_TOKEN secret in the terraform-plan and terraform-apply GitHub environments: change it there too (the roll script writes only the workspace variable).",
  },
  // The user token `hcp-terraform-cloudflare-dns`, confirmed 2026-11-28 by
  // the check in docs/runbooks/dns-token-stolen.md (#1927). A user token
  // rolls through the user route, which the lab target takes.
  // RENEWED BY HAND, on the owner's 180-day rule (#1927, decided on review):
  // nothing schedules scripts/roll-cloudflare-tokens.mjs, and a scheduled roll
  // would need a new stored secret able to roll tokens, which is the owner's
  // call. This token DOES have an end date: 2027-11-28 05:59 UTC, read
  // 2026-11-28 from the account audit log's record of the owner's edit that
  // day (`expires_on` on PUT /user/tokens/{id}). The 180-day reminder comes
  // first, so it stays. Cloudflare's "Roll tokens" page
  // (https://developers.cloudflare.com/fundamentals/api/how-to/roll-token/)
  // says a roll keeps the token's access and permissions and does not say
  // whether it keeps the end date, so the rotate line below has the owner
  // check the date on the token's Edit page at each renewal.
  // ADR 0048 (#2171): the store moves to the GitHub environments in the
  // cutover pull request, once HCP Terraform is gone; until then both hold it.
  {
    id: "tfc-lab-cloudflare-api-token",
    name: "cloudflare_api_token",
    store: "tfc-lab",
    consumer:
      "infra-lab lab DNS records. The user token `hcp-terraform-cloudflare-dns` (confirmed 2026-11-28)",
    issuer: "Cloudflare user API tokens",
    renewal: "hand",
    lifetimeDays: HAND_ROTATION_DAYS,
    rotate:
      "Run scripts/roll-cloudflare-tokens.mjs --target lab yourself (it rolls the user token through Cloudflare's user route, with a roll token that holds API Tokens Write, and writes the new value to the sensitive workspace variable); or by hand: My Profile → API Tokens → the token → Roll, then paste it into the variable. Then open the token's Edit page and check its end date (TTL): it was 2027-11-28 when read on 2026-11-28, and on that date the lab's Terraform stops signing in, so if it is near, set a later one there, or make a new token with the same two permissions and zone. Then record the date here. Once the state is copied out of HCP Terraform (ADR 0048), the same value is also the TF_LAB_CLOUDFLARE_API_TOKEN secret in the terraform-plan and terraform-apply GitHub environments: change it there too (the roll script writes only the workspace variable).",
  },

  // ── Azure ───────────────────────────────────────────────────────────────
  {
    id: "azure-swa-deployment-token",
    name: "Static Web App deployment token",
    store: "azure",
    consumer: "deploy-azure-frontend.yml, read just in time for each run",
    issuer: "Azure Static Web Apps",
    renewal: "hand",
    // TODO.md, accepted risk for #834: nothing stores it, so a reset breaks
    // nothing, and the compensating control is a reset every 90 days.
    lifetimeDays: SWA_TOKEN_RESET_DAYS,
    source: { swaReset: true },
    rotate:
      "Reset it on the Static Web App (Manage deployment token, then Reset). Nothing stores it, so the next deploy reads the new one.",
  },

  // ── Entra ───────────────────────────────────────────────────────────────
  {
    id: "entra-github-reader",
    name: "github_reader federated credential (main branch)",
    store: "entra",
    consumer:
      "monitor-functions-registered.yml, monitor-unresolved-secrets.yml, publish-content-manifest.yml",
    issuer: "GitHub OIDC, trusted by Entra",
    renewal: "self",
    lifetimeDays: null,
  },
  {
    id: "entra-function-app-identity",
    name: "func-site-prod-cus-01 managed identity",
    store: "entra",
    consumer: "The API’s reads of Cosmos, Key Vault, Storage and Foundry",
    issuer: "Entra (system-assigned)",
    renewal: "self",
    lifetimeDays: null,
  },
  {
    id: "entra-arc-machine-identity",
    name: "arcs-lab-hybrid-prod-cus-01 managed identity",
    store: "entra",
    consumer: "HashiCorp Vault auto-unseal; the lab host’s Azure Monitor agent",
    issuer: "Azure Arc",
    renewal: "self",
    lifetimeDays: null,
  },

  // ── Docker ──────────────────────────────────────────────────────────────
  {
    id: "docker-oidc-connection",
    name: "OIDC connection publish-lab-image-main",
    store: "docker",
    consumer: "publish-lab-image.yml, Publish to Docker Hub",
    issuer: "Docker, trusting GitHub OIDC",
    renewal: "self",
    lifetimeDays: null,
  },
  {
    // Held in saulpatinojr/HCW-NetworkEyes_App, not in this repository: the
    // one stored credential there (its CLAUDE.md, image contract item 6).
    // 370-registry-cleanup.yml deletes old image tags through the Docker Hub
    // API, which refuses organisation tokens and the OIDC connection for
    // that, so it needs a personal account's token (R-026 step 3 in that
    // repository's REVIEW.md). The owner decided on 2026-12-20 to keep it.
    // A PAT's repository permission covers every repository the account can
    // reach; deleting tags needs "Repo Read, Write, Delete".
    // Expiry: Docker lets a PAT have none (the default) or one up to a year
    // out (https://docs.docker.com/security/access-tokens/personal-access-tokens/,
    // read 2026-12-20). Which was chosen is not recorded, so the owner's
    // 180-day rule applies.
    id: "gh-networkeyes-dockerhub-personal-token",
    name: "DOCKERHUB_PERSONAL_TOKEN",
    store: "github-actions",
    consumer:
      "370-registry-cleanup.yml in HCW-NetworkEyes_App: the weekly prune of old image tags on Docker Hub (the username is the variable DOCKERHUB_PERSONAL_USERNAME)",
    issuer: "Docker Hub (personal access token of the owner's Docker account)",
    renewal: "hand",
    lifetimeDays: HAND_ROTATION_DAYS,
    rotate:
      "In Docker Home (Account settings → Personal access tokens) generate a new token with Repo Read, Write, Delete and an expiry, run gh secret set DOCKERHUB_PERSONAL_TOKEN --repo saulpatinojr/HCW-NetworkEyes_App and paste it at the prompt, run 370 by hand with dry_run ticked to check it signs in, then delete the old token in Docker Home.",
  },

  // ── Lab host: Ansible Vault (/etc/hcw/ansible/vault.yml) ────────────────
  {
    id: "lab-coder-github-oauth-secret",
    name: "vault_coder_oauth2_github_client_secret",
    store: "lab-vault",
    consumer: "Coder learner sign-in with GitHub",
    issuer: "GitHub OAuth app (HybridCloudWorks organisation)",
    renewal: "hand",
    lifetimeDays: HAND_ROTATION_DAYS,
    rotate:
      "Generate a new client secret on the OAuth app, edit the vault key and re-run bootstrap.sh, which recreates the coder container.",
  },
  {
    id: "lab-coder-postgres-password",
    name: "vault_coder_postgres_password",
    store: "lab-vault",
    consumer: "Coder’s PostgreSQL database",
    issuer: "This host (generated)",
    renewal: "hand",
    lifetimeDays: null,
    rotate:
      'ALTER USER first, then the vault edit and a run: lab-host/README.md, "Rotating the PostgreSQL password".',
  },
  // A user token, as scripts/roll-cloudflare-tokens.mjs has always rolled it
  // (the user route); not re-checked against the dashboard in #1927.
  // RENEWED BY HAND on the owner's 180-day rule (#1927): nothing schedules the
  // roll script. This token was made with a one-year end date
  // (docs/standards/required-inputs.md §4.7), so 180 days comes well before it.
  {
    id: "lab-caddy-cloudflare-api-token",
    name: "Caddy CLOUDFLARE_API_TOKEN",
    store: "lab-vault",
    consumer: "Caddy’s DNS-01 certificate renewals",
    issuer: "Cloudflare user API tokens",
    renewal: "hand",
    lifetimeDays: HAND_ROTATION_DAYS,
    rotate:
      "Run scripts/roll-cloudflare-tokens.mjs --target caddy yourself (it rolls the user token and stores the new value with hcw-vault-set); or by hand: roll it in the Cloudflare dashboard, set vault_cloudflare_api_token, and re-run bootstrap.sh. Then record the date here.",
  },
  // The human-verification secret of each tool add-on: one Turnstile widget
  // for each, and none expires. register.test.js holds these rows to the
  // vault keys in lab-host/ansible/group_vars/all.yml.
  {
    id: "lab-addon-migration-turnstile-secret",
    name: "vault_addon_migration_turnstile_secret",
    store: "lab-vault",
    consumer:
      "The migration add-on’s human verification on uploads (hcw-addon-migration, ADR 0035)",
    issuer:
      "Cloudflare (the add-on’s own Turnstile widget, separate from the site’s)",
    renewal: "hand",
    lifetimeDays: null,
    rotate:
      'Rotate it in the widget’s settings, set the vault key with hcw-vault-set and re-run bootstrap.sh, which recreates the container: docs/runbooks/labs-host.md, "Tool add-ons".',
  },
  {
    id: "lab-addon-network-assessment-turnstile-secret",
    name: "vault_addon_network_assessment_turnstile_secret",
    store: "lab-vault",
    consumer:
      "The network assessment add-on’s human verification on uploads (hcw-addon-network-assessment, ADR 0035)",
    issuer:
      "Cloudflare (the add-on’s own Turnstile widget, separate from the site’s)",
    renewal: "hand",
    lifetimeDays: null,
    rotate:
      'Rotate it in the widget’s settings, set the vault key with hcw-vault-set and re-run bootstrap.sh, which recreates the container: docs/runbooks/labs-host.md, "Tool add-ons".',
  },
  {
    id: "lab-addon-cloud-assessment-turnstile-secret",
    name: "vault_addon_cloud_assessment_turnstile_secret",
    store: "lab-vault",
    consumer:
      "The cloud assessment add-on’s human verification on uploads (hcw-addon-cloud-assessment, ADR 0035)",
    issuer:
      "Cloudflare (the add-on’s own Turnstile widget, separate from the site’s)",
    renewal: "hand",
    lifetimeDays: null,
    rotate:
      'Rotate it in the widget’s settings, set the vault key with hcw-vault-set and re-run bootstrap.sh, which recreates the container: docs/runbooks/labs-host.md, "Tool add-ons".',
  },
  {
    id: "lab-addon-cloud-crawler-turnstile-secret",
    name: "vault_addon_cloud_crawler_turnstile_secret",
    store: "lab-vault",
    consumer:
      "The Cloud Crawler add-on’s human verification on uploads (hcw-addon-cloud-crawler, ADR 0035)",
    issuer:
      "Cloudflare (the add-on’s own Turnstile widget, separate from the site’s)",
    renewal: "hand",
    lifetimeDays: null,
    rotate:
      'Rotate it in the widget’s settings, set the vault key with hcw-vault-set and re-run bootstrap.sh, which recreates the container: docs/runbooks/labs-host.md, "Tool add-ons".',
  },
  {
    id: "lab-arc-service-principal-secret",
    name: "vault_arc_service_principal_secret",
    store: "lab-vault",
    consumer: "Arc onboarding, once; deleted when the host reads Connected",
    issuer: "Entra (sp-arc-onboarding-lab-hybrid-prod-cus)",
    renewal: "hand",
    lifetimeDays: null,
    rotate:
      "Minted for one onboarding by scripts/lab/Register-LabArc.ps1, valid for 24 hours, and deleted by its -Connect run.",
  },
  // The one-time key the lab host joins the Tailscale network with (#2140).
  // Only the lab host reads it, so it stays in the lab host's vault and is
  // never copied to Key Vault. Tailscale auth keys expire after 1 to 90 days
  // (90 when none is chosen), and a one-off key as soon as it is used; a
  // device that joined stays joined after its auth key expires
  // (https://tailscale.com/docs/features/access-control/auth-keys, read
  // 2026-12-05). It is needed again only to join afresh (a rebuilt host, or
  // a device removed from the network), so it has no reminder: a reminder
  // would ask the owner to replace a key that nothing is waiting on.
  {
    id: "lab-tailscale-auth-key",
    name: "vault_tailscale_auth_key",
    store: "lab-vault",
    consumer:
      "The lab host joining the Tailscale network: read at the first join or a re-join only",
    issuer: "Tailscale (admin console, Settings → Keys)",
    renewal: "hand",
    lifetimeDays: null,
    rotate:
      'Only when the lab host must join again: make a one-off, pre-approved, tagged auth key on Tailscale\'s Keys page, then (PowerShell, key on the clipboard) (Get-Clipboard -Raw) | ssh hcw-lab "sudo -n /usr/local/sbin/hcw-vault-set vault_tailscale_auth_key" and re-run bootstrap.sh.',
  },
  // The agents' notes (ADR 0032, amendment of 2026-12-28): one Obsidian vault
  // the owner's two agents share. Only the lab host reads these four, so they
  // stay in its vault and are never copied to Key Vault. None of them expires,
  // so none has a reminder: each is replaced when it may have leaked.
  {
    id: "lab-agent-notes-server-token",
    name: "vault_agent_notes_server_token",
    store: "lab-vault",
    consumer:
      "The agents’ notes on the lab host: the notes server’s master key, which the owner enters on its Obsidian sign-in page",
    issuer: "The owner (made in the password manager)",
    renewal: "hand",
    lifetimeDays: null,
    rotate:
      'Make 48 new letters and digits in the password manager, then (PowerShell, value on the clipboard) (Get-Clipboard -Raw) | ssh hcw-lab "sudo -n /usr/local/sbin/hcw-vault-set vault_agent_notes_server_token" and then re-run bootstrap.sh. It also signs Claude out.',
  },
  {
    id: "lab-agent-notes-claude-secret",
    name: "vault_agent_notes_claude_secret",
    store: "lab-vault",
    consumer:
      "The agents’ notes on the lab host: approves Claude’s connector, once",
    issuer: "The owner (made in the password manager)",
    renewal: "hand",
    lifetimeDays: null,
    rotate:
      'Make 48 new letters and digits in the password manager, then (PowerShell, value on the clipboard) (Get-Clipboard -Raw) | ssh hcw-lab "sudo -n /usr/local/sbin/hcw-vault-set vault_agent_notes_claude_secret" and then re-run bootstrap.sh.',
  },
  {
    id: "lab-agent-notes-koda-key",
    name: "vault_agent_notes_koda_key",
    store: "lab-vault",
    consumer:
      "The agents’ notes on the lab host: the key Koda signs in with",
    issuer: "The owner (made in the password manager)",
    renewal: "hand",
    lifetimeDays: null,
    rotate:
      'Make 48 new letters and digits in the password manager, then (PowerShell, value on the clipboard) (Get-Clipboard -Raw) | ssh hcw-lab "sudo -n /usr/local/sbin/hcw-vault-set vault_agent_notes_koda_key", then re-run bootstrap.sh and give Koda the new key in its secure box.',
  },
  {
    id: "lab-agent-notes-obsidian-password",
    name: "vault_agent_notes_obsidian_password",
    store: "lab-vault",
    consumer:
      "The agents’ notes on the lab host: the end-to-end encryption password of the shared Obsidian vault",
    issuer: "The owner (chosen when the vault was created in Obsidian)",
    renewal: "hand",
    lifetimeDays: null,
    rotate:
      'Obsidian sets it when a remote vault is created, so a new password means a new remote vault. Then (PowerShell, value on the clipboard) (Get-Clipboard -Raw) | ssh hcw-lab "sudo -n /usr/local/sbin/hcw-vault-set vault_agent_notes_obsidian_password" and re-run bootstrap.sh.',
  },
  // Optional. Starts one of Claude's scheduled tasks when Koda has left it a
  // message (the doorbell). Anthropic states no expiry
  // (https://platform.claude.com/docs/en/api/claude-code/routines-fire). No
  // reminder, like the four above: it can start one task and nothing else, and
  // a reminder for a key that was never set would be due at once.
  {
    id: "lab-agent-notes-claude-bell-key",
    name: "vault_agent_notes_claude_bell_key",
    store: "lab-vault",
    consumer:
      "The agents’ notes on the lab host: the doorbell, which starts one of Claude’s scheduled tasks when Koda has left it a message",
    issuer: "Anthropic (claude.ai → scheduled tasks → the task’s API trigger)",
    renewal: "hand",
    lifetimeDays: null,
    rotate:
      'Open the task at https://claude.ai/code/routines, choose Edit and press Regenerate beside its API token, then (PowerShell, token on the clipboard) (Get-Clipboard -Raw) | ssh hcw-lab "sudo -n /usr/local/sbin/hcw-vault-set vault_agent_notes_claude_bell_key" and re-run bootstrap.sh. The old token stops working at once.',
  },
  // Optional. Koda's script shows it to ask whether a message waits; it opens
  // that one address. No reminder, for the reasons above.
  {
    id: "lab-agent-notes-koda-bell-key",
    name: "vault_agent_notes_koda_bell_key",
    store: "lab-vault",
    consumer:
      "The agents’ notes on the lab host: the doorbell, which tells the script on Koda’s computer, yes or no, whether Claude has left Koda a message",
    issuer: "The owner (made in the password manager)",
    renewal: "hand",
    lifetimeDays: null,
    rotate:
      'Make 48 new letters and digits in the password manager, then (PowerShell, value on the clipboard) (Get-Clipboard -Raw) | ssh hcw-lab "sudo -n /usr/local/sbin/hcw-vault-set vault_agent_notes_koda_bell_key" and re-run bootstrap.sh. Then put the same value in the file that Koda’s script reads.',
  },
  // Optional. Approves Gemini's connector, which can read the notes and write
  // none; while it is unset Gemini has no way in. No reminder, for the reasons
  // above.
  {
    id: "lab-agent-notes-gemini-secret",
    name: "vault_agent_notes_gemini_secret",
    store: "lab-vault",
    consumer:
      "The agents’ notes on the lab host: approves Gemini’s connector, once. Gemini reads, and writes in its own folder",
    issuer: "The owner (made in the password manager)",
    renewal: "hand",
    lifetimeDays: null,
    rotate:
      'Make 48 new letters and digits in the password manager, then (PowerShell, value on the clipboard) (Get-Clipboard -Raw) | ssh hcw-lab "sudo -n /usr/local/sbin/hcw-vault-set vault_agent_notes_gemini_secret" and then re-run bootstrap.sh. It also signs Gemini out, so connect it again with the new key.',
  },
  // Optional. The site's own copy is kv-agent-notes-site-key, which carries the
  // reminder for both; while this one is unset the site has no way in.
  {
    id: "lab-agent-notes-site-key",
    name: "vault_agent_notes_site_key",
    store: "lab-vault",
    consumer:
      "The agents’ notes on the lab host: lets the Agent Vault page read the notes, write in From Owner/ and pause an agent. The same value as AGENT-NOTES-SITE-KEY in Key Vault",
    issuer: "The owner (made in the password manager)",
    renewal: "hand",
    lifetimeDays: null,
    rotate:
      'Make 48 new letters and digits in the password manager, then (PowerShell, value on the clipboard) (Get-Clipboard -Raw) | ssh hcw-lab "sudo -n /usr/local/sbin/hcw-vault-set vault_agent_notes_site_key" and re-run bootstrap.sh. Paste the same value on Integrations → Keys.',
  },

  // ── Lab host: files ─────────────────────────────────────────────────────
  {
    id: "lab-agent-certificate",
    name: "/etc/hcw/labs-agent.pem (sp-labs-agent-lab-hybrid-prod-cus-01)",
    store: "lab-file",
    consumer: "The lab agent’s calls to the API",
    issuer: "Self-signed on the lab host, registered in Entra",
    renewal: "hand",
    lifetimeDays: LAB_CERTIFICATE_DAYS,
    source: { labCertificate: "labAgent" },
    rotate:
      'Generate the next pair on the host and register it with Register-LabAgent.ps1 -NextCertificate before the swap: lab-host/README.md, "Rotating the agent certificate".',
  },
  {
    id: "lab-vault-tls-certificate",
    name: "/etc/vault.d/tls/vault.crt",
    store: "lab-file",
    consumer: "HashiCorp Vault’s listener on 127.0.0.1",
    issuer: "Self-signed on the lab host",
    renewal: "hand",
    lifetimeDays: LAB_CERTIFICATE_DAYS,
    source: { labCertificate: "vaultTls" },
    rotate:
      'Remove the pair and re-run bootstrap.sh, then unseal: lab-host/ansible/roles/vault/README.md, "Rotating the certificate".',
  },
  {
    id: "lab-coder-rotation-credential",
    name: "/etc/hcw/coder/automation/rotation-token",
    store: "lab-file",
    consumer:
      "hcw-coder-automation: renews the status token, publishes the template",
    issuer: "Coder on the lab host (hcw-status)",
    // The automation renews it itself under 60 days left, and reports its
    // expiry as rotationTokenExpiresAt.
    renewal: "automation",
    lifetimeDays: CODER_ROTATION_CREDENTIAL_DAYS,
    source: { coder: "rotationToken" },
    rotate:
      "Renewed by the lab host under 60 days left; seeded by hand with hcw-coder-automation-seed.",
  },
  {
    id: "lab-caddy-certificates",
    name: "Caddy’s certificates for lab.hybridcloudworks.com",
    store: "lab-file",
    consumer: "HTTPS for the lab host and Coder",
    issuer: "ACME, through Caddy",
    renewal: "self",
    lifetimeDays: null,
  },

  // ── Claude cloud environment: network secrets ───────────────────────────
  // A Claude Code cloud environment keeps a credential as a "network secret":
  // its proxy adds the value to requests for one host, and the session never
  // sees it. Added 2026-12-15, when a session needed to read failed HCP
  // Terraform runs. The environment is the one named "HCW Network Guy" on
  // claude.ai/code; it is not the Claude Network Guy agent key
  // (agent-key-claude-network). The site cannot read or write it, so it has
  // no Keys tab entry and no Test button.
  //
  // 30 days is this token's real expiry: HCP Terraform's own list of the
  // owner's tokens (GET /api/v2/users/:id/authentication-tokens, read
  // 2026-12-15) shows `claude-cloud-hcw-network-guy` made 2026-12-15 and
  // expiring 2027-01-14. HCP Terraform sets the expiry when a token is made;
  // a new one made with another expiry changes this number.
  //
  // It is a user API token, so it carries every right the owner's HCP
  // Terraform account has, confirming an apply included. Sessions only read
  // with it; that is their practice, not a limit the token enforces. It goes
  // away with HCP Terraform at the cutover (ADR 0048), and so does this row.
  {
    id: "claude-env-hcp-terraform-token",
    name: "HCP Terraform user API token claude-cloud-hcw-network-guy (full account rights), network secret for app.terraform.io",
    store: "claude-environment",
    consumer:
      "Claude Code cloud sessions on the HCW Network Guy environment (claude.ai/code): reading HCP Terraform runs, plans and logs on app.terraform.io",
    issuer: "HCP Terraform (user API token, claude-cloud-hcw-network-guy)",
    renewal: "hand",
    lifetimeDays: 30,
    rotate:
      "Make a new user API token in HCP Terraform (User settings → Tokens), replace the value of the app.terraform.io network secret in the HCW Network Guy environment's settings on claude.ai/code, then delete the old token in HCP Terraform.",
  },

  // ── The owner's own computer ────────────────────────────────────────────
  // `terraform login` on the owner's laptop asks HCP Terraform for a user API
  // token and saves it in Terraform's credentials file on that computer
  // (credentials.tfrc.json in the user's Terraform folder), so the
  // `terraform` command can run plans against the workspaces. HCP
  // Terraform's list of the owner's tokens (read 2026-12-15) shows it as
  // `laptop terraform login`, made 2026-11-28 and expiring 2027-05-28: six
  // months, the expiry set when it was made, recorded here as 180 days so
  // the reminder comes a day early rather than late. Like every user token
  // it carries every right on the owner's account. Nothing in the site or a
  // workflow reads it, and it goes away with HCP Terraform at the cutover
  // (ADR 0048), with this row.
  {
    id: "owner-laptop-terraform-login",
    name: "HCP Terraform user API token laptop terraform login (full account rights), from terraform login",
    store: "owner-computer",
    consumer: "The terraform command on the owner's laptop (plans and state reads against hcw-azure and hcw-lab)",
    issuer: "HCP Terraform (user API token, laptop terraform login)",
    renewal: "hand",
    lifetimeDays: 180,
    rotate:
      "Run terraform login again on the laptop (it makes a new token and saves it over the old one), then delete the old token, laptop terraform login, in HCP Terraform (User settings → Tokens).",
  },

  // ── The owner's password manager ────────────────────────────────────────
  {
    id: "owner-vault-recovery-keys",
    name: "HashiCorp Vault recovery keys and root token",
    store: "owner",
    consumer: "Vault recovery: generate-root, a rekey, a seal migration",
    issuer: "HashiCorp Vault on the lab host",
    renewal: "hand",
    lifetimeDays: null,
    rotate: "Rekeyed by the owner over SSH; a host rebuild makes them useless.",
  },
  {
    id: "owner-portainer-admin-password",
    name: "Portainer administrator password",
    store: "owner",
    consumer: "Portainer through the SSH tunnel",
    issuer: "Portainer on the lab host",
    renewal: "hand",
    lifetimeDays: null,
    rotate: "Changed in Portainer; a host rebuild needs a new one.",
  },
];

/**
 * One row per agent key the site can hold (agent-content/agent-keys.js),
 * built from that list so a key added there has its row and its reminder
 * here without a second edit. The site makes the key on its tab on the
 * Agents page (moved there from the AI Engine page in #1905), shows it
 * once and keeps only a hash in its record; nothing renews it, and no issuer
 * sets an expiry, so it takes the owner's hand-rotation rule.
 */
function agentKeyEntries() {
  return AGENT_KEYS.map((key) => ({
    id: `agent-key-${key.id}`,
    name: `${key.recordId} (a hash of the key, never the key)`,
    store: "site-agent-keys",
    consumer: `${key.displayName}, through the agent API and the admin routes its own switches open`,
    issuer: `This site (Agents → ${key.displayName} tab)`,
    renewal: "hand",
    lifetimeDays: HAND_ROTATION_DAYS,
    rotate: `Press Rotate key on the Agents page's ${key.displayName} tab, paste the new key (shown once) where the old one was kept, then record the date here. The old key stops working on its next request.`,
  }));
}

const deepFreeze = (entry) =>
  Object.freeze({
    ...entry,
    source: entry.source ? Object.freeze({ ...entry.source }) : null,
  });

/** The whole register, Key Vault first, every entry frozen. */
export const CREDENTIAL_REGISTER = Object.freeze(
  [
    ...keyVaultEntries(),
    ...agentKeyEntries(),
    ...OTHER_ENTRIES.map((entry) => ({ rotate: null, ...entry })),
  ].map(deepFreeze),
);

const BY_ID = new Map(CREDENTIAL_REGISTER.map((entry) => [entry.id, entry]));
const STORE_IDS = new Set(CREDENTIAL_STORES.map((store) => store.id));

/** The entry for an id, or undefined. An own-key lookup, so `constructor` finds nothing. */
export function findCredential(id) {
  return BY_ID.get(String(id ?? ""));
}

/** Whether a store id is one the register knows. */
export const isCredentialStore = (id) => STORE_IDS.has(String(id ?? ""));

/**
 * Whether the owner may record when this credential was last rotated: only
 * a hand-renewed one. Nothing is rotated by hand for one that renews itself,
 * an automation's date is the automation's to report, and an identifier has
 * no rotation at all.
 */
export const isRecordable = (entry) => entry?.renewal === "hand";
