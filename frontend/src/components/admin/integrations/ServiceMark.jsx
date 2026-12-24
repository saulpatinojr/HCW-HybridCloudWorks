import React from 'react';
import OrganisationLogo from '@/components/admin/shared/OrganisationLogo';
import { organisationLogo } from '@/lib/organisationLogos';

/**
 * The picture beside a service's name on the Integrations Page: the
 * service's own logo when the logo table has one for its id, and the grey
 * icon the registry gives it when it does not (a service that is the
 * site's own, or a vendor with no logo file yet).
 *
 * @param {object} props
 * @param {{id: string, icon: React.ComponentType}} props.service
 * @param {'xs'|'sm'} [props.size] the logo tile's size
 * @param {string} [props.iconClassName] the fallback icon's size
 */
export default function ServiceMark({ service, size = 'sm', iconClassName = 'h-5 w-5' }) {
  if (organisationLogo(service.id)) {
    return <OrganisationLogo name={service.id} size={size} />;
  }
  const Icon = service.icon;
  return (
    <Icon className={`mt-0.5 shrink-0 text-muted-foreground ${iconClassName}`} aria-hidden="true" />
  );
}
