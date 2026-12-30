import { usePublicData } from '@/hooks/usePublicData';
import { fetchPublicContentList } from '@/lib/publicApi';

/**
 * The published designs, read the way the provider designs pages read them:
 * the same request under the same key, so a visitor who has opened one of
 * those pages is not asked twice. The older collection is read only when the
 * current one holds nothing, as on the AWS and Azure pages.
 *
 * @returns {{ docs: object[], loading: boolean, failed: boolean }}
 */
export function usePublishedDesigns() {
  const current = usePublicData(
    () => fetchPublicContentList({ type: 'architecture', limit: 250 }),
    'architecture:content'
  );
  const currentDocs = current.data || [];
  const needsOlder = !current.loading && !current.error && currentDocs.length === 0;
  const older = usePublicData(
    () => fetchPublicContentList({ type: 'architecture', limit: 250, source: 'blogs' }),
    needsOlder ? 'architecture:legacy' : ''
  );
  return {
    docs: currentDocs.length > 0 ? currentDocs : older.data || [],
    loading: current.loading || (needsOlder && older.loading),
    failed: Boolean(current.error || older.error),
  };
}
