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
import {
  LAB_EDITION_LABEL,
  LAB_EDITION_MEANING,
  SAMPLE_DATA_SENTENCE,
  TOOL_GROUPS,
  TOOLS_INDEX_PATH,
  toolsInGroup,
  toolsIndex,
} from '@/data/tools/toolsIndex';

export const TOOLS_PAGE_TITLE = 'Tools';
export const TOOLS_PAGE_INTRO = 'Tools you can use in the browser.';
export const TOOLS_PAGE_DESCRIPTION =
  'Tools you can use in the browser: design a landing zone, compare cloud list prices, and assess an export of your cloud resources. The assessment tools are lab editions.';

/** The site's own address, as the build step writes it into each page. */
const SITE_ORIGIN = 'https://hybridcloudworks.com';

const MUTED = 'text-slate-600 dark:text-slate-400';
const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';

/** The small "Lab edition" label. Its meaning is a tooltip, and is also read out by a screen reader. */
export function LabEditionChip() {
  return (
    <span
      data-testid="lab-edition-chip"
      title={LAB_EDITION_MEANING}
      className="rounded-full border border-slate-300 dark:border-slate-600 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap"
    >
      {LAB_EDITION_LABEL}
      <span className="sr-only">{`: ${LAB_EDITION_MEANING}`}</span>
    </span>
  );
}

/** One tool: its name as a link, what it does, and an "Open" link. */
function ToolCard({ tool }) {
  return (
    <li
      data-testid={`tool-card-${tool.id}`}
      className="glass-panel rounded-xl p-6 border border-slate-200 dark:border-slate-800 flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-lg font-bold text-slate-900 dark:text-white">
          <Link to={tool.path} className={`hover:underline rounded-sm ${FOCUS_RING}`}>
            {tool.title}
          </Link>
        </h3>
        {tool.labEdition && <LabEditionChip />}
      </div>
      <p className={`${MUTED} text-sm leading-relaxed`}>{tool.summary}</p>
      {tool.hasSampleData && <p className={`${MUTED} text-sm`}>{SAMPLE_DATA_SENTENCE}</p>}
      <Link
        to={tool.path}
        aria-label={`Open ${tool.title}`}
        className={`mt-auto self-start inline-flex items-center justify-center rounded-lg px-3 py-1.5 text-sm font-semibold border border-slate-300 dark:border-slate-600 text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 ${FOCUS_RING}`}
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
      <h2
        id={headingId}
        className="display-heading text-xl sm:text-2xl text-slate-950 dark:text-white"
      >
        {group.heading}
      </h2>
      {group.note && (
        <p data-testid={`tools-group-note-${group.id}`} className={`${MUTED} max-w-3xl`}>
          {group.note}
        </p>
      )}
      <ul className="grid grid-cols-1 md:grid-cols-2 gap-6 list-none p-0 m-0">
        {tools.map((tool) => (
          <ToolCard key={tool.id} tool={tool} />
        ))}
      </ul>
    </section>
  );
}

/** `tools` is the list to show; the default is the site's own, and a test passes its own rows. */
export default function ToolsIndexPage({ tools = toolsIndex }) {
  return (
    <>
      <Helmet>
        <title>{`${TOOLS_PAGE_TITLE} | Hybrid Cloud Works`}</title>
        <meta name="description" content={TOOLS_PAGE_DESCRIPTION} />
        <link rel="canonical" href={`${SITE_ORIGIN}${TOOLS_INDEX_PATH}`} />
      </Helmet>
      <div className="relative z-10 max-w-350 mx-auto w-full px-4 md:px-8 py-8 flex flex-col gap-10">
        <header className="flex flex-col gap-3">
          <h1 className="display-heading text-2xl sm:text-3xl text-slate-950 dark:text-white">
            {TOOLS_PAGE_TITLE}
          </h1>
          <p className={`${MUTED} max-w-3xl`}>{TOOLS_PAGE_INTRO}</p>
        </header>
        {TOOL_GROUPS.map((group) => {
          const rows = toolsInGroup(group.id, tools);
          // A group with nothing in it is left out, heading and all.
          return rows.length > 0 ? <ToolGroup key={group.id} group={group} tools={rows} /> : null;
        })}
      </div>
    </>
  );
}
