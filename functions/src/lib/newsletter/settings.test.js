/**
 * What a send needs from Newsletter settings. The postal address is optional
 * (owner decision 2026-12-01, #2034): a send needs the reply-to and nothing
 * else, whether the address box is filled in or empty.
 */
import { describe, it, expect } from 'vitest';
import { DEFAULT_NEWSLETTER_SETTINGS, missingForSending, newsletterSettingsDefaults } from './settings.js';

const REPLY_TO = 'owner@example.com';
const EXAMPLE_ADDRESS = '1 Example Street, Example Town';

/** Every way the address can be "not entered". */
const NO_ADDRESS = [undefined, null, '', '   ', ' \n '];

describe('missingForSending', () => {
  it('asks for nothing when there is a reply-to, with or without a postal address', () => {
    expect(missingForSending({ replyTo: REPLY_TO, postalAddress: EXAMPLE_ADDRESS })).toEqual([]);
    for (const postalAddress of NO_ADDRESS) {
      expect(missingForSending({ replyTo: REPLY_TO, postalAddress }), JSON.stringify(postalAddress)).toEqual([]);
    }
    expect(missingForSending({ replyTo: REPLY_TO })).toEqual([]);
  });

  it('still asks for the reply-to, and only the reply-to, when it is not filled in', () => {
    for (const replyTo of [undefined, null, '', '   ']) {
      expect(missingForSending({ replyTo, postalAddress: EXAMPLE_ADDRESS })).toEqual(['reply-to address']);
      for (const postalAddress of NO_ADDRESS) {
        expect(missingForSending({ replyTo, postalAddress })).toEqual(['reply-to address']);
      }
    }
  });

  it('never names the postal address, whatever is stored', () => {
    for (const settings of [undefined, null, {}, newsletterSettingsDefaults()]) {
      expect(missingForSending(settings)).toEqual(['reply-to address']);
    }
  });
});

describe('the default settings', () => {
  it('hold an empty postal address as an empty string, never undefined', () => {
    expect(DEFAULT_NEWSLETTER_SETTINGS.postalAddress).toBe('');
    expect(newsletterSettingsDefaults().postalAddress).toBe('');
  });
});
