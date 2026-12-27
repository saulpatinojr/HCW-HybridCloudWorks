import React from 'react';
import ProviderBlogPage from '@/components/shared/ProviderBlogPage';

export default function TerraformBlogPage() {
  return (
    <ProviderBlogPage
      provider="terraform"
      title="Terraform Engineering Blog"
      subtitle="Infrastructure as code patterns, module design, state management, and GitOps workflows for scalable Terraform deployments."
      metaTitle="Terraform Engineering Blog | HCW"
      metaDesc="Terraform best practices, module design patterns, state management, and IaC workflows for enterprise deployments."
      gradientFrom="from-terraform-primary"
      gradientTo="to-terraform-primary"
      accentColor="bg-violet-400"
      accentBorder="border-violet-400/60 text-violet-200"
      accentHover="group-hover:text-violet-300"
    />
  );
}
