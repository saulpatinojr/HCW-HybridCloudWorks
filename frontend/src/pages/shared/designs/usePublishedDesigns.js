import { usePublicData } from '@/hooks/usePublicData';
import { fetchPublicContentList } from '@/lib/publicApi';
import { needsOlderCollection } from './designIndex';

/**
 * The published designs, asked for exactly as the provider designs pages
 * ask: the same request under the same key for the current collection, and
 * the older collection once the current one has been read (or could not
 * be) and holds nothing for AWS or for Azure, which is when those two pages
 * read it. Nothing is kept between pages, so opening this page after a
 * provider's page asks again.
 *
 * @returns {{ current: object[], older: object[], failed: boolean }}
 */
export function usePublishedDesigns() {
  const now = usePublicData(
    () => fetchPublicContentList({ type: 'architecture', limit: 250 }),
    'architecture:content'
  );
  const current = now.data || [];
  const readOlder = !now.loading && needsOlderCollection(current);
  const before = usePublicData(
    () => fetchPublicContentList({ type: 'architecture', limit: 250, source: 'blogs' }),
    readOlder ? 'architecture:legacy' : ''
  );
  return {
    current,
    older: before.data || [],
    failed: Boolean(now.error || before.error),
  };
}
