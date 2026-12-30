/** The prompt every forged draft is written with, from Forge Studio's Voice tab. */
import React from 'react';
import { PenLine } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import AdminLink from '@/components/admin/shared/AdminLink';
import CardHeading from '@/components/admin/shared/CardHeading';
import { writingPrompt } from './libraryModel';
import { CopyButton, PartError, PartNote, PromptText } from './parts';

function Body({ prompts, error }) {
  if (error) return <PartError>The writing prompt could not be read. {error}</PartError>;
  if (!prompts) return <PartNote>Reading the writing prompt…</PartNote>;
  const text = writingPrompt(prompts);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PartNote>
          {prompts.version ? `Version ${prompts.version}` : 'The first version, not changed yet'}
        </PartNote>
        <CopyButton text={text} name="the writing prompt" />
      </div>
      <PromptText name="Writing prompt">{text}</PromptText>
    </>
  );
}

/** @param {{ prompts: object | null, error: string }} props */
export default function WritingPrompt(props) {
  return (
    <Card>
      <CardHeading
        icon={PenLine}
        title="Writing"
        actions={
          <AdminLink to="/admin/forge-studio?tab=voice">Change it in Forge Studio</AdminLink>
        }
      >
        The words that Forge Studio gives the AI before it writes a draft, with your rules under
        them. Your voice.md, tone.md and content-guidelines.md go in front of it, and you can
        download them there.
      </CardHeading>
      <CardContent className="space-y-3">
        <Body {...props} />
      </CardContent>
    </Card>
  );
}
