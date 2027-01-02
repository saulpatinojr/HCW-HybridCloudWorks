/**
 * agentVaultReferences.js — the Agent Vault's four lab-host keys, LISTED on
 * the Keys tab and not held by it.
 *
 * They live in the lab host's own vault, because only the lab host reads
 * them. A copy here would be a second secret to keep in step and a new way in
 * that nothing needs, so a row says where the value is, shows none of it, and
 * gives the one line that replaces it. The site's own key to the vault
 * (AGENT-NOTES-SITE-KEY) is a different one, and is an ordinary row.
 *
 * The facts are the credential register's (functions/src/lib/credentials/
 * register.js); keysModel.test.js holds the two together.
 */

/** The one line (PowerShell) that stores a new value from the clipboard in the lab host's vault. */
export const labVaultSetLine = (name) =>
  `(Get-Clipboard -Raw) | ssh hcw-lab "sudo -n /usr/local/sbin/hcw-vault-set ${name}"`;

const reference = (row) =>
  Object.freeze({
    ...row,
    vendor: 'Hybrid Cloud Works',
    reference: true,
    storedIn: 'The lab host’s own vault',
    replaceLine: labVaultSetLine(row.secret),
    testedBy: ['Agent Vault'],
    testedByIds: ['agent-notes'],
  });

export const AGENT_VAULT_REFERENCES = Object.freeze([
  reference({
    secret: 'vault_agent_notes_koda_key',
    registerId: 'lab-agent-notes-koda-key',
    label: 'Agent Vault Meta Koda Key',
    type: 'API key',
    help: 'The key Koda signs in to the shared notes with.',
    afterReplacing:
      'Run bootstrap.sh on the lab host again, then give Koda the new key in its secure box.',
  }),
  reference({
    secret: 'vault_agent_notes_claude_secret',
    registerId: 'lab-agent-notes-claude-secret',
    label: 'Agent Vault Claude Duet Key',
    type: 'Secret',
    help: 'Approves Claude’s connection to the shared notes. It is entered once.',
    afterReplacing: 'Run bootstrap.sh on the lab host again.',
  }),
  reference({
    secret: 'vault_agent_notes_server_token',
    registerId: 'lab-agent-notes-server-token',
    label: 'Agent Vault Token',
    type: 'Token',
    help: 'The notes server’s master key. You enter it on the server’s Obsidian sign-in page.',
    afterReplacing:
      'Run bootstrap.sh on the lab host again. Replacing this one also signs Claude and Gemini out.',
  }),
  reference({
    secret: 'vault_agent_notes_gemini_secret',
    registerId: 'lab-agent-notes-gemini-secret',
    label: 'Agent Vault Gemini Key',
    type: 'Secret',
    help: 'Approves Gemini’s connection to the shared notes. It reads them and writes in its own folder. Optional: without it Gemini has no way in.',
    afterReplacing:
      'Run bootstrap.sh on the lab host again, then connect Gemini again with the new key.',
    isOptional: true,
  }),
]);
