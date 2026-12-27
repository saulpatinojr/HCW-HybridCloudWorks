import React from 'react';
import ProviderBlogPage from '@/components/shared/ProviderBlogPage';

export default function AWSBlogPage() {
  return (
    <ProviderBlogPage
      provider="aws"
      title="AWS Architecture Blog"
      subtitle="Expert insights on AWS architecture, engineering practices, and cloud-native strategies."
      metaTitle="AWS Architecture Blog | HCW"
      metaDesc="Expert insights on AWS architecture, engineering practices, and cloud-native strategies. Practical patterns, playbooks, and guidance from real-world deployments."
    />
  );
}
