/**
 * cert-retirements/collector.js: a Calendar source. One item for each
 * certification a provider is retiring, a week before its last day (record.js
 * noticeDay). Kind `cert-retirement`: the provider ending a certification for
 * everyone, never the owner's own certification running out, which is kind
 * `certification`.
 */
import { inWindow, item, toInstant } from '../calendar/items.js';
import { CERT_RETIREMENTS_CONTAINER, allRetirements, noticeDay, readRetirements } from './record.js';

/** `DevOps Engineer Expert (AZ-400)`: the name, and the exam code when it is known and not in the name. */
export const certLabel = ({ name, code }) => (code && !name.includes(code) ? `${name} (${code})` : name);

/** The section of the provider's Learn page that lists what is retiring. */
export const retiringHref = (provider) => `/${provider}/education#retiring`;

const retirementItem = (one, when) =>
  item({
    id: `cert-retirement:${one.id}`,
    kind: 'cert-retirement',
    title: `${certLabel(one)} is retiring`,
    start: when.iso,
    allDay: true,
    status: 'deadline',
    href: retiringHref(one.provider),
    sourceId: one.id,
    sourceCollection: CERT_RETIREMENTS_CONTAINER,
    meta: { provider: one.provider, examCode: one.code, retiresOn: one.retiresOn, vendorUrl: one.url, inEnglish: one.inEnglish, otherDay: one.otherDay },
  });

/** The retirements whose notice falls in the window. */
export async function collectCertRetirements({ store, from, to }) {
  return allRetirements(await readRetirements(store))
    .map((one) => ({ one, when: toInstant(noticeDay(one)) }))
    .filter(({ when }) => when && inWindow(when, from, to))
    .map(({ one, when }) => retirementItem(one, when));
}
