import { usePublicData } from '@/hooks/usePublicData';
import { fetchPublicContentList } from '@/lib/publicApi';

/**
 * The published designs, asked for exactly as the provider designs pages
 * ask: the same request under the same key. Nothing is kept between pages, so
 * opening this page after a provider's page asks again.
 *
 * @returns {{ docs: object[], failed: boolean }}
 */
export function usePublishedDesigns() {
  const { data, error } = usePublicData(
    () => fetchPublicContentList({ type: 'architecture', limit: 250 }),
    'architecture:content'
  );
  return { docs: data || [], failed: Boolean(error) };
}
