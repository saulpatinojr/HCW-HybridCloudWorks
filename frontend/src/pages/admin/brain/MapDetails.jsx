import React from 'react';
import { ArrowUpRight, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { NODE_TYPES } from './graphModel';
import { linkLabel } from './subjects';
import { labelText } from './graphLabels';
import { itemStamp, formatStamp } from './recencyScale';
import { TYPE_ICONS, subjectFill } from './GraphParts';
import { inkOn } from './mapPreferences';

/** One link of each kind, in words. */
const LINK_WORDS = {
  explicit: 'Explicit link',
  membership: 'Topic or project',
  suggested: 'Suggested link',
};

/** The node as it looks on the map, so the panel and the canvas match. */
export function NodeBadge({ type, fill, className = 'h-6 w-6' }) {
  const Icon = TYPE_ICONS[type] || TYPE_ICONS.note;
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full ${className}`}
      style={{ background: fill, color: inkOn(fill) }}
      aria-hidden="true"
    >
      <Icon className="h-[58%] w-[58%]" />
    </span>
  );
}

function Fact({ name, children }) {
  return (
    <>
      <dt className="text-right text-muted-foreground">{name}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  );
}

function Connections({ model, focusId, onFocus, fillFor }) {
  const connected = model.links.filter((e) => e.from === focusId || e.to === focusId);
  return (
    <div className="border-t pt-3">
      <h4 className="mb-1 text-sm font-semibold">Connections · {connected.length}</h4>
      {!connected.length && (
        <p className="mb-0 text-sm text-muted-foreground">
          No visible links yet. Open the note to link research or add it to a topic. Items in the
          same area share a subject; that alone is not a relationship.
        </p>
      )}
      <ul className="-mx-2">
        {connected.map((edge) => {
          const other = model.byId.get(edge.from === focusId ? edge.to : edge.from);
          return (
            <li key={`${other.id}/${edge.kind}`}>
              <button
                type="button"
                className="flex w-full items-start gap-2 rounded-md p-2 text-left hover:bg-muted"
                onClick={() => onFocus(other.id)}
              >
                <NodeBadge type={other.type} fill={fillFor(other)} className="mt-0.5 h-5 w-5" />
                <span className="min-w-0">
                  <span className="block break-words text-sm">{labelText(other)}</span>
                  <span className="block text-xs text-muted-foreground">
                    {LINK_WORDS[edge.kind]}, {linkLabel(edge, model.byId)}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** With nothing selected: what the map holds, one button per subject. */
function Overview({ subjects, theme, onSubject }) {
  return (
    <div className="flex flex-col gap-3">
      <h3 className="font-semibold">Follow an idea</h3>
      <p className="mb-0 text-sm leading-relaxed text-muted-foreground">
        Select a node to see what it connects to. Drag one to move it, drag the background to pan,
        and pinch or Ctrl + scroll to zoom.
      </p>
      <ul className="-mx-2" aria-label="Subjects on the map">
        {subjects.list.map((subject) => (
          <li key={subject.key}>
            <button
              type="button"
              disabled={subject.index === null}
              onClick={() => onSubject(`#${subject.label}`)}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted disabled:hover:bg-transparent"
            >
              <span
                className="h-3 w-3 rounded-full"
                style={{ background: subjectFill(subject, theme) }}
              />
              <span className="min-w-0 flex-1 truncate">{subject.label}</span>
              <span className="tabular-nums text-muted-foreground">{subject.count}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The upper panel: the selected item's facts, actions and connections. */
export default function MapDetails({
  model,
  subjects,
  theme,
  focusId,
  onFocus,
  onSelect,
  onSubject,
  fillFor,
}) {
  const item = model.byId.get(focusId);
  if (!item) return <Overview subjects={subjects} theme={theme} onSubject={onSubject} />;
  const linkCount = model.neighbors.get(item.id)?.size || 0;
  const subject = subjects.list.find((s) => s.key === subjects.of.get(item.id));
  const heading = labelText(item);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <NodeBadge type={item.type} fill={fillFor(item)} className="h-9 w-9" />
        <h3 className="min-w-0 flex-1 break-words text-base font-semibold leading-snug">
          {heading}
        </h3>
        <Button
          size="icon"
          variant="ghost"
          className="-mr-2 -mt-1 shrink-0"
          aria-label="Clear selected node"
          onClick={() => onFocus(null)}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
      {heading !== item.title && <p className="mb-0 text-sm text-muted-foreground">{item.title}</p>}
      <dl className="grid grid-cols-[5rem_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
        <Fact name="Type">{NODE_TYPES[item.type]?.label}</Fact>
        <Fact name="Subject">{subject?.label}</Fact>
        <Fact name="Links">{linkCount}</Fact>
        <Fact name="Updated">{formatStamp(itemStamp(item)) || 'no trusted date'}</Fact>
        {item.tags?.length > 0 && (
          <Fact name="Tags">{item.tags.map((tag) => `#${tag}`).join(' ')}</Fact>
        )}
        <Fact name="Id">
          <span className="break-all text-xs text-muted-foreground">{item.id}</span>
        </Fact>
      </dl>
      <Button size="sm" className="self-start" onClick={() => onSelect(item.id)}>
        Open {item.type === 'reference' ? 'content' : 'note'}
        <ArrowUpRight className="ml-2 h-4 w-4" aria-hidden="true" />
      </Button>
      <p className="mb-0 line-clamp-6 text-sm leading-relaxed text-muted-foreground">
        {item.excerpt || item.summary || 'Open this item to read its text and manage its links.'}
      </p>
      <Connections model={model} focusId={focusId} onFocus={onFocus} fillFor={fillFor} />
    </div>
  );
}
