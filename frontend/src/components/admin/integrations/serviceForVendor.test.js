/**
 * serviceForVendor.js: which service card a vendor typed on the Cost ledger
 * means.
 */
import { describe, expect, it } from 'vitest';
import { serviceForVendor } from './serviceForVendor';
import { SERVICES } from './serviceRegistry';

const CARDS = [
  { id: 'alpha', name: 'Alpha', group: 'one' },
  { id: 'beta-live', name: 'Beta On-Air', group: 'one', ledgerVendors: ['Beta'] },
  { id: 'gamma-a', name: 'Gamma Mail', group: 'two', ledgerVendors: ['Gamma'] },
  { id: 'gamma-b', name: 'Gamma Chat', group: 'two', ledgerVendors: ['Gamma'] },
];

describe('the card a vendor means', () => {
  it('is the card with that name or id, whatever the capitals or spaces around it', () => {
    expect(serviceForVendor(' ALPHA ', CARDS)?.id).toBe('alpha');
    expect(serviceForVendor('beta-live', CARDS)?.id).toBe('beta-live');
  });

  it('is the card that lists the name for the ledger', () => {
    expect(serviceForVendor('Beta', CARDS)?.id).toBe('beta-live');
  });

  it('is never guessed from part of a name', () => {
    expect(serviceForVendor('Alph', CARDS)).toBeNull();
    expect(serviceForVendor('Beta On', CARDS)).toBeNull();
  });

  it('is none when the name fits no card, or more than one', () => {
    expect(serviceForVendor('Delta', CARDS)).toBeNull();
    expect(serviceForVendor('Gamma', CARDS)).toBeNull();
    expect(serviceForVendor('', CARDS)).toBeNull();
    expect(serviceForVendor(null, CARDS)).toBeNull();
  });
});

describe('against the real cards', () => {
  const idFor = (vendor) => serviceForVendor(vendor)?.id ?? null;

  it('finds every card by its own name, so no two cards answer to one name', () => {
    for (const service of SERVICES) expect(idFor(service.name)).toBe(service.id);
  });

  it('finds a card by the name its vendor has on the ledger', () => {
    expect(idFor('Claude')).toBe('anthropic');
    expect(idFor('GitHub Copilot')).toBe('copilot-review');
    expect(idFor('Coder')).toBe('hybrid-lab');
    expect(idFor('StreamYard')).toBe('streamyard');
    expect(idFor('YouTube Data API')).toBe('youtube');
    expect(idFor('Plaud Embedded')).toBe('plaud');
  });

  it('links a broad vendor name to no card', () => {
    // Each is the first word of exactly one card's name, and is not that card.
    for (const vendor of ['GitHub', 'AWS', 'Cloud', 'Agent', 'Microsoft', 'Google']) {
      expect(idFor(vendor)).toBeNull();
    }
  });
});
