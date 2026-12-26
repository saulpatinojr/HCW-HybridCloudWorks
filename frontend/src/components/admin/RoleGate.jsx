import React, { useId } from 'react';
import { cn } from '@/lib/utils';
import { useAdminRole } from '@/hooks/useAdminRole';
import { roleLabel, roleLevel, satisfiesRole } from '@/config/adminNav';

/**
 * RoleGate — a control the signed-in admin cannot use says so before the
 * round trip (AP-F4, #928).
 *
 * Usage:
 *   <RoleGate minRole="publisher" reason="Publishing needs the publisher role.">
 *     <Button onClick={publish}>Publish</Button>
 *   </RoleGate>
 *
 * `minRole`, the registry's own word (adminNav.js), and not `role`: a `role`
 * prop on a JSX element reads as an ARIA role to jsx-a11y, which refuses
 * "publisher" as one, and it would read that way to a person too.
 *
 * With the role, or above it, the children render exactly as written. Below
 * it, each child element is rendered with `aria-disabled="true"`, its click
 * replaced by a no-op, and the reason beneath it as visible text that the
 * control names through `aria-describedby`, ahead of any description the
 * control already names (the reason is added, never put in its place) — so a
 * screen reader hears
 * "Publish, unavailable, Publishing needs the publisher role" where a sighted
 * user reads the same sentence under the button. `aria-disabled` rather than
 * `disabled`, deliberately: a `disabled` button leaves the tab order and
 * announces nothing, which is a control that vanished rather than one that
 * explains itself (ConfirmModal.jsx takes the same view of the browser's own
 * confirm dialog).
 *
 * THIS IS NOT A SECURITY CONTROL. The server's requireRole still answers
 * every request on its own; this only stops the admin finding that out from
 * a 403. So when the role is not known — no AdminRoleProvider above, which
 * in the app never happens (AdminAuthGuard provides it) — the gate has
 * nothing to say and renders the children untouched, rather than telling a
 * publisher they are not one.
 *
 * @param {{
 *   minRole: string,
 *   reason?: string,
 *   className?: string,
 *   children: React.ReactNode,
 * }} props
 */
export default function RoleGate({ minRole, reason, className, children }) {
  const current = useAdminRole();
  const reasonId = useId();
  // A typo in a call site ("publishor") must fail at the render, not quietly
  // gate the control for everyone — the same rule as the server's requireRole.
  if (!roleLevel(minRole)) {
    throw new Error(`RoleGate: unknown role ${JSON.stringify(minRole)}`);
  }

  if (current === null || satisfiesRole(current, minRole)) return <>{children}</>;

  const text = reason || roleGateReason(minRole, current);
  const gated = gateControls(children, reasonId);

  return (
    <span
      className={cn('inline-flex flex-col items-start gap-1', className)}
      data-role-gate={minRole}
    >
      <span className="inline-flex flex-wrap items-center gap-2">{gated}</span>
      <span id={reasonId} className="text-xs text-muted-foreground">
        {text}
      </span>
    </span>
  );
}

/** The click below the role: nothing happens, so the request and its 403 never start. */
const blocked = (event) => event.preventDefault();

/**
 * Each control among the children, gated. `React.Children.map` does not look
 * inside a Fragment, so a control written as `<><Button /></>` would keep its
 * own onClick and no aria-disabled, and a below-role user could still start
 * the request (CodeRabbit on #1183); a Fragment's children are therefore
 * gated in turn, and the Fragment itself, which takes no props but a key, is
 * rebuilt around them rather than cloned.
 */
function gateControls(children, reasonId) {
  return React.Children.map(children, (child) => {
    if (!React.isValidElement(child)) return child;
    if (child.type === React.Fragment) {
      return (
        <React.Fragment key={child.key}>
          {gateControls(child.props.children, reasonId)}
        </React.Fragment>
      );
    }
    return React.cloneElement(child, {
      'aria-disabled': 'true',
      'aria-describedby': describedByWith(reasonId, child.props['aria-describedby']),
      onClick: blocked,
      className: cn(child.props.className, 'cursor-not-allowed opacity-50'),
    });
  });
}

/**
 * The control's description below the role: why it is off first, then
 * whatever lines the control already named, so its own hint is still read.
 */
function describedByWith(reasonId, own) {
  return [reasonId, own].filter(Boolean).join(' ');
}

/** The sentence shown when a call site gives none. */
export function roleGateReason(required, current) {
  return `Needs the ${roleLabel(required).toLowerCase()} role; you are signed in as ${roleLabel(current).toLowerCase()}.`;
}
