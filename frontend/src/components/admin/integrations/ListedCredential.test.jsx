import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { CREDENTIAL_REGISTER } from '../../../../../functions/src/lib/credentials/register.js';
import {
  CLOUDFLARE_AUDIT_LOG_API_DOCS_URL,
  CLOUDFLARE_AUDIT_LOG_ENVIRONMENT,
  CLOUDFLARE_AUDIT_LOG_RUNBOOK_URL,
  CLOUDFLARE_AUDIT_LOG_RUNS_URL,
  CLOUDFLARE_AUDIT_LOG_SECRET,
  CLOUDFLARE_AUDIT_LOG_SET_LINE,
  CLOUDFLARE_CREATE_TOKEN_DOCS_URL,
  COPILOT_REVIEW_RUNBOOK_URL,
  CloudflareAuditLogNote,
  CopilotReviewNote,
  HostingerMcpNote,
  LISTED_FACT_LABELS,
  MCP_SERVERS_HREF,
  MUSE_READER_RUNBOOK_URL,
  MuseReaderNote,
  ReplicateMcpNote,
  TAILSCALE_AUTH_KEYS_DOCS_URL,
  TAILSCALE_AUTH_KEY_SET_LINE,
  TAILSCALE_KEYS_URL,
  TFC_AZURE_RUNS_URL,
  TFC_AZURE_VARIABLES_URL,
  TailscaleAuthKeyNote,
  TerraformRunIdentityNote,
} from './ListedCredential';

const renderNote = (Note) =>
  render(
    <MemoryRouter>
      <Note />
    </MemoryRouter>
  );

