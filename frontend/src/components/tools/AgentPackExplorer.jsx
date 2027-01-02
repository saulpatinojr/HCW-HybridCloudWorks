/**
 * Interactive file-explorer widget for inspecting a curated Agent Pack.
 *
 * Inspired by a clean window-framed file browser, built strictly with the HCW
 * design system's semantic colour tokens (`bg-card`, `bg-low`, `bg-soft`,
 * `bg-primary`, `text-ink`, `text-ink-2`, `border-border`) and spacing scale
 * so it adapts automatically to light mode, dark mode and every provider theme.
 */
import React, { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { PrismLight as SyntaxHighlighter } from 'react-syntax-highlighter';
import bash from 'react-syntax-highlighter/dist/esm/languages/prism/bash';
import json from 'react-syntax-highlighter/dist/esm/languages/prism/json';
import markdown from 'react-syntax-highlighter/dist/esm/languages/prism/markdown';
import python from 'react-syntax-highlighter/dist/esm/languages/prism/python';
import yaml from 'react-syntax-highlighter/dist/esm/languages/prism/yaml';
import { oneDark, oneLight } from 'react-syntax-highlighter/dist/esm/styles/prism';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  Folder,
  PanelLeft,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useTheme } from '@/context/ThemeContext';

SyntaxHighlighter.registerLanguage('bash', bash);
SyntaxHighlighter.registerLanguage('json', json);
SyntaxHighlighter.registerLanguage('markdown', markdown);
SyntaxHighlighter.registerLanguage('python', python);
SyntaxHighlighter.registerLanguage('yaml', yaml);

const FOLDER_ORDER = ['', 'agents', 'instructions', 'skills', 'prompts'];

