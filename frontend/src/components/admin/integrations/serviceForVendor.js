/**
 * Which service card a vendor's name means, for the Cost page's subscriptions
 * ledger, where the vendor is text the owner typed.
 *
 * A vendor means a card when it is the card's name or id, or one of the names
 * the card lists for the ledger (`ledgerVendors` in serviceRegistry.jsx:
 * "Claude" for the Anthropic card, say). Capitals and spaces around it do not
 * matter. Nothing is guessed from part of a name: "GitHub" is not the
 * Copilot review card. A vendor that fits no card, or more than one, gets no
 * link, and the ledger row stays plain text.
 */
import { SERVICES } from './serviceRegistry';

const words = (value) =>
  String(value ?? '')
    .trim()
    .toLowerCase();

const namesOf = (service) =>
  [service.name, service.id, ...(service.ledgerVendors ?? [])].map(words);

export function serviceForVendor(vendor, services = SERVICES) {
  const name = words(vendor);
  if (!name) return null;
  const matches = services.filter((service) => namesOf(service).includes(name));
  return matches.length === 1 ? matches[0] : null;
}
