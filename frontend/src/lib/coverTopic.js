/**
 * What an article without a cover is drawn as (components/shared/CoverArt.jsx).
 *
 * The topic is read from the article's own words, the first match in the order
 * below: the narrow subjects first, because "security for AI" is about
 * security and nearly every article says "architecture" somewhere.
 */
const TOPICS = [
  ['learning', /\b(certif\w*|exam|study|course|training|learn(ing)? path)\b/],
  ['security', /\b(secur\w*|zero trust|defender|sentinel|threat|firewall|identity|entra|iam)\b/],
  ['governance', /\b(govern\w*|sovereign\w*|complian\w*|polic(y|ies)|audit|landing zone)\b/],
  ['cost', /\b(cost\w*|finops|budget\w*|billing|pricing|savings?|spend)\b/],
  ['migration', /\b(migrat\w*|lift and shift|moderni[sz]\w*|exit)\b/],
  ['ai', /\b(ai|agents?|agentic|copilot|openai|llms?|foundry|machine learning|models?)\b/],
  ['data', /\b(data|database|sql|cosmos|storage|analytics|lakehouse|fabric)\b/],
  ['hybrid', /\b(hybrid|arc|on-prem\w*|edge|multi-?cloud|azure local|outposts|anthos)\b/],
  ['network', /\b(network\w*|vnet|vpc|dns|vpn|expressroute|private link|gateway)\b/],
  ['delivery', /\b(devops|pipelines?|ci\/cd|github actions|deploy\w*|gitops|automation)\b/],
];

/** @returns {string} one of the topics CoverArt draws; `architecture` when no word decides */
export function coverTopic(...words) {
  const text = words.flat().filter(Boolean).join(' ').toLowerCase();
  return TOPICS.find(([, pattern]) => pattern.test(text))?.[0] ?? 'architecture';
}

/** A small whole number that is always the same for the same words. */
export function coverSeed(value) {
  let hash = 7;
  for (const char of String(value ?? '')) hash = (hash * 31 + char.codePointAt(0)) % 1000003;
  return hash;
}
