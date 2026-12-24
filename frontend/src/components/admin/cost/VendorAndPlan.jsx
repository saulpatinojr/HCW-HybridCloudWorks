/**
 * The start of a ledger row's second line: "Vendor · Plan · ". The vendor is
 * text the owner typed; when it means exactly one service card
 * (integrations/serviceForVendor.js) it is a link to that card on
 * Integrations, where the service is explained and tested.
 */
import React from 'react';
import AdminLink from '@/components/admin/shared/AdminLink';
import { serviceForVendor } from '@/components/admin/integrations/serviceForVendor';
import { serviceCardHref } from '@/lib/itemLinks';

function VendorName({ vendor }) {
  const service = serviceForVendor(vendor);
  if (!service) return vendor;
  return (
    <AdminLink
      to={serviceCardHref(service)}
      title={`Open ${service.name}'s card on Integrations`}
      aria-label={`${vendor}: open its card on Integrations`}
    >
      {vendor}
    </AdminLink>
  );
}

export default function VendorAndPlan({ vendor, plan }) {
  const parts = [vendor ? <VendorName key="vendor" vendor={vendor} /> : null, plan || null].filter(
    Boolean
  );
  return parts.map((part, index) => (
    <React.Fragment key={index === 0 && vendor ? 'vendor' : 'plan'}>
      {part}
      {' · '}
    </React.Fragment>
  ));
}
