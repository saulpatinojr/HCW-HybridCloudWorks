// Part of scripts/check-sole-author.mjs, whose header explains the check.
// Who may stand as an author here, and which names belong to a tool.

export const OWNER = {
  login: 'saulpatinojr',
  email: '34853639+saulpatinojr@users.noreply.github.com',
};
const OWNER_EMAILS = [OWNER.email, 'saulpatinojr@users.noreply.github.com'];

// Who opens a pull request, and the addresses its commits carry.
export const AUTOMATION = {
  'dependabot[bot]': ['49699333+dependabot[bot]@users.noreply.github.com'],
  'hcw-site-app[bot]': [
    '323381751+hcw-site-app[bot]@users.noreply.github.com',
    'hcw-manifest[bot]@users.noreply.github.com',
  ],
};
const AUTOMATION_EMAILS = Object.values(AUTOMATION).flat();

export const TOOL = '(?:claude|anthropic|copilot|chatgpt|openai|codex|gemini|cursor|devin|windsurf|aider)';
export const NAMES_A_TOOL = new RegExp(`\\b${TOOL}\\b`, 'i');

export const isOwner = (email) => OWNER_EMAILS.includes(email.toLowerCase());
export const isAutomation = (email) => AUTOMATION_EMAILS.includes(email.toLowerCase());
