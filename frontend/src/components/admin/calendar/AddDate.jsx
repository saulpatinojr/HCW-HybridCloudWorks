/**
 * Adding a date, from the Calendar: an exam or a voucher on the Cert tracker,
 * which is the owner's alone, and a talk on its own page.
 */
import React from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { satisfiesRole } from '@/config/adminNav';
import { useAdminRole } from '@/hooks/useAdminRole';
import { LINK_PARAMS, trackerHref } from '@/lib/itemLinks';

export const NEW_TALK_HREF = `/admin/speaking?${LINK_PARAMS.talk}=new`;

export default function AddDate() {
  const role = useAdminRole();
  const owner = role === null || satisfiesRole(role, 'super_admin');
  return (
    <>
      {owner && (
        <Button asChild>
          <Link to={trackerHref(null)}>Add an exam or voucher</Link>
        </Button>
      )}
      <Button asChild variant={owner ? 'outline' : 'default'}>
        <Link to={NEW_TALK_HREF}>Add a talk</Link>
      </Button>
    </>
  );
}
