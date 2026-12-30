import { describe, expect, it } from 'vitest';
import { TOPIC_TAGS as PLUGIN_TOPIC_TAGS } from '../../../../obsidian-plugin/src/vault-convention-data.js';
import { classifyCandidate } from './classify.js';
import { TAG_KEYWORDS, TOPIC_TAGS, keywordHits } from './tag-registry.js';

describe('the controlled tag list', () => {
  it('is the vault convention\'s list, so the router never gives a tag the vault does not have', () => {
    expect([...TOPIC_TAGS]).toEqual([...PLUGIN_TOPIC_TAGS]);
  });

  it('has a keyword table for every tag, and none for a tag that is not on the list', () => {
    expect(Object.keys(TAG_KEYWORDS).sort()).toEqual([...TOPIC_TAGS].sort());
    for (const words of Object.values(TAG_KEYWORDS)) expect(words.length).toBeGreaterThan(0);
  });
});

describe('keywordHits', () => {
  it('matches whole words only: "ai" is found in "AI agents" and never inside another word', () => {
    expect(keywordHits('AI agents for a made-up team')['topic/ai']).toEqual(['ai']);
    expect(keywordHits('maintain the plan in Spain, said the email')['topic/ai']).toBeUndefined();
  });

  it('matches a phrase across spaces and hyphens, whatever its capitals', () => {
    expect(keywordHits('Running ON-PREM like a region')['topic/hybrid-cloud']).toEqual(['on prem']);
  });

  it('counts a phrase and the word inside it as one piece of evidence', () => {
    expect(keywordHits('Azure Arc for a lab')['topic/azure']).toEqual(['azure arc']);
  });
});

describe('classifyCandidate', () => {
  it('admits a capture with two different words for one tag', () => {
    const reading = classifyCandidate({ text: 'Notes on Terraform modules and GitHub Actions for an example lab.' });
    expect(reading).toMatchObject({ outcome: 'admit', reason: 'fits-existing-tag', tags: ['topic/devops'] });
    expect(reading.why['topic/devops']).toEqual(expect.arrayContaining(['terraform', 'github actions']));
  });

  it('holds a middle-confidence capture (one word for a tag) and never admits it', () => {
    const reading = classifyCandidate({ text: 'A thought about Terraform for the example project later.' });
    expect(reading).toMatchObject({ outcome: 'propose', reason: 'middle-confidence', tags: ['topic/devops'] });
  });

  it('holds real text that no tag fits as a proposed new area, with its most frequent words', () => {
    const reading = classifyCandidate({ text: 'Sourdough starter timing: sourdough needs warmth, and starter needs flour.' });
    expect(reading.outcome).toBe('propose');
    expect(reading.reason).toBe('new-area');
    expect(reading.tags).toEqual([]);
    expect(reading.proposedTerms).toEqual(['sourdough', 'starter', 'flour']);
  });

  it('drops a capture that says too little, with its reason', () => {
    expect(classifyCandidate({ text: 'ok thanks' })).toMatchObject({ outcome: 'drop', reason: 'not-useful', tags: [] });
  });

  it('reads a saved address\'s host and path as well as its text', () => {
    const reading = classifyCandidate({
      text: 'Read this later, it looks useful.',
      url: 'https://example.com/blog/kubernetes-helm-charts',
    });
    expect(reading).toMatchObject({ outcome: 'admit', tags: ['topic/kubernetes'] });
  });

  it('does not drop a saved link with a short note when its address says what it is', () => {
    expect(classifyCandidate({ text: 'read later', url: 'https://example.com/docs/aks/terraform' }).outcome).not.toBe('drop');
  });

  it('counts two forms of one word as one piece of evidence', () => {
    expect(keywordHits('Call the insurance agent about the agents fees')['topic/agents']).toEqual(['agent']);
    expect(classifyCandidate({ text: 'Call the insurance agent about the agents fees' }).outcome).toBe('propose');
  });

  it('counts two names of one thing, and a web address\'s ending, as no second piece of evidence', () => {
    for (const text of [
      'Kubernetes (K8s) is on my mind this week.',
      'The Model Context Protocol (MCP) came up again today.',
      'Is it on-prem or on premises, I keep asking.',
      'See claude.ai for the dinner recipes.',
      'A generative AI, or GenAI, thought for later.',
    ])
      expect({ text, outcome: classifyCandidate({ text }).outcome }).toEqual({ text, outcome: 'propose' });
    const saved = classifyCandidate({ text: 'Dinner recipes for later.', url: 'https://claude.ai/share/example' });
    expect(saved).toMatchObject({ outcome: 'propose', tags: ['topic/ai'] });
  });

  it('reads a saved address whose % codes cannot be read as it is written', () => {
    const reading = classifyCandidate({ text: 'Read this', url: 'https://example.com/kubernetes/helm/100%' });
    expect(reading).toMatchObject({ outcome: 'admit', tags: ['topic/kubernetes'] });
  });

  it('gives at most five tags', () => {
    const reading = classifyCandidate({
      text: 'Azure Bicep, AWS EC2, GCP BigQuery, Kubernetes Helm, Docker Podman, Terraform Ansible, FinOps chargeback.',
    });
    expect(reading.outcome).toBe('admit');
    expect(reading.tags).toHaveLength(5);
  });
});
