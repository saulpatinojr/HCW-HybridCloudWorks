/**
 * The admin rail: a soft bar beside the page, the site's own side bar in the
 * portal's size, that drills down from Blades to Pages
 * (the state is shell/railView.js; the lists are the nav registry,
 * config/adminNav.js, already cut to the signed-in role).
 *
 *   every Blade            one Blade chosen
 *   ┌──────────┐           ┌──────────┐
 *   │    ⌂     │           │    ←     │
 *   │   Home   │           │   Back   │
 *   │    ⇄     │           │    ⇄     │  the Blade, pinned
 *   │ Pipeline │           │ Pipeline │
 *   │    ✦     │           │    ·     │  its Pages, smaller icons
 *   │ Enhanced │           │  Drafts  │
 *
 * Every control is an icon with its label beneath it, so nothing depends on
 * hover: a touch screen and a keyboard read the same rail a mouse does. The
 * label is the registry's, and the registry's one-sentence description is the
 * tooltip. A count that is waiting is part of the control's name ("Review
 * Queue, 3 waiting"), and a Blade's name carries the total of its Pages, so
 * the count is never colour or position alone.
 *
 * Motion is framer-motion's and small: the chosen Blade glides to the top
 * and the list fades in. Someone who has asked their system for reduced
 * motion gets neither.
 */
import React, { useEffect, useRef } from 'react';
import { NavLink } from 'react-router';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, ChevronLeft, LogOut } from 'lucide-react';
import BrandLogo from '@/components/shared/BrandLogo';
import { isPlainClick } from './clicks';

// One control: the icon in its own rounded box, the label under it. The box
// is what fills when the control is the current one, as on the site's side bar.
const CONTROL =
  'group flex w-full flex-col items-center gap-1 rounded-lg px-0.5 py-2 text-center text-xs leading-tight transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rail-foreground';
// A solid grey for the idle label, not the foreground faded with alpha (#933).
const IDLE = 'font-medium text-rail-muted hover:text-rail-foreground';
const ACTIVE = 'font-semibold text-rail-foreground';
const BOX =
  'relative flex h-8 w-12 items-center justify-center rounded-full transition-colors motion-reduce:transition-none';
const BOX_IDLE = 'group-hover:bg-rail-foreground/10';
// The current control's box is filled and its label bold, so "you are here" is
// a shape and a weight, not a tint alone.
const BOX_ACTIVE = 'bg-pill text-on-pill';

/** "3", or "99+" past two digits. */
const shownCount = (count) => (count > 99 ? '99+' : String(count));

/** A control's name with its waiting count folded in, so a screen reader hears it. */
const nameWithCount = (label, count) => (count > 0 ? `${label}, ${count} waiting` : label);

/** How many items are waiting on a Page (its badge), or 0 for a Page without a badge. */
const pageCount = (item, counts) => (item.badgeKey ? (counts?.[item.badgeKey] ?? 0) : 0);

/** The total waiting across a Blade's Pages. */
export const bladeCount = (group, counts) =>
  group.items.reduce((sum, item) => sum + pageCount(item, counts), 0);

/** The icon in its box, with the waiting count on its corner. The count is decoration: the name says it. */
function IconBox({ icon: Icon, active, count = 0, small = false }) {
  return (
    <span className={`${BOX} ${active ? BOX_ACTIVE : BOX_IDLE}`}>
      <Icon className={`${small ? 'h-4 w-4' : 'h-5 w-5'} shrink-0`} aria-hidden="true" />
      {count > 0 && (
        <span
          aria-hidden="true"
          className="absolute -top-2 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full border border-rail bg-primary px-1 text-xs font-semibold leading-none text-primary-foreground tabular-nums"
        >
          {shownCount(count)}
        </span>
      )}
    </span>
  );
}

/** The label under an icon: two lines at most, so a long name never pushes the rail out of line. */
function Label({ children }) {
  return <span className="line-clamp-2 w-full break-words">{children}</span>;
}

/** One Blade on the all-Blades rail: a button that drills into its Pages. */
function BladeButton({ group, counts, onSelect, layoutId }) {
  const count = bladeCount(group, counts);
  return (
    <motion.button
      layoutId={layoutId}
      type="button"
      title={group.description}
      aria-label={nameWithCount(group.label, count)}
      data-rail-focus={`blade:${group.id}`}
      onClick={() => onSelect(group.id)}
      className={`${CONTROL} ${IDLE}`}
    >
      <IconBox icon={group.icon} count={count} />
      <Label>{group.label}</Label>
    </motion.button>
  );
}

/** One Page: a link. A smaller icon than a Blade's, so the two levels read apart. */
function PageLink({ item, counts, small = true, focusKey, onChosen }) {
  const count = pageCount(item, counts);
  return (
    <NavLink
      to={item.to}
      end={item.end}
      title={item.description}
      aria-label={nameWithCount(item.label, count)}
      data-rail-focus={focusKey}
      // A plain click only: Ctrl-click opens the Page in a new browser tab and
      // must leave this one as it is.
      onClick={(event) => {
        if (isPlainClick(event)) onChosen?.(item);
      }}
      className={({ isActive }) => `${CONTROL} ${isActive ? ACTIVE : IDLE}`}
    >
      {({ isActive }) => (
        <>
          <IconBox icon={item.icon} active={isActive} count={count} small={small} />
          <Label>{item.label}</Label>
        </>
      )}
    </NavLink>
  );
}

