/**
 * The two diagram prompts, filled in: pick a design and its page becomes the
 * source, or paste a section of an article. What is shown is what Copy copies.
 */
import React, { useEffect, useId, useState } from 'react';
import { Workflow } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import CardHeading from '@/components/admin/shared/CardHeading';
import {
  buildDiagramPrompt,
  DESIGNER_PACKS,
  designSource,
  DIAGRAM_PROMPT_VERSION,
  packFor,
} from '@/data/diagramPrompts';
import { CopyButton, PromptText } from './parts';

const SELECT = 'mt-1 h-9 w-full rounded-md border border-input bg-card px-2 text-sm';

/** The designs of the site as `[{ key, provider, design }]`, read when the page opens. */
function useDesigns() {
  const [designs, setDesigns] = useState([]);
  useEffect(() => {
    let live = true;
    import('@/data/architectures').then(({ architecturesByProvider }) => {
      if (!live) return;
      setDesigns(
        Object.entries(architecturesByProvider).flatMap(([provider, all]) =>
          Object.entries(all).map(([slug, design]) => ({
            key: `${provider}/${slug}`,
            provider,
            design,
          }))
        )
      );
    });
    return () => {
      live = false;
    };
  }, []);
  return designs;
}

function DesignPicker({ id, designs, value, onPick }) {
  return (
    <div>
      <Label htmlFor={id}>Fill it in from a design</Label>
      <select id={id} className={SELECT} value={value} onChange={(e) => onPick(e.target.value)}>
        <option value="">Your own text, below</option>
        {designs.map(({ key, design }) => (
          <option key={key} value={key}>
            {design.title}
          </option>
        ))}
      </select>
    </div>
  );
}

function PackPicker({ id, value, onPick }) {
  return (
    <div>
      <Label htmlFor={id}>Icons and pack</Label>
      <select id={id} className={SELECT} value={value} onChange={(e) => onPick(e.target.value)}>
        {Object.entries(DESIGNER_PACKS).map(([key, { pack }]) => (
          <option key={key} value={key}>
            {pack}
          </option>
        ))}
      </select>
    </div>
  );
}

function Example({ example }) {
  if (!example) return null;
  return (
    <a href={example.src} target="_blank" rel="noreferrer" className="block">
      <img
        src={example.src}
        alt={example.alt}
        loading="lazy"
        className="w-full rounded-lg border border-border"
      />
    </a>
  );
}

function DiagramPrompt({ job, designs }) {
  const id = useId();
  const [provider, setProvider] = useState('azure');
  const [picked, setPicked] = useState('');
  const [source, setSource] = useState('');
  const prompt = buildDiagramPrompt({ job, provider, source });

  const pickDesign = (key) => {
    const found = designs.find((row) => row.key === key);
    setPicked(key);
    setSource(found ? designSource(found.design) : '');
    if (found) setProvider(packFor(found.provider));
  };

  return (
    <li className="space-y-4 rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="m-0 text-sm font-semibold">{job.name}</h3>
          <p className="mb-0 text-sm text-muted-foreground">{job.use}</p>
          <p className="mb-0 text-xs text-muted-foreground">
            {job.size} · version {DIAGRAM_PROMPT_VERSION}
          </p>
        </div>
        <CopyButton text={prompt} name={`the ${job.name} prompt`} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <DesignPicker id={`${id}-design`} designs={designs} value={picked} onPick={pickDesign} />
        <PackPicker id={`${id}-pack`} value={provider} onPick={setProvider} />
      </div>
      <div>
        <Label htmlFor={`${id}-source`}>What to draw from</Label>
        <Textarea
          id={`${id}-source`}
          rows={5}
          className="mt-1"
          value={source}
          placeholder="Paste the section of the article, or the text of the design"
          onChange={(e) => setSource(e.target.value)}
        />
      </div>
      <PromptText name={`${job.name} prompt`}>{prompt}</PromptText>
      <Example example={job.example} />
    </li>
  );
}

/** @param {{ jobs: Array<object> }} props - the jobs of DIAGRAM_JOBS the search left */
export default function DiagramPrompts({ jobs }) {
  const designs = useDesigns();
  return (
    <Card>
      <CardHeading icon={Workflow} title="Diagrams">
        Copy a prompt into an AI agent that has the designer pack named in it. The pack holds the
        icons, the drawing rules and the checks. The agent gives back a draw.io file and a picture.
        Nothing is sent from this page.
      </CardHeading>
      <CardContent>
        <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 xl:grid-cols-2">
          {jobs.map((job) => (
            <DiagramPrompt key={job.id} job={job} designs={designs} />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
