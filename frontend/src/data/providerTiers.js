/**
 * The providers as the site search lists them: the three groups of the one
 * provider list (lib/providerRegistry.js), and for each provider the words
 * the search shows beside its name.
 *
 * Which providers there are, their order, their names and their group are
 * read from that list. Until 2026-12-30 this file had groups of its own
 * ("Platform Providers" for Terraform, Ansible and Docker, and "Service
 * Providers" for GitHub and FinOps), which disagreed with the home page.
 */
import { PROVIDERS_BY_GROUP } from '../lib/providerRegistry.js';

/** The line under each group's title. */
const GROUP_SUBTITLES = Object.freeze({
  cloud: 'Hyperscalers & Private Hybrid Cloud',
  framework: 'Developer Platforms & Cloud Governance',
  service: 'IaC, Automation & Container Runtimes',
});

const words = (fullName, icon, badge, role) => Object.freeze({ fullName, icon, badge, role });

/** What the search shows and matches for each provider, by provider. */
const SEARCH_WORDS = Object.freeze({
  azure: words(
    'Microsoft Azure',
    'cloud_queue',
    'Public Cloud',
    'Enterprise cloud, identity & Landing Zones'
  ),
  aws: words(
    'Amazon Web Services',
    'cloud',
    'Public Cloud',
    'Hyperscaler compute, networking & serverless'
  ),
  gcp: words(
    'Google Cloud Platform',
    'cloud_circle',
    'Public Cloud',
    'Global networking, data & Cloud Foundation'
  ),
  vmware: words(
    'VMware Cloud Foundation',
    'lan',
    'Private / Hybrid',
    'On-premises virtualization & hybrid cloud'
  ),
  github: words(
    'GitHub & Actions CI/CD',
    'commit',
    'DevOps & CI/CD',
    'Version control, automated workflows & security'
  ),
  finops: words(
    'FinOps Foundation (FOCUS 1.4)',
    'payments',
    'FOCUS 1.4',
    'Cloud cost governance & unit economics'
  ),
  terraform: words(
    'HashiCorp Terraform',
    'deployed_code',
    'IaC',
    'Declarative infrastructure provisioning & AVM'
  ),
  docker: words(
    'Docker & Agent Sandboxes',
    'layers',
    'Containers',
    'Container packaging, runtimes & desktop sandboxes'
  ),
  ansible: words(
    'Red Hat Ansible Automation',
    'terminal',
    'Automation',
    'Configuration management & machine orchestration'
  ),
});

export const PROVIDER_TIERS = Object.freeze(
  PROVIDERS_BY_GROUP.map((group) =>
    Object.freeze({
      id: group.id,
      title: group.title,
      subtitle: GROUP_SUBTITLES[group.id],
      providers: Object.freeze(
        group.providers.map(({ id, listLabel }) =>
          Object.freeze({ id, name: listLabel, path: `/${id}`, ...SEARCH_WORDS[id] })
        )
      ),
    })
  )
);

/** Every provider in one list, in the site's one order. */
export const ALL_TIER_PROVIDERS = Object.freeze(PROVIDER_TIERS.flatMap((tier) => tier.providers));
