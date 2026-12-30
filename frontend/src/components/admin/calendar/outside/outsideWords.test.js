import { describe, expect, it } from 'vitest';
import { blockOf, GROUPS } from '../../../../../../functions/src/lib/outlook-calendar/blocks';
import { SENDS, outsideWords } from './outsideWords';

const item = (kind, title, rest = {}) => ({
  id: `${kind}-1`,
  kind,
  title,
  start: '2027-03-04',
  end: '2027-03-05',
  allDay: true,
  meta: {},
  ...rest,
});

const ITEMS = [
  item('speaking', 'Cloud Summit', { meta: { talkStatus: 'accepted' } }),
  item('speaking', 'Cloud Summit', { meta: { talkStatus: 'delivered' } }),
  item('speaking', 'Cloud Summit', { meta: { talkStatus: 'proposed' } }),
  item('speaking', 'Cloud Summit', { meta: { talkStatus: 'rejected' } }),
  item('opportunity', 'Dev Days', { meta: { talkStatus: 'proposed' } }),
  item('exam', 'AZ-305'),
  item('voucher', 'AZ-305 voucher runs out'),
  // The Cert tracker's dates stay on this Calendar (#2436).
  item('exam', 'EX-100', { meta: { inHcwOnly: true } }),
  item('certification', 'Expires: Azure Architect'),
  item('certification', 'Renew: Azure Architect'),
  item('cert-retirement', 'DevOps Engineer Expert (AZ-400) is retiring'),
  item('cfp-deadline', 'CFP deadline: Dev Days'),
  item('attend', 'Ignite', { status: 'registered', meta: { part: 'event' } }),
  item('attend', 'Ignite', { status: 'interested', meta: { part: 'event' } }),
  item('attend', 'Ignite', { status: 'registered', meta: { part: 'deadline' } }),
  item('article', 'A post'),
  item('toString', 'Not a kind'),
];

describe('outsideWords', () => {
  it('lists the server’s groups, in its order', () => {
    expect(SENDS.map(({ id }) => id)).toEqual([...GROUPS]);
  });

  it.each(ITEMS)('says what the server sends for $kind "$title"', (one) => {
    expect(outsideWords(one)).toBe(blockOf(one)?.subject ?? null);
  });

  it('says nothing for a group that is switched off', () => {
    expect(outsideWords(ITEMS[0], { talks: false })).toBeNull();
    expect(outsideWords(ITEMS[5], { talks: false })).toBe('Exam: AZ-305');
  });
});
