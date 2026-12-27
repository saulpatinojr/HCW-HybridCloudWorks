import React from 'react';
import { usePublicData } from '@/hooks/usePublicData';
import { fetchPublicContentList } from '@/lib/publicApi';
import { isProviderDoc, mapDynamicBlueprint } from './blueprintModel';
import DesignGallery from './DesignGallery';

/**
 * A provider's design list: what has been published for it, then the designs
 * that come with the site. A published design whose category is not one of the
 * page's takes the page's first.
 *
 * @param {object} props
 * @param {string} props.provider
 * @param {string} props.title
 * @param {string} props.lead
 * @param {{ title: string, description: string }} props.meta
 * @param {string[]} props.categories
 * @param {string} props.icon the icon of a published design that names none
 * @param {object[]} props.designs the designs that come with the site
 */
export default function PublishedDesignGallery({ provider, categories, icon, designs, ...page }) {
  const [first] = categories;
  // Published-only is enforced server-side by the public API.
  const { data: docs } = usePublicData(
    () => fetchPublicContentList({ type: 'architecture', limit: 250 }),
    'architecture:content'
  );
  const categoryOf = (value) => (categories.includes(value) ? value : first);
  const published = (docs || [])
    .filter((doc) => isProviderDoc(doc, provider))
    .map((doc, index) => mapDynamicBlueprint(doc, index, categoryOf, { category: first, icon }));

  return (
    <DesignGallery
      {...page}
      provider={provider}
      categories={categories}
      designs={[...published, ...designs]}
    />
  );
}
