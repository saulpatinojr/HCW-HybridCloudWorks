import React from 'react';
import { usePublicData } from '@/hooks/usePublicData';
import { fetchPublicContentList } from '@/lib/publicApi';
import { isProviderDoc, mapDynamicBlueprint } from './blueprintModel';
import DesignGallery from './DesignGallery';
import { GALLERY_PAGES } from './galleryPages';

/**
 * A provider's design list: what has been published for it, then the designs
 * that come with the site. Its words are in galleryPages.js.
 *
 * @param {{ provider: keyof typeof GALLERY_PAGES, designs: object[] }} props
 */
export default function PublishedDesignGallery({ provider, designs }) {
  const { categories, icon, ...page } = GALLERY_PAGES[provider];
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
