import React from 'react';
import ProviderBlogPage from '@/components/shared/ProviderBlogPage';

export default function VMwareBlogPage() {
  return (
    <ProviderBlogPage
      provider="vmware"
      title="VMware Engineering Blog"
      subtitle="Private cloud architecture, VMware Cloud Foundation, NSX networking, and hybrid-cloud migration insights."
      metaTitle="VMware Engineering Blog | HCW"
      metaDesc="VMware architecture guides, VCF deep dives, vSphere and NSX best practices, and hybrid cloud insights."
    />
  );
}
