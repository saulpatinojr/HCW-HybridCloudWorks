/**
 * Style packs on Image prompts: add one from its zip, look at its sample
 * pictures, choose the version in use and the one new pictures are made in,
 * and take one out. The packs are the owner's own files: this page and the
 * public code know how to use one, and hold none.
 *
 * Shown only when the server has style packs.
 */
import React, { useRef, useState } from 'react';
import { Palette, Upload } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import ConfirmModal from '@/components/admin/ConfirmModal';
import CardHeading from '@/components/admin/shared/CardHeading';
import { useStylePacks } from '@/hooks/useStylePacks';
import StylePackPreview from './StylePackPreview';

const plural = (count, one) => `${count} ${one}${count === 1 ? '' : 's'}`;

/** "12 objects · a mascot · 2 pages" for the version in use. */
function contentsLine({ versions, active, pages }) {
  const { objects, mascot } = versions.find(({ version }) => version === active);
  return [plural(objects, 'object'), mascot && 'a mascot', plural(pages.length, 'page')]
    .filter(Boolean)
    .join(' · ');
}

/** Which articles take the pack by themselves; the server says nothing of topics until its next deploy. */
const topicsLine = ({ topics = [], on }) =>
  on && topics.length > 0 ? `Used by itself when a title has: ${topics.join(', ')}.` : '';

/** The versions kept, with the one in use picked. Another is used only after Use is pressed. */
function VersionPicker({ pack, busy, onUse, onPreview }) {
  const [picked, setPicked] = useState(pack.versions[0].version);
  const known = pack.versions.some(({ version }) => version === picked) ? picked : pack.active;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        aria-label={`Version of ${pack.name}`}
        value={known}
        onChange={(event) => setPicked(event.target.value)}
        className="site-field"
      >
        {pack.versions.map(({ version }) => (
          <option key={version} value={version}>
            {version}
            {version === pack.active ? ' (in use)' : ''}
          </option>
        ))}
      </select>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => onPreview(pack, known)}
        aria-label={`Preview ${pack.name} ${known}`}
      >
        Preview
      </Button>
      {known !== pack.active && (
        <Button type="button" size="sm" disabled={busy} onClick={() => onUse(known)}>
          Use {known}
        </Button>
      )}
    </div>
  );
}

function StylePackRow({ pack, busy, onAct, onPreview, onRemove }) {
  const { id, name, isDefault, on } = pack;
  const topics = topicsLine(pack);
  return (
    <li className="space-y-3 rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="type-card-title mb-0">{name}</h3>
        {isDefault && <Badge>Default</Badge>}
        {!on && <Badge variant="secondary">Off</Badge>}
      </div>
      {pack.use && <p className="mb-0 text-sm text-muted-foreground">{pack.use}</p>}
      {topics && <p className="mb-0 text-sm text-muted-foreground">{topics}</p>}
      <p className="mb-0 text-sm text-muted-foreground">{contentsLine(pack)}</p>
      <VersionPicker
        pack={pack}
        busy={busy}
        onPreview={onPreview}
        onUse={(version) => onAct(id, 'use', version)}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => onAct(id, isDefault ? 'clearDefault' : 'makeDefault')}
        >
          {isDefault ? 'Stop using as default' : 'Make default'}
        </Button>
        {!isDefault && (
          <>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => onAct(id, on ? 'turnOff' : 'turnOn')}
            >
              {on ? 'Turn off' : 'Turn on'}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => onRemove(pack)}
              aria-label={`Remove ${name}`}
            >
              Remove
            </Button>
          </>
        )}
      </div>
    </li>
  );
}

/** What removing a pack does, said before it is done. */
const removalText = (pack) =>
  [
    'Pictures already made stay. New ones go back to the default.',
    pack.pages.length ? `These pages use it now: ${pack.pages.join(', ')}.` : '',
    'You can add it again from its zip.',
  ]
    .filter(Boolean)
    .join(' ');

function UploadButton({ busy, onFile }) {
  const input = useRef(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        aria-label="Zip of a style pack"
        onChange={(event) => {
          const [file] = event.target.files;
          event.target.value = '';
          if (file) onFile(file);
        }}
      />
      <Button
        type="button"
        size="sm"
        className="gap-1"
        disabled={busy}
        onClick={() => input.current.click()}
      >
        <Upload className="h-4 w-4" aria-hidden="true" /> {busy ? 'Working…' : 'Add a zip'}
      </Button>
    </>
  );
}

/** @param {{ onChanged?: () => void }} props */
export default function StylePacksPanel({ onChanged }) {
  const { available, packs, busy, error, upload, act, remove, preview } = useStylePacks(onChanged);
  const [shown, setShown] = useState(null);
  const [leaving, setLeaving] = useState(null);
  if (!available) return null;

  return (
    <Card>
      <CardHeading
        icon={Palette}
        title="Style packs"
        actions={<UploadButton busy={busy} onFile={upload} />}
      >
        A style pack is a zip with a drawing style: its colors, fonts, objects and instructions. The
        site checks all of it before it keeps any, then draws covers and small article pictures in
        that style without an image model. A new version waits beside the one in use until you press
        Use.
      </CardHeading>
      <CardContent className="space-y-4">
        {error && (
          <p role="alert" className="mb-0 text-sm text-destructive">
            {error}
          </p>
        )}
        {packs.length === 0 ? (
          <p className="mb-0 text-sm text-muted-foreground">
            No style packs yet. Covers are made in the site&apos;s own style.
          </p>
        ) : (
          <ul className="grid list-none grid-cols-1 gap-4 p-0 lg:grid-cols-2">
            {packs.map((pack) => (
              <StylePackRow
                key={pack.id}
                pack={pack}
                busy={busy}
                onAct={act}
                onPreview={(one, version) => setShown({ id: one.id, name: one.name, version })}
                onRemove={setLeaving}
              />
            ))}
          </ul>
        )}
      </CardContent>
      {shown && <StylePackPreview pack={shown} load={preview} onClose={() => setShown(null)} />}
      <ConfirmModal
        open={Boolean(leaving)}
        title={leaving ? `Remove ${leaving.name}?` : ''}
        description={leaving ? removalText(leaving) : ''}
        confirmLabel="Remove"
        busy={busy}
        onConfirm={async () => {
          await remove(leaving.id);
          setLeaving(null);
        }}
        onCancel={() => setLeaving(null)}
      />
    </Card>
  );
}
