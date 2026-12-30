/**
 * The agent key does not see kept reminder rows (or the alerts sent for
 * them) from a Page whose switch is off on it (#1886), the same rule as
 * `originRef` in the Pipeline. The owner sees them all; an editor sees them
 * all but those of a Page that is the owner's alone (#2436).
 */
import { describe, it, expect, vi } from 'vitest';
import { AGENT_USER, KEY_RECORD_ID } from '../agent-content/keys.js';
import { hiddenReminderPrefixes, isHiddenReminderAlert, isHiddenReminderId } from './agent-visibility.js';

const keyWith = (capabilities) => ({
  readDoc: vi.fn(async () => (capabilities ? { id: KEY_RECORD_ID, capabilities } : null)),
});

describe('hiddenReminderPrefixes', () => {
  it('hides a provider whose switch is off from the agent key only', async () => {
    const off = keyWith({ 'admin.spotlight': false, 'admin.platform': true });
    const agent = { user: AGENT_USER };
    expect(await hiddenReminderPrefixes(off, agent)).toEqual(['ambassador-', 'cert-tracker-']);
    // The server deploy row (#1971) is a Platform row, as the credential register's are.
    const platformOff = keyWith({ 'admin.spotlight': true, 'admin.platform': false });
    expect((await hiddenReminderPrefixes(platformOff, agent)).sort()).toEqual(['cert-tracker-', 'credential-', 'server-deploy-']);
    expect(await hiddenReminderPrefixes(off, { user: { oid: 'person' }, role: 'super_admin' })).toEqual([]);
    expect(off.readDoc).toHaveBeenCalledTimes(1);
    const on = keyWith({ 'admin.spotlight': true, 'admin.platform': true });
    // The Cert tracker is under no switch, so no key ever sees its rows (#2436).
    expect(await hiddenReminderPrefixes(on, agent)).toEqual(['cert-tracker-']);
    expect(await hiddenReminderPrefixes(on, { ...agent, role: 'super_admin' })).toEqual(['cert-tracker-']);
  });

  it('hides the Cert tracker’s rows from a person below the owner’s role, or with no role given', async () => {
    const store = keyWith({});
    for (const role of ['viewer', 'editor', 'publisher', null, undefined]) {
      expect(await hiddenReminderPrefixes(store, { user: { oid: 'person' }, role })).toEqual(['cert-tracker-']);
    }
  });

  it('hides every provider when the key record is missing', async () => {
    expect((await hiddenReminderPrefixes(keyWith(null), { user: AGENT_USER })).sort()).toEqual(['ambassador-', 'cert-tracker-', 'credential-', 'server-deploy-']);
  });
});

describe('isHiddenReminderId and isHiddenReminderAlert', () => {
  const hidden = ['ambassador-'];
  it('match a row id and the alert sent for it, and nothing else', () => {
    expect(isHiddenReminderId('ambassador-0123456789ab', hidden)).toBe(true);
    expect(isHiddenReminderId('my-own-row', hidden)).toBe(false);
    expect(isHiddenReminderId('ambassador-0123456789ab', [])).toBe(false);
    expect(isHiddenReminderAlert({ source: 'reminder:ambassador-0123456789ab' }, hidden)).toBe(true);
    expect(isHiddenReminderAlert({ source: 'reminder:my-own-row' }, hidden)).toBe(false);
    expect(isHiddenReminderAlert({ source: 'ambassador-0123456789ab' }, hidden)).toBe(false);
  });
});
