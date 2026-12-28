/**
 * The phone's drawer, behind Menu: every Blade and Page with its name as text,
 * because a phone has no hover, then the way back to the site and Sign out. It
 * is a Radix dialog, so focus stays in it and Escape closes it.
 */
import React from 'react';
import { Link, NavLink } from 'react-router';
import { Globe, LogOut } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { roleLabel } from '@/config/adminNav';
import { nameWithCount, pageCount, shownCount } from './counts';

const ROW =
  'flex min-h-12 w-full items-center gap-3 rounded-btn px-4 text-left text-base no-underline';
const ROW_IDLE = 'hover:bg-on-rail/10';

/** One Page: its icon, its name and what is waiting on it. */
function PageRow({ item, counts, onNavigate }) {
  const count = pageCount(item, counts);
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.end}
      aria-label={nameWithCount(item.label, count)}
      onClick={onNavigate}
      className={({ isActive }) =>
        `${ROW} ${isActive ? 'bg-pill font-semibold text-on-pill' : ROW_IDLE}`
      }
    >
      <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span className="flex-1">{item.label}</span>
      {count > 0 && (
        <span aria-hidden="true" className="text-sm tabular-nums">
          {shownCount(count)}
        </span>
      )}
    </NavLink>
  );
}

/**
 * @param {object} props
 * @param {boolean} props.open
 * @param {(open: boolean) => void} props.onOpenChange
 * @param {Array} props.groups the registry cut to the role (visibleNavFor)
 * @param {object} props.counts the badge counts (useDashboardCounts)
 * @param {string | null} props.role the signed-in role
 * @param {() => void} props.onSignOut
 */
export default function AdminMenu({ open, onOpenChange, groups, counts, role, onSignOut }) {
  const close = () => onOpenChange(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="admin-menu left-0 top-0 flex h-dvh w-80 max-w-[85vw] translate-x-0 translate-y-0 flex-col gap-0 rounded-l-none border-0 bg-rail p-0 text-on-rail data-[state=open]:slide-in-from-left data-[state=closed]:slide-out-to-left data-[state=open]:zoom-in-100 data-[state=closed]:zoom-out-100">
        <div className="shrink-0 px-6 pt-6 pb-4">
          <DialogTitle className="type-card-title">Admin menu</DialogTitle>
          <DialogDescription className="mt-1 text-sm text-inherit">
            {role ? `Your role: ${roleLabel(role)}` : 'Every page you can open'}
          </DialogDescription>
        </div>
        <nav aria-label="Admin menu" className="min-h-0 flex-1 space-y-6 overflow-y-auto px-2 pb-4">
          {groups.map((group) => (
            <div key={group.id}>
              {group.items.length > 1 && (
                <p className="mb-1 px-4 text-sm font-semibold">{group.label}</p>
              )}
              {group.items.map((item) => (
                <PageRow key={item.to} item={item} counts={counts} onNavigate={close} />
              ))}
            </div>
          ))}
        </nav>
        <div className="shrink-0 border-t border-on-rail/20 px-2 py-3">
          <Link to="/" onClick={close} className={`${ROW} ${ROW_IDLE}`}>
            <Globe className="h-5 w-5 shrink-0" aria-hidden="true" />
            Your site
          </Link>
          <button type="button" onClick={onSignOut} className={`${ROW} ${ROW_IDLE}`}>
            <LogOut className="h-5 w-5 shrink-0" aria-hidden="true" />
            Sign out
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
