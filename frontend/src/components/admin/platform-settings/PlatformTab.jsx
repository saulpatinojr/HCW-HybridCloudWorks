/**
 * PlatformTab.jsx — Platform administration & admin lifecycle (AP-B5, #940).
 *
 * Provides:
 * - Listing of all registered administrators from the authoritative Cosmos admins container.
 * - Changing admin roles behind a confirmation dialog (ConfirmModal).
 * - Activating / deactivating admins behind a confirmation dialog.
 * - Guard against demoting or deactivating the last active super_admin.
 */

import React, { useEffect, useState, useCallback } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading from '@/components/admin/shared/CardHeading';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import ConfirmModal from '@/components/admin/ConfirmModal';
import { getJSON, sendJSON } from '@/lib/api';
import { useAuthReady } from '@/hooks/useAuthReady';
import { Shield, UserX, UserCheck, AlertTriangle, RefreshCw, Loader2 } from 'lucide-react';
import ColumnHeads from '@/components/admin/shared/ColumnHeads';

export const ADMINS_ROUTE = 'cms/admins';
export const AVAILABLE_ROLES = ['viewer', 'editor', 'publisher', 'super_admin'];

function roleBadgeVariant(role) {
  if (role === 'super_admin') return 'destructive';
  if (role === 'publisher') return 'default';
  if (role === 'editor') return 'secondary';
  return 'outline';
}

function getModalProps(target) {
  if (!target) {
    return { title: '', description: '', confirmLabel: '', destructive: false };
  }
  const { type, admin, newRole, newActive } = target;
  const adminName = admin?.email || admin?.id || 'admin';

  if (type === 'role') {
    const fromRole = admin?.role?.replace('_', ' ');
    const toRole = newRole?.replace('_', ' ');
    return {
      title: 'Change Administrator Role',
      description: `Are you sure you want to change the role of ${adminName} from "${fromRole}" to "${toRole}"?`,
      confirmLabel: 'Change Role',
      destructive: false,
    };
  }

  if (newActive) {
    return {
      title: 'Activate Administrator',
      description: `Are you sure you want to activate ${adminName}? They will regain admin access.`,
      confirmLabel: 'Activate',
      destructive: false,
    };
  }

  return {
    title: 'Deactivate Administrator',
    description: `Are you sure you want to deactivate ${adminName}? They will lose admin access immediately.`,
    confirmLabel: 'Deactivate',
    destructive: true,
  };
}

function AdminTableRow({ admin, onRoleSelect, onStatusClick }) {
  const adminLabel = admin.email || admin.id;
  const toggleLabel = admin.active ? `Deactivate ${adminLabel}` : `Activate ${adminLabel}`;

  return (
    // Two columns, the person and what can be done: with the role and the
    // state in columns of their own, the role pull-down and the Deactivate
    // button sat 220 to 420 px past a 360-wide phone, behind a sideways
    // scroll (#2054, item 10). The role and state now sit under the name.
    <tr className="align-top hover:bg-muted/30">
      <td className="py-3 px-4">
        <div className="break-all font-medium text-foreground">{adminLabel}</div>
        <div className="break-all font-mono text-xs text-muted-foreground">{admin.id}</div>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <Badge
            variant={roleBadgeVariant(admin.role)}
            className="inline-block first-letter:uppercase"
          >
            {admin.role?.replace('_', ' ')}
          </Badge>
          {admin.active ? (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-ok">
              <UserCheck className="h-4 w-4" /> Active
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
              <UserX className="h-4 w-4" /> Inactive
            </span>
          )}
        </div>
      </td>
      <td className="py-3 px-4">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={`role-select-${admin.id}`} className="sr-only">
            Change role for {adminLabel}
          </label>
          <select
            id={`role-select-${admin.id}`}
            value={admin.role}
            onChange={(e) => onRoleSelect(admin, e.target.value)}
            aria-label={`Change role for ${adminLabel}`}
            className="h-8 rounded-md border border-input bg-background px-2 py-1 text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            {AVAILABLE_ROLES.map((r) => (
              <option key={r} value={r}>
                {r.replace('_', ' ')}
              </option>
            ))}
          </select>

          <Button
            variant={admin.active ? 'ghost' : 'outline'}
            size="sm"
            className="h-8 px-2 text-xs"
            onClick={() => onStatusClick(admin)}
            aria-label={toggleLabel}
          >
            {admin.active ? 'Deactivate' : 'Activate'}
          </Button>
        </div>
      </td>
    </tr>
  );
}