/** The chosen Blade, pinned above its Pages. Not a control: Back is the way out. */
function PinnedBlade({ group, layoutId }) {
  return (
    <motion.p
      layoutId={layoutId}
      title={group.description}
      data-pinned-blade={group.id}
      className={`${CONTROL} ${ACTIVE} mb-0`}
    >
      <IconBox icon={group.icon} />
      <Label>{group.label}</Label>
    </motion.p>
  );
}

/** Back to Site and Sign Out, at the foot of the rail. */
function RailFooter({ onSignOut }) {
  return (
    <div className="flex shrink-0 flex-col gap-1 px-1 pb-4">
      <hr className="mx-4 mb-1 border-t border-rail-foreground/20" />
      <NavLink to="/" className={`${CONTROL} ${IDLE}`}>
        <IconBox icon={ArrowLeft} small />
        <Label>Back to Site</Label>
      </NavLink>
      <button type="button" onClick={onSignOut} className={`${CONTROL} ${IDLE}`}>
        <IconBox icon={LogOut} small />
        <Label>Sign Out</Label>
      </button>
    </div>
  );
}

/**
 * @param {object} props
 * @param {Array} props.groups the registry cut to the role (visibleNavFor)
 * @param {object} props.counts the badge counts (useDashboardCounts)
 * @param {{ view: 'blades' | 'pages', bladeId: string | null }} props.state
 * @param {(bladeId: string) => void} props.onSelectBlade
 * @param {() => void} props.onBack
 * @param {(item: object) => void} props.onPageChosen a Page link was chosen
 * @param {{ target: string | null, tick: number }} props.focus where keyboard
 *   focus goes after a drill step: `back`, or `blade:<id>`. A step removes the
 *   control that was pressed, and without this focus would fall to the top of
 *   the document (WCAG 2.4.3).
 * @param {() => void} props.onSignOut
 */
export default function AdminRail({
  groups,
  counts,
  state,
  onSelectBlade,
  onBack,
  onPageChosen,
  focus,
  onSignOut,
}) {
  const reducedMotion = useReducedMotion();
  const navRef = useRef(null);
  const focusTarget = focus?.target ?? null;
  const focusTick = focus?.tick ?? 0;
  const fallbackBlade = state.bladeId;
  useEffect(() => {
    if (!focusTarget || !navRef.current) return;
    const find = (key) => navRef.current.querySelector(`[data-rail-focus="${key}"]`);
    // Back is only on the rail while a Blade is pinned; otherwise the Blade itself.
    (find(focusTarget) ?? find(`blade:${fallbackBlade}`))?.focus();
    // Runs once per request (the tick), after the step it follows has been drawn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTick]);
  // A Blade the role cannot see (or none yet) falls back to every Blade, and
  // so does a Blade with one Page, which is that Page's link.
  const pinned = state.view === 'pages' ? groups.find((g) => g.id === state.bladeId) : null;
  const blade = pinned && pinned.items.length > 1 ? pinned : null;
  const layoutId = (id) => (reducedMotion ? undefined : `admin-blade-${id}`);
  const enter = reducedMotion
    ? {}
    : {
        initial: { opacity: 0, x: -6 },
        animate: { opacity: 1, x: 0 },
        transition: { duration: 0.15 },
      };
  const LIST = 'm-0 flex w-full list-none flex-col gap-1 p-0';

  return (
    <aside className="admin-rail sticky top-0 hidden h-dvh shrink-0 p-3 pr-0 text-rail-foreground md:flex">
      <div className="admin-rail-bar">
        <BrandLogo className="mx-auto my-3 h-10 w-10" />
        <nav
          ref={navRef}
          aria-label="ContentForge"
          data-rail-view={blade ? 'pages' : 'blades'}
          className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-1 pb-2 [scrollbar-width:none]"
        >
          {blade ? (
            <>
              <button
                type="button"
                data-rail-focus="back"
                onClick={onBack}
                className={`${CONTROL} ${IDLE}`}
              >
                <IconBox icon={ChevronLeft} />
                <Label>Back</Label>
              </button>
              <PinnedBlade group={blade} layoutId={layoutId(blade.id)} />
              <hr className="mx-4 my-1 border-t border-rail-foreground/20" />
              <motion.ul
                key={blade.id}
                aria-label={`${blade.label} pages`}
                className={LIST}
                {...enter}
              >
                {blade.items.map((item) => (
                  <li key={item.to}>
                    <PageLink item={item} counts={counts} onChosen={onPageChosen} />
                  </li>
                ))}
              </motion.ul>
            </>
          ) : (
            <motion.ul key="blades" aria-label="Blades" className={LIST} {...enter}>
              {groups.map((group) => (
                <li key={group.id}>
                  {/* A Blade with one Page has nothing to drill into: it is that Page's link. */}
                  {group.items.length === 1 ? (
                    <PageLink
                      item={{ ...group.items[0], label: group.label, icon: group.icon }}
                      counts={counts}
                      small={false}
                      focusKey={`blade:${group.id}`}
                      onChosen={() => onPageChosen?.(group.items[0])}
                    />
                  ) : (
                    <BladeButton
                      group={group}
                      counts={counts}
                      onSelect={onSelectBlade}
                      layoutId={layoutId(group.id)}
                    />
                  )}
                </li>
              ))}
            </motion.ul>
          )}
        </nav>
        <RailFooter onSignOut={onSignOut} />
      </div>
    </aside>
  );
}