/** Remove YAML frontmatter in Preview mode while keeping it intact in Raw mode. */
function stripFrontmatter(text) {
  return String(text || '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '');
}

/** Group curated files into root files plus ordered subfolders. */
function groupFiles(files) {
  const buckets = new Map();
  for (const folder of FOLDER_ORDER) {
    buckets.set(folder, []);
  }
  for (const file of files || []) {
    const key = file.folder || '';
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(file);
  }
  return [...buckets.entries()].filter(([, items]) => items.length > 0);
}

/** Render a file icon that matches the file type. */
function FileIcon({ language }) {
  if (language === 'markdown') {
    return <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />;
  }
  return <FileCode2 className="h-4 w-4 shrink-0" aria-hidden="true" />;
}

export default function AgentPackExplorer({ pack }) {
  const { theme } = useTheme();
  const files = useMemo(() => pack?.files ?? [], [pack]);
  const [selectedPath, setSelectedPath] = useState(() => files[0]?.path ?? '');
  const [viewMode, setViewMode] = useState('preview');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [copiedFile, setCopiedFile] = useState(false);

  // Reset active file when switching between packs.
  useEffect(() => {
    setSelectedPath(files[0]?.path ?? '');
    setCopiedFile(false);
  }, [pack?.slug, files]);

  const activeFile = useMemo(
    () => files.find((f) => f.path === selectedPath) ?? files[0] ?? null,
    [files, selectedPath]
  );

  const grouped = useMemo(() => groupFiles(files), [files]);

  if (!pack || !activeFile) return null;

  const isDark = theme === 'dark';
  const codeStyle = isDark ? oneDark : oneLight;
  const isMarkdown = activeFile.language === 'markdown';

  async function handleCopyFile() {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopiedFile(true);
      setTimeout(() => setCopiedFile(false), 2000);
    } catch {
      setCopiedFile(false);
    }
  }

  return (
    <section
      aria-label={`${pack.title} file explorer`}
      className="overflow-hidden rounded-xl border border-border bg-card"
    >
      {/* Window chrome bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-low px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex items-center gap-2" aria-hidden="true">
            <span className="h-3 w-3 rounded-full bg-mid" />
            <span className="h-3 w-3 rounded-full bg-mid" />
            <span className="h-3 w-3 rounded-full bg-mid" />
          </div>

          <button
            type="button"
            onClick={() => setSidebarOpen((open) => !open)}
            aria-label="Toggle file list"
            aria-pressed={sidebarOpen}
            className="inline-flex items-center justify-center rounded-md border border-border bg-card p-1 text-ink-2 transition-colors hover:bg-soft hover:text-on-soft"
          >
            <PanelLeft className="h-4 w-4" aria-hidden="true" />
          </button>

          <span className="truncate font-mono text-xs text-ink-2">{pack.installPath}</span>
        </div>

        <span className="rounded-full bg-soft px-3 py-0.5 font-mono text-xs font-semibold text-on-soft">
          v{pack.version}
        </span>
      </div>

      {/* Main split pane */}
      <div className="flex flex-col lg:flex-row">
        {/* Collapsible file tree sidebar */}
        {sidebarOpen && (
          <aside
            aria-label="Curated pack files"
            className="flex flex-col justify-between border-b border-border bg-low p-4 lg:w-72 lg:shrink-0 lg:border-b-0 lg:border-r"
          >
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2 px-2 py-1 font-mono text-xs font-semibold text-ink">
                <Folder className="h-4 w-4 shrink-0 text-ink-2" aria-hidden="true" />
                <span className="truncate">{pack.slug}/</span>
              </div>

              <div className="flex flex-col gap-3">
                {grouped.map(([folder, items]) => (
                  <div key={folder || 'root'} className="flex flex-col gap-1">
                    {folder && (
                      <div className="flex items-center gap-2 px-2 py-1 font-mono text-xs font-semibold text-ink-2">
                        <Folder className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{folder}/</span>
                      </div>
                    )}
                    <ul className={cn('m-0 flex list-none flex-col gap-1 p-0', folder && 'pl-3')}>
                      {items.map((file) => {
                        const isActive = file.path === activeFile.path;
                        const label =
                          folder === 'skills' ? file.path.replace(/^skills\//, '') : file.name;
                        return (
                          <li key={file.path}>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedPath(file.path);
                                setCopiedFile(false);
                              }}
                              aria-current={isActive ? 'true' : undefined}
                              className={cn(
                                'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left font-mono text-xs transition-colors',
                                isActive
                                  ? 'bg-soft font-semibold text-on-soft'
                                  : 'text-ink-2 hover:bg-mid hover:text-ink'
                              )}
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <FileIcon language={file.language} />
                                <span className="truncate">{label}</span>
                              </span>
                              <span className="shrink-0 text-xs opacity-75">{file.sizeLabel}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </div>

            {pack.omittedFiles > 0 && (
              <div className="mt-4 border-t border-border pt-3 text-xs text-ink-2">
                <p className="m-0">
                  Showing {files.length} curated files. Full pack has {pack.counts.totalFiles}{' '}
                  files.
                </p>
                <a
                  href={pack.githubUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center gap-1 font-semibold text-ink hover:underline"
                >
                  Browse all files on GitHub
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                </a>
              </div>
            )}
          </aside>
        )}

        {/* Right viewer pane */}
        <div className="flex min-w-0 flex-1 flex-col bg-card">
          {/* Viewer toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
            <div className="min-w-0">
              <p className="m-0 truncate font-mono text-sm font-semibold text-ink">
                {activeFile.path}
              </p>
              <p className="m-0 font-mono text-xs text-ink-2">
                {activeFile.sizeLabel} · {activeFile.lines} lines
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Preview / Raw segmented toggle */}
              <div
                role="group"
                aria-label="File view mode"
                className="inline-flex rounded-lg border border-border bg-low p-0.5"
              >
                <button
                  type="button"
                  onClick={() => setViewMode('preview')}
                  aria-pressed={viewMode === 'preview'}
                  className={cn(
                    'rounded-md px-3 py-1 text-xs font-semibold transition-colors',
                    viewMode === 'preview'
                      ? 'bg-card text-ink'
                      : 'text-ink-2 hover:text-ink'
                  )}
                >
                  Preview
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('raw')}
                  aria-pressed={viewMode === 'raw'}
                  className={cn(
                    'rounded-md px-3 py-1 text-xs font-semibold transition-colors',
                    viewMode === 'raw'
                      ? 'bg-card text-ink'
                      : 'text-ink-2 hover:text-ink'
                  )}
                >
                  Raw
                </button>
              </div>

              {/* Copy active file */}
              <button
                type="button"
                onClick={handleCopyFile}
                className="inline-flex items-center gap-2 rounded-btn border border-border bg-soft px-3 py-2 text-xs font-semibold text-on-soft transition-colors hover:opacity-90"
              >
                {copiedFile ? (
                  <>
                    <Check className="h-4 w-4" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    Copy
                  </>
                )}
              </button>

              {/* Download release archive */}
              <a
                href={pack.releaseUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-btn bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Release archive</span>
              </a>
            </div>
          </div>

          {/* 1-line file summary */}
          {activeFile.summary && (
            <div className="border-b border-border bg-low px-4 py-2 text-xs text-ink-2">
              {activeFile.summary}
            </div>
          )}

          {/* File content viewport */}
          <div className="max-h-[34rem] overflow-auto p-4 md:p-6">
            {viewMode === 'preview' && isMarkdown ? (
              <div className="prose prose-sm max-w-none dark:prose-invert">
                <ReactMarkdown>{stripFrontmatter(activeFile.content)}</ReactMarkdown>
              </div>
            ) : (
              <SyntaxHighlighter
                language={activeFile.language === 'text' ? 'markdown' : activeFile.language}
                style={codeStyle}
                customStyle={{
                  margin: 0,
                  borderRadius: '0.5rem',
                  fontSize: '0.8125rem',
                  lineHeight: 1.6,
                }}
                wrapLongLines
              >
                {activeFile.content}
              </SyntaxHighlighter>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