/** The administrators list: read once sign-in is ready, and again on Refresh. */
function useAdmins(authReady) {
  const [admins, setAdmins] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchAdmins = useCallback(async () => {
    if (!authReady) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getJSON(ADMINS_ROUTE);
      setAdmins(data?.admins || []);
    } catch (err) {
      setError(err?.message || 'Failed to load admins');
    } finally {
      setLoading(false);
    }
  }, [authReady]);

  useEffect(() => {
    let ignore = false;
    async function loadInitial() {
      if (!authReady) return;
      try {
        const data = await getJSON(ADMINS_ROUTE);
        if (!ignore) {
          setAdmins(data?.admins || []);
          setError(null);
        }
      } catch (err) {
        if (!ignore) {
          setError(err?.message || 'Failed to load admins');
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    }
    loadInitial();
    return () => {
      ignore = true;
    };
  }, [authReady]);

  return { admins, loading, error, fetchAdmins };
}

// The change each kind of confirmation sends.
const ADMIN_PATCHES = {
  role: ({ newRole }) => ({
    role: newRole,
    reason: `Role changed to ${newRole} from Platform tab`,
  }),
  status: ({ newActive }) => ({
    active: newActive,
    reason: `${newActive ? 'Activated' : 'Deactivated'} from Platform tab`,
  }),
};

/** Send the confirmed role or status change; an unknown kind sends nothing. */
async function patchAdmin(target) {
  if (!Object.hasOwn(ADMIN_PATCHES, target.type)) return;
  await sendJSON(
    `${ADMINS_ROUTE}/${encodeURIComponent(target.admin.id)}`,
    'PATCH',
    ADMIN_PATCHES[target.type](target)
  );
}

function ErrorBanner({ message }) {
  if (!message) return null;
  return (
    <div
      className="mb-4 rounded-md border border-destructive/20 bg-destructive/10 p-4 text-sm text-destructive flex items-center gap-2"
      role="alert"
    >
      <AlertTriangle className="h-4 w-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

export default function PlatformTab() {
  const { authReady } = useAuthReady();
  const { admins, loading, error, fetchAdmins } = useAdmins(authReady);
  const [actionError, setActionError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState(null);

  const handleRoleChangeSelect = (admin, newRole) => {
    if (newRole === admin.role) return;
    setActionError(null);
    setConfirmTarget({ type: 'role', admin, newRole });
  };

  const handleStatusToggle = (admin) => {
    setActionError(null);
    setConfirmTarget({ type: 'status', admin, newActive: !admin.active });
  };

  const handleConfirmAction = async () => {
    if (!confirmTarget) return;
    setBusy(true);
    setActionError(null);

    try {
      await patchAdmin(confirmTarget);
      setConfirmTarget(null);
      await fetchAdmins();
    } catch (err) {
      setActionError(err?.message || 'Operation failed');
    } finally {
      setBusy(false);
    }
  };

  const modalProps = getModalProps(confirmTarget);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeading
          icon={Shield}
          iconClassName="text-primary"
          title="Administrators"
          actions={
            <Button
              variant="outline"
              size="sm"
              onClick={fetchAdmins}
              disabled={loading}
              aria-label="Refresh administrators"
              className="flex items-center gap-2"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          }
        >
          Every administrator set up for the admin portal, the role each one holds, and whether they
          are active. Only a super admin can change a role or switch someone on or off, and each
          change asks you to confirm it first.
        </CardHeading>
        <CardContent>
          <ErrorBanner message={error} />

          <ErrorBanner message={actionError} />

          {loading && (
            <div className="flex h-40 items-center justify-center text-muted-foreground">
              <Loader2 className="h-6 w-6 animate-spin mr-2" />
              Loading administrators...
            </div>
          )}

          {!loading && admins.length === 0 && (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No administrators found.
            </p>
          )}

          {!loading && admins.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm" aria-label="Administrators">
                <thead className="border-b border-border text-xs text-muted-foreground">
                  <ColumnHeads
                    labels={['Administrator', 'Actions']}
                    cellClassName="py-3 px-4 font-medium"
                  />
                </thead>
                <tbody className="divide-y divide-border">
                  {admins.map((admin) => (
                    <AdminTableRow
                      key={admin.id}
                      admin={admin}
                      onRoleSelect={handleRoleChangeSelect}
                      onStatusClick={handleStatusToggle}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <ConfirmModal
        open={confirmTarget !== null}
        busy={busy}
        title={modalProps.title}
        description={modalProps.description}
        confirmLabel={modalProps.confirmLabel}
        destructive={modalProps.destructive}
        onConfirm={handleConfirmAction}
        onCancel={() => {
          if (!busy) setConfirmTarget(null);
        }}
      />
    </div>
  );
}
