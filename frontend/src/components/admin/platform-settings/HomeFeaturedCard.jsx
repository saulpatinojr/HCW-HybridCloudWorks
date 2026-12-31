/**
 * Home page — which items the public home page features. One field for
 * every section that features items: the designs under "Designs you can
 * deploy" and the tools under "Assessment tools".
 *
 * Reads and writes `cms/platform-settings/home-featured` through the shared
 * settings cycle (useSetting): a save names the version it replaces, so it
 * never writes over a newer one. What is stored is a reference only (a
 * design's provider and slug, a tool's id). The home page takes every word
 * and picture from the item's own row, and reads the choice from
 * GET public/home/featured.
 *
 * The pick lists are built in the browser from the same lists the home page
 * reads (components/home/homeFeatured.js), because designs and tools are
 * kept in the website's own files and no server list of them exists. When
 * designs become a record source on the server, this field can use the
 * shared record picker for them instead.
 *
 * Against a server from before this setting existed the read answers 404;
 * the card then says the setting is not available yet instead of showing
 * an error, and the rest of the tab works as before.
 */
import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Home, Plus, X } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import CardHeading from '@/components/admin/shared/CardHeading';
import { useAuthReady } from '@/hooks/useAuthReady';
import {
  DEFAULT_HOME_ITEMS,
  HOME_FEATURED_CHOICES,
  HOME_FEATURED_NOT_OFFERED,
  HOME_FEATURED_SECTIONS,
  HOME_FEATURED_SECTION_NAMES,
} from '@/components/home/homeFeatured';
import {
  SELECT_CLASS,
  SETTING_LABELS,
  SaveRow,
  SettingSection,
  StoredState,
  useSetting,
} from './settingShared';

export const HOME_FEATURED_SETTING = 'home-featured';

/** What the card says while the server does not have the setting yet. */
export const NOT_AVAILABLE_YET =
  'This setting is not available yet: the server has not been updated with it. The home page shows its default list until it is, and nothing else on this tab is affected.';

/** Each section as the owner reads it: its name on the home page and one item of it. */
export const SECTION_WORDS = Object.freeze({
  designs: Object.freeze({ title: 'Designs you can deploy', one: 'design' }),
  tools: Object.freeze({ title: 'Assessment tools', one: 'tool' }),
});

const EXPLANATION = (
  <>
    <p>
      Which items the public home page shows in each of these sections, and in what order. The first
      design is the large card. The words and pictures on a card are the item&apos;s own; this only
      chooses which items.
    </p>
    <p>
      A section with nothing chosen shows the site&apos;s default list. With fewer than three
      designs chosen, the rest of the three cards are filled from the default list. An item that is
      later taken off the site is left out of the home page by itself.
    </p>
    <p className="mb-0">A change reaches visitors within about five minutes.</p>
  </>
);

/** A reference as one string, the way the pick lists key their choices. */
export const refKey = (ref) => Object.values(ref).join('/');

/** The words for one choice: "Azure: Example design", or the name alone. */
const choiceWords = (choice) => (choice.group ? `${choice.group}: ${choice.label}` : choice.label);

/** The choice a stored reference names, or null for one the site no longer has. */
const choiceFor = (section, ref) =>
  HOME_FEATURED_CHOICES[section].find((choice) => choice.key === refKey(ref)) ?? null;

