/**
 * Add a date, on the Calendar: an exam or a voucher in the form right here,
 * or a talk, which has a page of its own. Exams and vouchers are the owner's
 * (cert-plans); to another role, and while the server is older than this
 * page, the button goes straight to the talk form.
 */
import React, { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import PlanDialog from '@/components/admin/cert-plans/PlanDialog';
import usePlans, { useCertNames } from '@/components/admin/cert-plans/usePlans';
import { satisfiesRole } from '@/config/adminNav';
import { useAdminRole } from '@/hooks/useAdminRole';
import { LINK_PARAMS } from '@/lib/itemLinks';

export const NEW_TALK_HREF = `/admin/speaking?${LINK_PARAMS.talk}=new`;
const KINDS = [
  { id: 'exams', label: 'Exam' },
  { id: 'vouchers', label: 'Voucher' },
];
const CHOICE = 'flex min-h-10 flex-1 items-center justify-center rounded-btn px-4 font-medium';

function KindChoice({ type, onType }) {
  return (
    <div role="group" aria-label="What kind" className="flex rounded-btn bg-muted p-1">
      {KINDS.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          aria-pressed={type === id}
          onClick={() => onType(id)}
          className={`${CHOICE} ${
            type === id
              ? 'bg-card font-semibold text-foreground shadow-sm'
              : 'text-muted-foreground'
          }`}
        >
          {label}
        </button>
      ))}
      <Link to={NEW_TALK_HREF} className={`${CHOICE} text-muted-foreground no-underline`}>
        Talk
      </Link>
    </div>
  );
}

/** @param {{ enabled: boolean, onSaved: () => void }} props */
export default function AddDate({ enabled, onSaved }) {
  const role = useAdminRole();
  const owner = role === null || satisfiesRole(role, 'super_admin');
  const [type, setType] = useState(null);
  const plans = usePlans(enabled && owner);
  const certs = useCertNames(type !== null);

  if (!owner || plans.missing || plans.error) {
    return (
      <Button asChild>
        <Link to={NEW_TALK_HREF}>Add a talk</Link>
      </Button>
    );
  }
  return (
    <>
      <Button onClick={() => setType('exams')}>Add a date</Button>
      {type && (
        <PlanDialog
          key={type}
          type={type}
          certs={certs}
          vouchers={plans.vouchers}
          above={<KindChoice type={type} onType={setType} />}
          onClose={() => setType(null)}
          onSaved={() => {
            setType(null);
            plans.refresh();
            onSaved();
          }}
        />
      )}
    </>
  );
}
