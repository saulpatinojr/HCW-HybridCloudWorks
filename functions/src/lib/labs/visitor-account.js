/**
 * labs/visitor-account.js — is this place's Coder account fit to own one more
 * visitor's workspace? (ADR 0065, option I; visitor-session.js has the header
 * that explains the sessions.) Read before anything is made.
 *
 * Two visitors are kept apart twice: each place has an account of its own, and
 * each key opens one workspace. The first holds only while a token really is
 * its place's account and the account holds one workspace at a time, so both
 * are asked of Coder at every start and never assumed.
 */
import { coderJson, coderRead } from './visitor-coder.js';
import { isCoderId } from './visitor-model.js';

/** Site-wide roles a visitor account may carry: none but the plain one every user has. */
const hasExtraRole = (user) => !Array.isArray(user.roles) || user.roles.some((role) => role?.name !== 'member');

/**
 * What is wrong with the account a token belongs to, or null:
 *  - it is not this place's account, by name. The same token stored for both
 *    places, or a learner's or the owner's token, stops here.
 *  - it has a role beyond a plain member. The site never works with an `Owner`
 *    token.
 *  - its sign-in type is not GitHub. The accounts are of that type with no
 *    GitHub account linked, so nobody can sign in as them, and Coder refuses
 *    the full-power key it makes for the owner at each start (ADR 0065, "What
 *    it needs").
 */
export function accountProblem(user, account) {
  if (!isCoderId(user?.id) || user.username !== account) return 'it is not the account of this visitor place';
  if (hasExtraRole(user)) return 'it is more than a plain member';
  return user.login_type === 'github' ? null : 'its sign-in type is not GitHub';
}

/** The place's account, as Coder gives it, or a throw that says which rule it breaks. */
export async function readVisitorAccount(fetchImpl, config) {
  const user = await coderJson(fetchImpl, config, '/api/v2/users/me', { what: 'Failed to read the visitor account' });
  const problem = accountProblem(user, config.account);
  if (problem) throw new Error(`The visitor account cannot be used: ${problem}`);
  return user;
}

/**
 * For a clean-up: is the token the place's own account? Null when it is, else
 * a few safe words for the log. Coder answers 404 for a thing the token may not
 * see as well as for one that is not there, so "it is not there" from another
 * account's token (two values pasted in each other's rows, say) means nothing.
 */
export async function wrongAccount(fetchImpl, config) {
  const read = await coderRead(fetchImpl, config, '/api/v2/users/me', 'account');
  if (read.missing) return `account HTTP ${read.status}`;
  if (!read.found) return read.kind;
  return read.found.username === config.account ? null : 'account mismatch';
}

/**
 * Throws unless Coder says the account has no workspace, stopped and
 * half-deleted ones included. One that is left over (a clean-up that was given
 * up, say) would hand the next visitor in this place a workspace beside
 * another visitor's.
 */
export async function requireEmptyAccount(fetchImpl, config) {
  const listing = await coderJson(fetchImpl, config, '/api/v2/workspaces?q=owner%3Ame', {
    what: 'Failed to list the visitor account’s workspaces',
  });
  if (listing?.count !== 0) throw new Error('The visitor account still has a workspace');
}
