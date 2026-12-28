import { useEffect, useState } from 'react';
import { hasDesignDetails, loadDesignDetails } from '@/data/designDetails';

/**
 * The long part of a built-in design (its services, assessment, Terraform and
 * cost), loaded after the page is up. `pending` is true until it is there, so
 * the page can show its sections before their content arrives. If the file
 * cannot be loaded, the page shows what it had without it.
 */
export function useDesignDetails(provider, slug) {
  const wanted = hasDesignDetails(provider, slug) ? `${provider}/${slug}` : '';
  const [loaded, setLoaded] = useState({ design: '', details: null });

  useEffect(() => {
    if (!wanted) return undefined;
    let current = true;
    loadDesignDetails(provider, slug)
      .catch(() => null)
      .then((details) => {
        if (current) setLoaded({ design: wanted, details });
      });
    return () => {
      current = false;
    };
  }, [wanted, provider, slug]);

  const arrived = loaded.design === wanted;
  return { details: arrived ? loaded.details : null, pending: Boolean(wanted) && !arrived };
}
