import { useMemo } from 'react';
import { fetchPublicCertRetirements } from '@/lib/publicApi';
import { withRetirementDates } from '@/lib/certRetirements';
import { usePublicData } from './usePublicData';

/**
 * A provider's certifications with the retirement dates its own pages give
 * today, and the server's answer itself. The answer is fetched in an effect,
 * so the pre-rendered page and the first render in the browser both show the
 * catalogue as it was built, and agree. It stays that way when the server
 * does not answer.
 *
 * @param {string} provider the Learn page's provider, such as `azure`
 * @param {object[]} certifications the provider's catalogue
 */
export function useCertRetirements(provider, certifications) {
  const { data: live } = usePublicData(
    () => fetchPublicCertRetirements({ platform: provider }),
    `cert-retirements:${provider}`
  );
  const dated = useMemo(() => withRetirementDates(certifications, live), [certifications, live]);
  return { certifications: dated, live };
}
