/**
 * The Tools page, `/tools`: one list of the tools under `/tools` that work
 * today, each a link to its own page. Before it, the four assessment tools
 * could be reached only through the site search.
 *
 * WHAT IT SHOWS. The rows of data/tools/toolsIndex.js, in two groups: "Design"
 * (the two tools built into the site) and "Assess" (the AddOns, which are
 * independently built tools shown in a pane). Nothing is listed that does not
 * work: no `coming` AddOn and no "Coming Soon" placeholder page.
 *
 * AND, LAST, WHAT IS PLANNED. The rows of data/tools/plannedTools.js, under
 * "Planned": a name and what the tool is meant to do. A planned tool has no
 * link, no button and no figure, because there is nothing to open or measure.
 *
 * NOTHING IS FETCHED. The whole page is fixed data, so the file built for it
 * ahead of time (scripts/prerender-entry.jsx) already holds every title and
 * link, and the page reads the same with or without the server.
 *
 * IT STAYS SMALL. It imports the list, never a tool's own page, so reading the
 * list does not download a tool.
 */
import React from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router';
import PageIntro from '@/components/shared/PageIntro';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  LAB_EDITION_LABEL,
  LAB_EDITION_MEANING,
  SAMPLE_DATA_SENTENCE,
  TOOL_GROUPS,
  TOOLS_INDEX_PATH,
  toolsInGroup,
  toolsIndex,
} from '@/data/tools/toolsIndex';
import {
  PLANNED_HEADING,
  PLANNED_LABEL,
  PLANNED_NOTE,
  PLANNED_TOOLS,
  PLANNED_TOOLS_ID,
} from '@/data/tools/plannedTools';

export const TOOLS_PAGE_TITLE = 'Tools';
export const TOOLS_PAGE_INTRO = 'Tools you can use in the browser.';
export const TOOLS_PAGE_DESCRIPTION =
  'Tools you can use in the browser: design a landing zone, compare cloud list prices, and assess an export of your cloud resources. The assessment tools are lab editions.';

/** The site's own address, as the build step writes it into each page. */
const SITE_ORIGIN = 'https://hybridcloudworks.com';

/** The small "Lab edition" label. Its meaning is a tooltip, and is also read out by a screen reader. */
export function LabEditionChip() {
  return (
    <span data-testid="lab-edition-chip" title={LAB_EDITION_MEANING} className={CHIP}>
      {LAB_EDITION_LABEL}
      <span className="sr-only">{`: ${LAB_EDITION_MEANING}`}</span>
    </span>
  );
}

const CHIP = 'whitespace-nowrap rounded-full bg-soft px-3 py-1 text-sm font-semibold text-on-soft';

/** One planned tool: the area it belongs to, its name, the "Planned" label and what it is meant to do. */
function PlannedCard({ tool }) {
  return (
    <li
      data-testid={`planned-tool-${tool.id}`}
      className="flex flex-col gap-3 rounded-xl border border-border bg-card p-6"
    >
      <p className="m-0 font-semibold text-ink-2">{tool.area}</p>
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="type-card-title text-ink">{tool.title}</h3>
        <span className={CHIP}>{PLANNED_LABEL}</span>
      </div>
      <p className="m-0 text-ink-2">{tool.summary}</p>
    </li>
  );
}

/** The planned tools, at `/tools#planned`. Left out, heading and all, when there are none. */
function PlannedTools({ tools }) {
  if (tools.length === 0) return null;
  const headingId = `tools-group-${PLANNED_TOOLS_ID}`;
  return (
    <section id={PLANNED_TOOLS_ID} aria-labelledby={headingId} className="flex flex-col gap-4">
      <h2 id={headingId} className="type-section-title text-ink">
        {PLANNED_HEADING}
      </h2>
      <p className="type-lead m-0 text-ink-2">{PLANNED_NOTE}</p>
      <ul className="grid grid-cols-1 md:grid-cols-2 gap-4 list-none p-0 m-0">
        {tools.map((tool) => (
          <PlannedCard key={tool.id} tool={tool} />
        ))}
      </ul>
    </section>
  );
}

/** One tool: its name as a link, what it does, and an "Open" link. */
function ToolCard({ tool }) {
  return (
    <li
      data-testid={`tool-card-${tool.id}`}
      className="flex flex-col gap-3 rounded-xl border border-border bg-card p-6"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="type-card-title text-ink">
          <Link to={tool.path} className="rounded-sm hover:underline">
            {tool.title}
          </Link>
        </h3>
        {tool.labEdition && <LabEditionChip />}
      </div>
      <p className="m-0 text-ink-2">{tool.summary}</p>
      {tool.hasSampleData && <p className="m-0 text-ink-2">{SAMPLE_DATA_SENTENCE}</p>}
      <Link
        to={tool.path}
        aria-label={`Open ${tool.title}`}
        className={cn(buttonVariants({ variant: 'outline' }), 'mt-auto self-start text-ink')}
      >
        Open
      </Link>
    </li>
  );
}

/** One group: its heading, the note that is true of that group only, and its cards. */
function ToolGroup({ group, tools }) {
  const headingId = `tools-group-${group.id}`;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h2 id={headingId} className="type-section-title text-ink">
        {group.heading}
      </h2>
      {group.note && (
        <p data-testid={`tools-group-note-${group.id}`} className="type-lead m-0 text-ink-2">
          {group.note}
        </p>
      )}
      <ul className="grid grid-cols-1 md:grid-cols-2 gap-4 list-none p-0 m-0">
        {tools.map((tool) => (
          <ToolCard key={tool.id} tool={tool} />
        ))}
      </ul>
    </section>
  );
}

/**
 * `tools` is the list to show and `plannedTools` the planned ones; the
 * defaults are the site's own, and a test passes its own rows.
 */
export default function ToolsIndexPage({ tools = toolsIndex, plannedTools = PLANNED_TOOLS }) {
  return (
    <>
      <Helmet>
        <title>{`${TOOLS_PAGE_TITLE} | Hybrid Cloud Works`}</title>
        <meta name="description" content={TOOLS_PAGE_DESCRIPTION} />
        <link rel="canonical" href={`${SITE_ORIGIN}${TOOLS_INDEX_PATH}`} />
      </Helmet>
      <div className="page-shell relative z-10 page-sections">
        <PageIntro title={TOOLS_PAGE_TITLE} lead={TOOLS_PAGE_INTRO} className="mb-0 md:mb-0" />
        {TOOL_GROUPS.map((group) => {
          const rows = toolsInGroup(group.id, tools);
          // A group with nothing in it is left out, heading and all.
          return rows.length > 0 ? <ToolGroup key={group.id} group={group} tools={rows} /> : null;
        })}
        <PlannedTools tools={plannedTools} />
      </div>
    </>
  );
}
