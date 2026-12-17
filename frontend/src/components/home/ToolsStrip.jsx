/**
 * The homepage's "Assessment tools" strip: the assessment tools by name, each
 * a link to its page, and one link to the full Tools page (`/tools`).
 *
 * It reads the same list as the Tools page (data/tools/toolsIndex.js), so the
 * two cannot disagree, and it imports no tool's own code: the homepage only
 * needs the names.
 */
import React from 'react';
import { Link } from 'react-router';
import { ArrowRight } from 'lucide-react';
import { TOOLS_INDEX_PATH, assessmentTools } from '@/data/tools/toolsIndex';

export const TOOLS_STRIP_HEADING = 'Assessment tools';
export const TOOLS_STRIP_SUBLINE =
  'Upload an export, read the findings. Lab editions, free to use.';

/** `tools` is the list to show; the default is the site's own, and a test passes its own rows. */
export default function ToolsStrip({ tools = assessmentTools }) {
  // With no tool to show, the section is left out, heading and all.
  if (tools.length === 0) return null;
  return (
    <section
      aria-labelledby="tools-strip-heading"
      data-testid="tools-strip"
      className="relative w-full flex flex-col gap-4"
    >
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 border-b border-slate-200/60 dark:border-slate-800 pb-4">
        <div>
          <h2
            id="tools-strip-heading"
            className="text-xl sm:text-2xl font-display font-bold text-slate-900 dark:text-white"
          >
            {TOOLS_STRIP_HEADING}
          </h2>
          <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            {TOOLS_STRIP_SUBLINE}
          </p>
        </div>
        <Link
          to={TOOLS_INDEX_PATH}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white transition-colors"
        >
          All tools
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </Link>
      </div>
      <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 list-none p-0 m-0">
        {tools.map((tool) => (
          <li key={tool.id}>
            <Link
              to={tool.path}
              className="glass-panel group rounded-xl p-4 border border-secondary/40 hover:border-accent/80 transition-colors flex items-center justify-between gap-3 h-full"
            >
              <span className="text-sm font-semibold text-slate-900 dark:text-white">
                {tool.title}
              </span>
              <ArrowRight
                className="w-4 h-4 shrink-0 text-slate-500 dark:text-slate-400 group-hover:translate-x-0.5 transition-transform"
                aria-hidden="true"
              />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