describe('a listed credential', () => {
  it.each([
    ['Replicate MCP', ReplicateMcpNote],
    ['Hostinger MCP', HostingerMcpNote],
    ['Copilot review', CopilotReviewNote],
    ['Muse reader', MuseReaderNote],
    ['Terraform run identity', TerraformRunIdentityNote],
    ['Tailscale join key', TailscaleAuthKeyNote],
    ['Cloudflare audit-log token', CloudflareAuditLogNote],
  ])('%s shows all five lines, each with something to read', (_name, Note) => {
    const { container } = renderNote(Note);
    expect(LISTED_FACT_LABELS).toEqual(['Stored in', 'Cost', 'Test', 'Replace', 'Expires']);
    for (const label of LISTED_FACT_LABELS) {
      const term = screen.getByText(label);
      expect(term.nextElementSibling.textContent, `${label} is empty`).toMatch(/\w{3}/);
    }
    expect(container.textContent).toMatch(/not on the Keys tab/i);
    expect(screen.getByRole('link', { name: 'Credentials tab' })).toHaveAttribute(
      'href',
      '/admin/integrations?tab=credentials'
    );
  });

  it.each([
    ['Replicate', ReplicateMcpNote],
    ['Hostinger', HostingerMcpNote],
  ])(
    'sends the %s connection to the AI engine’s MCP tab to test and reconnect it',
    (vendor, Note) => {
      renderNote(Note);
      const links = screen.getAllByRole('link', { name: 'AI engine → MCP servers' });
      expect(links).toHaveLength(2);
      for (const link of links) expect(link).toHaveAttribute('href', MCP_SERVERS_HREF);
      const replace = screen.getByText('Replace').nextElementSibling;
      expect(within(replace).getByText(new RegExp(`sign in at\\s+${vendor} again`))).toBeTruthy();
    }
  );

  it('says where the Copilot review key is stored and links the runbook that replaces it', () => {
    renderNote(CopilotReviewNote);
    expect(screen.getByText(/Secrets and variables → Agents/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'the runbook' })).toHaveAttribute(
      'href',
      COPILOT_REVIEW_RUNBOOK_URL
    );
    expect(screen.getByText(/cannot test it/i)).toBeInTheDocument();
  });

  it('says what the Muse reader secret can reach, that it costs nothing, how to check and replace it, and when it stops working', () => {
    const { container } = renderNote(MuseReaderNote);
    expect(container.textContent).toMatch(/sp-muse-reader-plat-prod-cus-01/);
    expect(container.textContent).toMatch(/Reader role only/);
    const fact = (label) => screen.getByText(label).nextElementSibling;
    expect(fact('Stored in').textContent).toMatch(/muse_reader_client_secret/);
    expect(fact('Cost').textContent).toMatch(/^Nothing\./);
    // Every "costs nothing" claim links the Microsoft page that says so.
    expect(within(fact('Cost')).getAllByRole('link')).toHaveLength(3);
    expect(fact('Test').textContent).toMatch(/cannot test it/);
    expect(within(fact('Test')).getByRole('link', { name: 'the runbook' })).toHaveAttribute(
      'href',
      MUSE_READER_RUNBOOK_URL
    );
    expect(fact('Replace').textContent).toMatch(/muse_reader_secret_generation/);
    expect(
      within(fact('Replace')).getByRole('link', { name: 'the workspace’s Variables page' })
    ).toHaveAttribute('href', TFC_AZURE_VARIABLES_URL);
    expect(within(fact('Replace')).getByRole('link', { name: 'its Runs page' })).toHaveAttribute(
      'href',
      TFC_AZURE_RUNS_URL
    );
    // The numbers are infra/muse-reader.tf's: 180 days to the reminder, 30 more of slack.
    expect(fact('Expires').textContent).toMatch(/210 days/);
    expect(fact('Expires').textContent).toMatch(/day 180/);
    // Never a value, and never an id of the directory or the app.
    expect(container.textContent).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
    );
  });

  it('says the Terraform run identity has no secret and names the Graph permission it holds', () => {
    const { container } = renderNote(TerraformRunIdentityNote);
    expect(container.textContent).toMatch(/id-plat-terraform-prod-cus-01/);
    expect(screen.getByRole('link', { name: 'Application.ReadWrite.OwnedBy' })).toHaveAttribute(
      'href',
      expect.stringContaining('learn.microsoft.com')
    );
    const fact = (label) => screen.getByText(label).nextElementSibling;
    expect(fact('Stored in').textContent).toMatch(/there is no password or key/);
    expect(fact('Expires').textContent).toMatch(/does not expire/);
  });
  it('says the lab host’s Tailscale join key stays on the lab host, how to replace it, and why it has no reminder (#2140)', () => {
    const { container } = renderNote(TailscaleAuthKeyNote);
    const fact = (label) => screen.getByText(label).nextElementSibling;
    expect(fact('Stored in').textContent).toMatch(/vault_tailscale_auth_key/);
    expect(fact('Stored in').textContent).toMatch(/Not in Key Vault/);
    expect(fact('Test').textContent).toMatch(/cannot test it/);
    // The replace line is the one the owner pastes: PowerShell, the key on the clipboard, no placeholder.
    expect(TAILSCALE_AUTH_KEY_SET_LINE).toBe(
      '(Get-Clipboard -Raw) | ssh hcw-lab "sudo -n /usr/local/sbin/hcw-vault-set vault_tailscale_auth_key"'
    );
    expect(within(fact('Replace')).getByText(TAILSCALE_AUTH_KEY_SET_LINE)).toBeTruthy();
    expect(
      within(fact('Replace')).getByRole('link', { name: 'Tailscale’s Keys page' })
    ).toHaveAttribute('href', TAILSCALE_KEYS_URL);
    expect(within(fact('Expires')).getByRole('link', { name: 'Tailscale’s page' })).toHaveAttribute(
      'href',
      TAILSCALE_AUTH_KEYS_DOCS_URL
    );
    expect(fact('Expires').textContent).toMatch(/no reminder/);
    // Never a key: Tailscale's keys start with tskey-.
    expect(container.textContent).not.toMatch(/tskey-/);
  });

  it('says the Cloudflare audit-log token is GitHub’s alone, that the daily check is its test, and gives the one line that replaces it', () => {
    const { container } = renderNote(CloudflareAuditLogNote);
    const fact = (label) => screen.getByText(label).nextElementSibling;
    expect(fact('Stored in').textContent).toMatch(/automation\s+environment/);
    expect(fact('Stored in').textContent).toMatch(/Not in Key Vault/);
    // The repository-level copy is a leftover, and the box says so.
    expect(fact('Stored in').textContent).toMatch(/repository level is a leftover/);
    expect(fact('Cost').textContent).toMatch(/^Nothing/);
    expect(fact('Test').textContent).toMatch(/cannot test it/);
    expect(fact('Test').textContent).toMatch(/daily check is the\s+test/);
    expect(within(fact('Test')).getByRole('link', { name: 'the run list' })).toHaveAttribute(
      'href',
      CLOUDFLARE_AUDIT_LOG_RUNS_URL
    );
    expect(within(fact('Test')).getByRole('link', { name: 'the runbook' })).toHaveAttribute(
      'href',
      CLOUDFLARE_AUDIT_LOG_RUNBOOK_URL
    );
    // One line, no placeholder, and no value on the command line: gh asks for it.
    expect(CLOUDFLARE_AUDIT_LOG_SET_LINE).toBe(
      'gh secret set CLOUDFLARE_AUDIT_LOG_TOKEN --env automation --repo saulpatinojr/HCW-HybridCloudWorks'
    );
    expect(CLOUDFLARE_AUDIT_LOG_SET_LINE).not.toMatch(/[<>]|\n|--body/);
    expect(within(fact('Replace')).getByText(CLOUDFLARE_AUDIT_LOG_SET_LINE)).toBeTruthy();
    expect(within(fact('Replace')).getByRole('link', { name: 'how to make one' })).toHaveAttribute(
      'href',
      CLOUDFLARE_CREATE_TOKEN_DOCS_URL
    );
    expect(screen.getByRole('link', { name: 'what the read accepts' })).toHaveAttribute(
      'href',
      CLOUDFLARE_AUDIT_LOG_API_DOCS_URL
    );
    expect(fact('Expires').textContent).toMatch(/at most a year/);
    expect(container.textContent).toMatch(/Account Settings Read/);
  });

  it('says the same about the audit-log token as its row in the credential register', () => {
    const row = CREDENTIAL_REGISTER.find((entry) => entry.id === 'gh-cloudflare-audit-log-token');
    expect(row).toBeTruthy();
    expect(row.name).toBe(CLOUDFLARE_AUDIT_LOG_SECRET);
    expect(row.store).toBe('github-actions');
    expect(row.consumer).toContain(`${CLOUDFLARE_AUDIT_LOG_ENVIRONMENT} environment`);
    expect(row.rotate).toContain(CLOUDFLARE_AUDIT_LOG_SET_LINE);
    expect(row.issuer).toContain('Account Settings Read');
    // "At most a year" on the box is the row's 365 days.
    expect(row.lifetimeDays).toBe(365);
    expect(row.renewal).toBe('hand');
  });
});
