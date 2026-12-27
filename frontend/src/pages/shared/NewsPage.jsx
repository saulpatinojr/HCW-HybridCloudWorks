import React from 'react';
import { Helmet } from 'react-helmet-async';
import { useProvider, useProviderConfig } from '@/context/ProviderContext';
import { useNewsData } from '@/hooks/useNewsData';
import CuratedArticlesGrid from '@/components/news/CuratedArticlesGrid';
import RssFeedTimeline from '@/components/news/RssFeedTimeline';
import PageIntro from '@/components/shared/PageIntro';
import PageSection from '@/components/shared/PageSection';

const NEWS_META = {
  azure: {
    title: 'Azure Platform News',
    subtitle: 'Latest from Microsoft Azure — announcements, architecture insights, and AI updates.',
  },
  aws: {
    title: 'AWS Cloud News',
    subtitle: 'Amazon Web Services updates — all day, everyday.',
  },
  gcp: {
    title: 'Google Cloud News',
    subtitle:
      'Google Cloud Platform updates — Vertex AI, GKE, BigQuery, and infrastructure innovations.',
  },
  github: {
    title: 'GitHub News',
    subtitle: 'GitHub updates — Copilot, Actions, security features, and developer tooling.',
  },
  terraform: {
    title: 'Terraform News',
    subtitle:
      'HashiCorp Terraform updates — IaC best practices, module releases, and cloud automation.',
  },
  finops: {
    title: 'FinOps News',
    subtitle:
      'FinOps Foundation updates — cloud cost optimization, frameworks, and financial operations.',
  },
  vmware: {
    title: 'VMware News',
    subtitle:
      'VMware by Broadcom updates — vSphere, Cloud Foundation, and private cloud operations.',
  },
  ansible: {
    title: 'Ansible News',
    subtitle:
      'Red Hat Ansible updates — automation platform releases, collections, and playbook practice.',
  },
  docker: {
    title: 'Docker News',
    subtitle: 'Docker updates — images, Docker Desktop, sandboxes, and container practice.',
  },
};

/** Deliberately generic. See the comment at the call site. */
const FALLBACK_META = {
  title: 'Platform News',
  subtitle: 'Cloud platform updates, announcements and architecture insights.',
};

export default function NewsPage({ provider: providerProp } = {}) {
  const ctxProvider = useProvider();
  const provider = providerProp || ctxProvider;
  const config = useProviderConfig();
  const { articles, rssItems, loading } = useNewsData(provider || null);

  // Falling back to NEWS_META.azure gave VMware and Ansible AZURE'S IDENTITY:
  // /vmware/news served the title "Azure Platform News" and Azure's copy, at
  // HTTP 200, on an indexable URL (#183). A neutral fallback is wrong in a way
  // a reader can see; another provider's identity is wrong in a way that looks
  // deliberate. `newsPage.providers.test.js` fails if a VALID_PROVIDERS entry
  // has no row here, so the fallback should now be unreachable.
  const meta = NEWS_META[provider] || FALLBACK_META;

  return (
    <>
      <Helmet>
        <title>{`${meta.title} | Hybrid Cloud Works`}</title>
        <meta name="description" content={meta.subtitle} />
        <meta property="og:title" content={meta.title} />
        <meta property="og:description" content={meta.subtitle} />
      </Helmet>

      <div className="page-shell flex-grow">
        <PageIntro title={meta.title} lead={meta.subtitle.replace(' — ', ': ')} />

        <div className="grid grid-cols-1 items-start gap-x-8 gap-y-12 lg:grid-cols-[2fr_1fr]">
          <CuratedArticlesGrid
            articles={articles}
            loading={loading}
            pagePath={`/${provider || ''}/news`}
            provider={(provider || '').toUpperCase()}
          />
          <PageSection title="From the feeds">
            <RssFeedTimeline items={rssItems} loading={loading} />
            <p className="mt-4 mb-0 text-ink-2">
              {`From the official ${config?.displayName || 'provider'} channels.`}
            </p>
          </PageSection>
        </div>
      </div>
    </>
  );
}