/** A list with the item at `from` moved to `to`. */
function moved(list, from, to) {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** The choices of a section in groups, for the pull-down: `[[group, choices]]`. */
function grouped(choices) {
  const groups = new Map();
  for (const choice of choices) {
    groups.set(choice.group, [...(groups.get(choice.group) ?? []), choice]);
  }
  return [...groups];
}

function ChoiceOptions({ choices }) {
  return grouped(choices).map(([group, list]) => {
    const options = list.map((choice) => (
      <option key={choice.key} value={choice.key}>
        {choice.label}
      </option>
    ));
    return group ? (
      <optgroup key={group} label={group}>
        {options}
      </optgroup>
    ) : (
      options
    );
  });
}

/** One chosen item: its name, and the buttons that move it or take it out. */
function ChosenRow({ words, missing, place, last, busy, onMove, onRemove }) {
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2" data-row={place}>
      <span className="min-w-0 flex-1 text-sm">
        {words}
        {missing && (
          <span className="block text-muted-foreground">
            No longer on the site, so the home page leaves it out.
          </span>
        )}
      </span>
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label={`Move ${words} up`}
        data-action="up"
        disabled={busy || place === 0}
        onClick={() => onMove(place - 1)}
      >
        <ArrowUp className="h-4 w-4" />
      </Button>
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label={`Move ${words} down`}
        data-action="down"
        disabled={busy || last}
        onClick={() => onMove(place + 1)}
      >
        <ArrowDown className="h-4 w-4" />
      </Button>
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label={`Remove ${words}`}
        data-action="remove"
        disabled={busy}
        onClick={onRemove}
      >
        <X className="h-4 w-4" />
      </Button>
    </li>
  );
}

/** The pull-down and button that add one more item to a section. */
function AddChoice({ section, open, full, busy, onAdd }) {
  const id = useId();
  const [picked, setPicked] = useState('');
  const { one } = SECTION_WORDS[section];
  const { max } = HOME_FEATURED_SECTIONS[section];
  // What is picked may have been added since; the pull-down then shows its first line again.
  const value = open.some((choice) => choice.key === picked) ? picked : '';
  const add = () => {
    const choice = open.find((entry) => entry.key === value);
    if (choice) onAdd(choice.ref);
    setPicked('');
  };
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="min-w-0 flex-1 space-y-1">
        <Label htmlFor={id}>Add a {one}</Label>
        <select
          id={id}
          className={SELECT_CLASS}
          value={value}
          disabled={busy || full}
          onChange={(event) => setPicked(event.target.value)}
        >
          <option value="">{full ? `This section holds ${max}` : `Choose a ${one}`}</option>
          <ChoiceOptions choices={open} />
        </select>
      </div>
      <Button type="button" variant="outline" disabled={busy || full || !value} onClick={add}>
        <Plus className="mr-2 h-4 w-4" /> Add
      </Button>
    </div>
  );
}

/**
 * Where the keyboard's place goes after a button is pressed, so it is never
 * left on a button that has gone or has just been switched off.
 *
 * After Remove: the Remove button of the row that took the place (the next
 * one, or the new last one), and the Add pull-down once the list is empty.
 * After a move: the same button of the moved row, unless the move switched
 * it off (the row reached the top or the bottom); then the same button of
 * the row beside it.
 */
export function focusAfter(action, place, length) {
  if (action === 'remove') {
    return length === 0 ? null : { row: Math.min(place, length - 1), action };
  }
  const last = length - 1;
  if (action === 'up') return { row: place === 0 ? Math.min(1, last) : place, action };
  return { row: place === last ? Math.max(last - 1, 0) : place, action };
}

/**
 * Puts the keyboard's place on the control `focusAfter` named, once the
 * list has been drawn again. `box` is the section; `ask(action, place,
 * length)` is called by a button's handler with the list as it will be.
 */
function useFocusAfterChange(box, refs) {
  const wanted = useRef(null);
  // A layout effect, so it runs in the same step that redraws the list. A plain
  // effect waits, and one still waiting from an earlier draw used the place up
  // before the list had moved.
  useLayoutEffect(() => {
    if (!wanted.current) return;
    const { target } = wanted.current;
    wanted.current = null;
    const control = target
      ? box.current?.querySelector(`[data-row="${target.row}"] [data-action="${target.action}"]`)
      : box.current?.querySelector('select');
    control?.focus();
  }, [box, refs]);
  return (action, place, length) => {
    wanted.current = { target: focusAfter(action, place, length) };
  };
}

