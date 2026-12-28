import React from 'react';
import ProviderBlogPage from '@/components/shared/ProviderBlogPage';

export default function GitHubBlogPage() {
  return (
    <ProviderBlogPage
      provider="github"
      title="GitHub Engineering Blog"
      subtitle="Practical guides on GitHub Actions, CI/CD workflows, developer tooling, and platform engineering best practices."
      metaTitle="GitHub Engineering Blog | HCW"
      metaDesc="GitHub Actions workflows, CI/CD best practices, developer tooling, and platform engineering insights from Hybrid Cloud Works."
    />
  );
}
