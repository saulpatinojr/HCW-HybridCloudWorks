/** The words of the Setup tab: the line over the picture, and where each key stands. */
import { describe, expect, it } from 'vitest';
import { serviceById } from '../serviceRegistry';
import { CARD_STATUS, KEY_ROWS, hubWords, keyRow } from './setupModel';

const cards = (...states) => states.map((state, index) => ({ name: `Card ${index + 1}`, state }));

describe('hubWords', () => {
  it('counts what is connected', () => {
    expect(hubWords(cards('on', 'off', 'later')).title).toBe('1 of 3 are connected');
    expect(hubWords(cards('off', 'later')).title).toBe('Nothing is connected yet');
    expect(hubWords(cards('on', 'on'))).toEqual({
      title: 'Everything is connected',
      line: 'Nothing here needs you.',
    });
  });

  it('names what stopped, one or several', () => {
    expect(hubWords(cards('needs', 'on')).line).toBe('Card 1 needs you. Its card says what to do.');
    expect(hubWords(cards('needs', 'on', 'needs')).line).toBe(
      'Card 1 and Card 3 need you. Their cards say what to do.'
    );
  });

  it('says no number before every card has been read', () => {
    expect(hubWords(cards('on', 'reading')).title).toBe('Checking your connections');
  });
});

describe('CARD_STATUS', () => {
  it('has a word of three or fewer for every state', () => {
    for (const { label } of Object.values(CARD_STATUS)) {
      expect(label.split(' ').length).toBeLessThanOrEqual(3);
    }
  });
});

describe('the Keys list', () => {
  const publer = { id: 'publer', about: 'Posts' };
  const at = (key, workspace) => [
    { secret: 'PUBLER-API-KEY', state: key },
    { secret: 'PUBLER-WORKSPACE-ID', state: workspace },
  ];
  const label = (secrets, credentials) =>
    keyRow(publer, serviceById('publer'), secrets, credentials).status.label;

  it('lists only services the registry has, each with a page for its key', () => {
    for (const { id } of KEY_ROWS) {
      expect(serviceById(id)?.secrets?.length, id).toBeGreaterThan(0);
      expect(serviceById(id).url, id).toMatch(/^https:\/\//);
    }
  });

  it('stands where the worse of two values does', () => {
    expect(label(at('live', 'live'))).toBe('Works');
    expect(label(at('live', 'pending'))).toBe('Saved, waiting');
    expect(label(at('failing', 'live'))).toBe('Refused');
    expect(label(at('live', 'never'))).toBe('No key yet');
    expect(label([])).toBe('No key yet');
  });

  it('gives the date of a key that works and is due, and only then', () => {
    const due = (state, expiresAt) => [{ name: 'PUBLER-API-KEY', state, expiresAt }];
    expect(label(at('live', 'live'), due('due-soon', '2026-12-07'))).toBe('Replace by Dec 7');
    expect(label(at('live', 'live'), due('due-soon', null))).toBe('Due soon');
    expect(label(at('live', 'live'), due('overdue', '2026-01-01'))).toBe('Past its date');
    expect(label(at('live', 'live'), due('ok', '2027-01-01'))).toBe('Works');
    expect(label(at('failing', 'live'), due('overdue', '2026-01-01'))).toBe('Refused');
  });
});
