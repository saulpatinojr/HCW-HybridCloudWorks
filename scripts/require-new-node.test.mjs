/**
 * lib/require-new-node.mjs: the check that stops a script on a Node.js too old
 * to have import.meta.main. The tests give it a stand-in for import.meta, so
 * they need no old Node.js. entrypoint-form.test.mjs holds every script to
 * taking the check.
 */
import { describe, expect, it } from 'vitest';
import { NEEDED, tooOldMessage } from './lib/require-new-node.mjs';

describe('the check for a Node.js too old to have import.meta.main', () => {
  it('says nothing on a Node.js that has the flag, in a file that was started and in one that was imported', () => {
    expect(tooOldMessage({ main: true }, 'v26.15.1')).toBe('');
    expect(tooOldMessage({ main: false }, 'v26.15.1')).toBe('');
  });

  it('on a Node.js without the flag, says it is too old, which version is needed and which was found', () => {
    const message = tooOldMessage({}, 'v20.20.2');
    expect(message).toContain('too old');
    expect(message).toContain(`Node.js ${NEEDED} or newer`);
    expect(message).toContain('v20.20.2');
  });

  it('looks for the flag itself, not at the version number', () => {
    // 22.18 has the flag and 22.17 does not; the version string alone decides nothing.
    expect(tooOldMessage({ main: false }, 'v22.18.0')).toBe('');
    expect(tooOldMessage({}, 'v99.0.0')).not.toBe('');
  });

  it('was imported by this test without stopping it', () => {
    expect(typeof import.meta.main).toBe('boolean');
  });
});
