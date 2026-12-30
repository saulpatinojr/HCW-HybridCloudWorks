/**
 * brain-capture/tag-registry.js — the controlled topic tags the capture
 * router may give a note, and the words that point at each one (#2476,
 * Part A, slice one, step 2).
 *
 * The tags are the vault's own list (`TOPIC_TAGS` in
 * obsidian-plugin/src/vault-convention-data.js, described on
 * docs/standards/vault-convention.md). The server cannot import the plugin's
 * file at run time, because only `functions/` is deployed, so the list is
 * copied here and classify.test.js fails when the two differ. Adding a
 * tag is an owner decision, made in both lists together; the router never
 * adds one on its own.
 *
 * Each tag has a short table of words and phrases. Forms of one word are
 * one entry ("speaking|speaker"), and every entry also matches its plural
 * ("agent" finds "agents"), so two forms of one word are one piece of
 * evidence, not two. So are two names of one thing ("kubernetes|k8s"). A
 * word counts only as a whole word (so "ai" is found in "AI agents" and never
 * in "maintain" or "Spain"), whatever its capitals, and the ending of a web
 * address is not a word (the "ai" of "claude.ai"). The table is deliberately narrow: a word
 * that means something else in ordinary speech ("pipeline", "session",
 * "container") is left out, because a wrong tag on a private note is worse
 * than no tag. Nothing here does I/O.
 */

export const TOPIC_TAGS = Object.freeze([
  'topic/azure',
  'topic/aws',
  'topic/gcp',
  'topic/hybrid-cloud',
  'topic/agents',
  'topic/ai',
  'topic/kubernetes',
  'topic/docker',
  'topic/devops',
  'topic/security',
  'topic/finops',
  'topic/data',
  'topic/speaking',
  'topic/mission-control',
]);

/** Words and phrases for each tag, in lower case. `a|b` is one entry with two forms. A phrase is matched with any run of spaces, hyphens or slashes between its words. */
export const TAG_KEYWORDS = Object.freeze({
  'topic/azure': ['azure', 'entra', 'bicep', 'aks', 'azure arc', 'cosmos db', 'azure functions', 'app service'],
  'topic/aws': ['aws|amazon web services', 'ec2', 'eks', 'cloudformation', 'bedrock'],
  'topic/gcp': ['gcp', 'google cloud', 'bigquery', 'gke', 'cloud run', 'vertex ai'],
  'topic/hybrid-cloud': ['hybrid cloud', 'on prem|on premises', 'azure arc', 'azure local', 'azure stack', 'data center|datacenter'],
  'topic/agents': ['agent|agentic', 'mcp|model context protocol', 'multi agent'],
  'topic/ai': ['ai', 'llm', 'generative ai|genai', 'machine learning', 'openai', 'claude', 'gpt', 'rag', 'foundry'],
  'topic/kubernetes': ['kubernetes|k8s', 'aks', 'eks', 'gke', 'helm', 'kubectl'],
  'topic/docker': ['docker|dockerfile', 'docker compose', 'container image', 'podman'],
  'topic/devops': ['devops', 'ci cd|cicd', 'github actions', 'azure devops', 'terraform', 'ansible', 'gitops', 'infrastructure as code'],
  'topic/security': ['security', 'zero trust', 'vulnerability|vulnerabilities', 'cve', 'defender', 'sentinel', 'least privilege', 'mfa', 'phishing'],
  'topic/finops': ['finops', 'cost optimization|cost optimisation', 'reserved instances', 'savings plan', 'cloud cost', 'cost management', 'chargeback', 'showback'],
  'topic/data': ['data platform', 'data lake', 'database', 'sql', 'databricks', 'snowflake', 'etl', 'power bi', 'microsoft fabric'],
  'topic/speaking': ['conference', 'call for papers|cfp', 'keynote', 'meetup', 'webinar', 'speaking|speaker'],
  'topic/mission-control': ['mission control'],
});

const escape = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** One expression per keyword: whole words only, any run of spaces, hyphens or slashes between the words of a phrase. */
const PATTERNS = Object.freeze(
  Object.fromEntries(
    Object.entries(TAG_KEYWORDS).map(([tag, words]) => [
      tag,
      words.map((entry) => {
        const forms = entry.split('|').map((form) => form.split(' ').map(escape).join('[\\s/-]+'));
        return {
          word: entry.split('|')[0],
          pattern: new RegExp(`(?<![\\p{L}\\p{N}]|[\\p{L}\\p{N}]\\.)(?:${forms.join('|')})s?(?![\\p{L}\\p{N}])`, 'iu'),
        };
      }),
    ]),
  ),
);

/**
 * For each tag, the distinct keywords found in the text, as whole words.
 * Only tags with at least one keyword are in the answer.
 *
 * @param {string} text
 * @returns {Record<string, string[]>}
 */
export function keywordHits(text) {
  const haystack = String(text || '').normalize('NFKC');
  const hits = {};
  for (const [tag, patterns] of Object.entries(PATTERNS)) {
    const found = patterns.filter(({ pattern }) => pattern.test(haystack)).map(({ word }) => word);
    // "azure arc" holds "azure": one mention is one piece of evidence, not two.
    const distinct = found.filter((word) => !found.some((other) => other !== word && ` ${other} `.includes(` ${word} `)));
    if (distinct.length) hits[tag] = distinct;
  }
  return hits;
}

export const isTopicTag = (tag) => TOPIC_TAGS.includes(tag);
