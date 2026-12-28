/**
 * The prompts for pictures: the style packs and the image sets, as Image
 * Prompts holds them. A pack is the owner's own and its instructions never
 * leave the server, so it is named here and opened there.
 */
import React from 'react';
import { Palette } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import AdminLink from '@/components/admin/shared/AdminLink';
import CardHeading, { SectionHeading } from '@/components/admin/shared/CardHeading';
import { imageSetHref } from '@/lib/itemLinks';
import { CopyButton, PartError, PartNote, PromptText } from './parts';

function StylePack({ pack }) {
  return (
    <li className="space-y-1 rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="m-0 text-base font-semibold">{pack.name}</h4>
        <Badge variant="secondary">{pack.active}</Badge>
        {pack.isDefault && <Badge>Default</Badge>}
        {!pack.on && <Badge variant="secondary">Off</Badge>}
      </div>
      {pack.use && <PartNote>{pack.use}</PartNote>}
    </li>
  );
}

function ImageSet({ row }) {
  return (
    <li className="space-y-3 rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h4 className="m-0 text-base font-semibold">
            <AdminLink to={imageSetHref(row.name)}>{row.name}</AdminLink>
          </h4>
          {row.use && <PartNote>{row.use}</PartNote>}
          <p className="mb-0 text-sm text-muted-foreground">
            Version {row.version}, {row.variations} variation{row.variations === 1 ? '' : 's'}
          </p>
        </div>
        {row.prompt && <CopyButton text={row.prompt} name={`the prompt of ${row.name}`} />}
      </div>
      {row.prompt ? (
        <PromptText name={`Prompt of ${row.name}`}>{row.prompt}</PromptText>
      ) : (
        <PartNote>This set has no shared prompt. Its variations hold the words.</PartNote>
      )}
    </li>
  );
}

function Rows({ title, rows, none, children }) {
  return (
    <section className="space-y-3">
      <SectionHeading title={title} />
      {rows.length === 0 ? (
        <PartNote>{none}</PartNote>
      ) : (
        <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 lg:grid-cols-2">{children}</ul>
      )}
    </section>
  );
}

/** @param {{ packs: Array<object>, packsError: string, sets: Array<object>, setsError: string, loading: boolean, searching: boolean }} props */
export default function PictureStyles({ packs, packsError, sets, setsError, loading, searching }) {
  const none = (empty) => (searching ? 'None matches the search.' : empty);
  return (
    <Card>
      <CardHeading
        icon={Palette}
        title="Pictures in a style"
        actions={<AdminLink to="/admin/image-prompts">Open Image prompts</AdminLink>}
      >
        Covers, small article pictures and social pictures. A style pack is a whole drawing style,
        and its instructions stay private. An image set is a prompt that every picture made from it
        shares. Both are changed on Image prompts, and a sample is made there too.
      </CardHeading>
      <CardContent className="space-y-6">
        {packsError ? (
          <PartError>The style packs could not be read. {packsError}</PartError>
        ) : (
          <Rows title="Style packs" rows={packs} none={none('No style pack is installed.')}>
            {packs.map((pack) => (
              <StylePack key={pack.id} pack={pack} />
            ))}
          </Rows>
        )}
        {setsError ? (
          <PartError>The image sets could not be read. {setsError}</PartError>
        ) : (
          <Rows
            title="Image sets"
            rows={sets}
            none={loading ? 'Reading the image sets…' : none('No image set is in use.')}
          >
            {sets.map((row) => (
              <ImageSet key={row.name} row={row} />
            ))}
          </Rows>
        )}
      </CardContent>
    </Card>
  );
}
