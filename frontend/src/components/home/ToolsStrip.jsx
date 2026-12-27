/**
 * The homepage's "Assessment tools": the four tools by name, each in its own
 * color and a link to its page, and one link to the full Tools page
 * (`/tools`).
 *
 * It reads the same list as the Tools page (data/tools/toolsIndex.js), so the
 * two cannot disagree, and it imports no tool's own code. The colors are the
 * app suite's (styles/home.css, `.home-tool`): a tool keeps its color
 * wherever it is shown.
 */
import React from 'react';
import { Link } from 'react-router';
import { TOOLS_INDEX_PATH, assessmentTools } from '@/data/tools/toolsIndex';
import BrandLogo from '@/components/shared/BrandLogo';
import MoreLink from '@/components/shared/MoreLink';
import PageSection from '@/components/shared/PageSection';

export const TOOLS_STRIP_HEADING = 'Assessment tools';
export const TOOLS_STRIP_SUBLINE = 'Upload an export, read the findings. Lab editions.';

/** `tools` is the list to show; the default is the site's own, and a test passes its own rows. */
export default function ToolsStrip({ tools = assessmentTools }) {
  // With no tool to show, the section is left out, heading and all.
  if (tools.length === 0) return null;
  return (
    <div data-testid="tools-strip">
      <PageSection
        title={TOOLS_STRIP_HEADING}
        lead={TOOLS_STRIP_SUBLINE}
        actions={<MoreLink to={TOOLS_INDEX_PATH}>All tools</MoreLink>}
      >
        <ul className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
          {tools.map((tool) => (
            <li key={tool.id} className="home-tool" data-tool={tool.id}>
              <span className="home-tool-mark">
                <BrandLogo small className="size-10" />
              </span>
              <h3 className="type-card-title mt-6">
                <Link to={tool.path}>{tool.title}</Link>
              </h3>
              <p className="mt-2">{tool.summary}</p>
            </li>
          ))}
        </ul>
      </PageSection>
    </div>
  );
}
