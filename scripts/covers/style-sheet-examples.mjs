/** The forms the style sheets are drawn from (style-sheet.mjs). The articles are made up. */
import { STYLES } from '../../functions/src/lib/cover-style/kit/values.js';

const words = {
  provider: 'azure', tag: 'ADMIN ACCESS', title: ['Put a timer', 'on admin', 'access'], subtitle: '', layout: 'side', object: 'ticket', label: '60 MIN',
  stamp: 'HTTP 403', meter: { value: 75, valueLabel: '45 min warning', limitLabel: '60 min end' },
};
const jobs = {
  after: 'four roles, four jobs', align: 'all', ground: 'white',
  cells: [
    { object: 'key', name: 'Owner', says: 'opens every door' },
    { object: 'toolbox', name: 'Contributor', says: 'changes what is inside' },
    { object: 'magnifier', name: 'Reader', says: 'looks, never touches' },
    { object: 'ticket', label: '60 MIN', stamp: 'EXPIRED', name: 'Eligible', says: 'good for one trip' },
  ],
};
const review = { after: 'reviewed every quarter', align: 'right', ground: 'white', object: 'calendar', around: 'again', stamp: 'EVERY QUARTER' };
const refused = { after: 'the portal answers 403', align: 'left', ground: 'color', object: 'terminal', label: '403', stamp: 'ACCESS ENDED' };
const night = { after: 'the role was still on at midnight', align: 'right', ground: 'night', around: 'loop', words: 'still on' };

export const EXAMPLES = Object.freeze({
  folio: { ...words, style: STYLES.folio, minis: [{ ...night, bob: { face: 'tired' } }, jobs, { ...refused, bob: { face: 'secure', shirt: true, holding: 'key' } }, review] },
  neo: { ...words, style: STYLES.neo, minis: [{ ...night, object: 'stopwatch' }, jobs, refused, review] },
  bobCover: { style: STYLES.folio, provider: 'finops', tag: 'FINOPS', title: ['Who approved', 'this bill?'], layout: 'side', object: 'bob', bob: { face: 'money', shirt: true }, stamp: '', meter: null, minis: [] },
  side: { style: STYLES.folio, provider: 'aws', tag: 'TERRAFORM', title: ['Measure', 'the plan', 'before you cut'], layout: 'side', object: 'tape-measure', stamp: '3 TO DESTROY', meter: null, minis: [] },
  poster: { style: STYLES.folio, provider: '', tag: 'BACKUP', title: ['The backup took', '10 minutes'], subtitle: 'and the restore took all day', layout: 'poster', object: 'spare-tire', stamp: 'NEVER TESTED', meter: null, minis: [] },
  number: { style: STYLES.folio, provider: 'azure', tag: 'POLICY', title: ['One rule,', 'every', 'subscription'], layout: 'number', number: '40', stamp: 'SUBSCRIPTIONS', meter: null, minis: [] },
});