/** The line that says some designs cannot be chosen, and why; nothing when all can. */
function NotOffered({ section }) {
  const count = HOME_FEATURED_NOT_OFFERED[section] ?? 0;
  if (count === 0) return null;
  return (
    <p
      className="mb-0 text-sm text-muted-foreground"
      data-testid={`home-featured-${section}-not-offered`}
    >
      {count === 1 ? '1 design is' : `${count} designs are`} not offered here: a design needs a page
      of its own and a picture to stand on a card.
    </p>
  );
}

/** One section: what is chosen, in order, and the way to add one more. */
function SectionField({ section, refs, busy, onChange }) {
  const { title } = SECTION_WORDS[section];
  const { max } = HOME_FEATURED_SECTIONS[section];
  const box = useRef(null);
  const focusNext = useFocusAfterChange(box, refs);
  const chosen = new Set(refs.map(refKey));
  const open = HOME_FEATURED_CHOICES[section].filter((choice) => !chosen.has(choice.key));
  const move = (place, to) => {
    focusNext(to < place ? 'up' : 'down', to, refs.length);
    onChange(moved(refs, place, to));
  };
  const remove = (place) => {
    focusNext('remove', place, refs.length - 1);
    onChange(refs.filter((_, index) => index !== place));
  };

  return (
    <fieldset className="space-y-3" data-testid={`home-featured-${section}`} ref={box}>
      <legend className="text-sm font-semibold">
        {title} <span className="font-normal text-muted-foreground">(up to {max})</span>
      </legend>
      {refs.length === 0 ? (
        <p className="mb-0 text-sm text-muted-foreground">
          Nothing chosen. The home page shows its default list:{' '}
          {DEFAULT_HOME_ITEMS[section].map((item) => item.title).join(', ')}.
        </p>
      ) : (
        <ol className="m-0 list-none space-y-2 p-0">
          {refs.map((ref, place) => {
            const choice = choiceFor(section, ref);
            return (
              <ChosenRow
                key={refKey(ref)}
                words={choice ? choiceWords(choice) : refKey(ref)}
                missing={!choice}
                place={place}
                last={place === refs.length - 1}
                busy={busy}
                onMove={(to) => move(place, to)}
                onRemove={() => remove(place)}
              />
            );
          })}
        </ol>
      )}
      <AddChoice
        section={section}
        open={open}
        full={refs.length >= max}
        busy={busy}
        onAdd={(ref) => onChange([...refs, ref])}
      />
      <NotOffered section={section} />
    </fieldset>
  );
}

/** The value with every section present, whatever the server sent. */
const listsOf = (value) =>
  Object.fromEntries(
    HOME_FEATURED_SECTION_NAMES.map((name) => [
      name,
      Array.isArray(value?.[name]) ? value[name] : [],
    ])
  );

function FeaturedForm({ setting }) {
  const { value, setValue, saving, meta, save } = setting;
  const lists = listsOf(value);

  const onSubmit = (event) => {
    event.preventDefault();
    save(lists);
  };

  return (
    <form onSubmit={onSubmit} className="space-y-6" aria-busy={saving}>
      <StoredState meta={meta} />
      {HOME_FEATURED_SECTION_NAMES.map((section) => (
        <SectionField
          key={section}
          section={section}
          refs={lists[section]}
          busy={saving}
          onChange={(refs) => setValue({ ...lists, [section]: refs })}
        />
      ))}
      <SaveRow saving={saving} disabled={!value} />
    </form>
  );
}

export default function HomeFeaturedCard() {
  const { authReady } = useAuthReady();
  const setting = useSetting(HOME_FEATURED_SETTING, authReady);

  return (
    <Card>
      <CardHeading icon={Home} title="Home page">
        {EXPLANATION}
      </CardHeading>
      <CardContent>
        {setting.errorStatus === 404 ? (
          <p className="mb-0 text-sm text-muted-foreground" data-testid="home-featured-not-yet">
            {NOT_AVAILABLE_YET}
          </p>
        ) : (
          <SettingSection
            setting={setting}
            label={SETTING_LABELS[HOME_FEATURED_SETTING]}
            render={(loaded) => <FeaturedForm setting={loaded} />}
          />
        )}
      </CardContent>
    </Card>
  );
}
