/* eslint-disable complexity */
import React from 'react';
import CodeSample from '@/components/shared/CodeSample';
import RichTextBody from '@/components/shared/RichTextBody';
import { Helmet } from 'react-helmet-async';
import { useParams, Link } from 'react-router';
import { usePublicData } from '@/hooks/usePublicData';
import { fetchPublicContentItem } from '@/lib/publicApi';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ArrowLeft, ExternalLink, Code, Loader2, BookOpen } from 'lucide-react';
import ContextSidebar from '@/components/layout/ContextSidebar';
import ListenToArticle from '@/components/shared/ListenToArticle';
import ShareVia from '@/components/shared/ShareVia';
import {
  frameworkCodeOf,
  frameworkPartsOf,
  sourcedScoresOf,
  structureOf,
} from '@/lib/frameworkShape';
import { PillarCards, SourcedScores, partsTabLabel } from './FrameworkDetailParts';

/**
 * Detail page template for framework entries.
 * Resolution (slug lookup, content then legacy blogs, published-only) is
 * folded into GET public/content/{slugOrId}; the type check stays client-side
 * so a blog sharing the slug can't render as a framework.
 * Tabs: Overview | Pillars | Implementation (CLI + IaC) | Resources (docs).
 * The Implementation tab is there only when the record has a command or
 * code, and the Pillars tab is named for the record's `structure`.
 */
export default function FrameworkDetailTemplate({ provider = 'aws' }) {
  const { slug } = useParams();

  const { data: item, loading } = usePublicData(
    () => fetchPublicContentItem(slug),
    slug ? `framework:${slug}` : ''
  );

  const framework = item && String(item.type || '').toLowerCase() === 'framework' ? item : null;
  // The server 404s anything non-public, so a returned document is live.
  const isFrameworkLive = Boolean(framework);

  if (loading && !framework) {
    return (
      <div className="page-shell flex justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!framework || !isFrameworkLive) {
    return (
      <div className="page-shell text-center">
        <h1 className="type-page-title mb-4 text-ink">Framework Not Found</h1>
        <p className="text-ink-2 mb-6">
          The framework you&apos;re looking for doesn&apos;t exist or hasn&apos;t been published
          yet.
        </p>
        <Button asChild>
          <Link to={`/${provider}/frameworks`}>
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Frameworks
          </Link>
        </Button>
      </div>
    );
  }

  // The parts and the scores, read the one way the admin board writes them
  // (lib/frameworkShape.js). A score with no source and date is not in the
  // list, and an empty list draws nothing.
  const parts = frameworkPartsOf(framework);
  const scores = sourcedScoresOf(framework, provider);
  // The two fields are named here, and not only inside the helpers, because
  // the server's list of public fields is held to what this file reads.
  // The code the owner typed, or '' (the board's old filler text is not code).
  const code = frameworkCodeOf({ terraformCode: framework.terraformCode });
  // The parts tab is named for how the record says it is organised; a record
  // that does not say keeps "Pillars".
  const partsTab = partsTabLabel(structureOf({ structure: framework.structure }));
  // With no command and no code there is nothing to put on the tab.
  const hasImplementation = Boolean(framework.commandExample || code);

  return (
    <div className="page-shell">
      <Helmet>
        <title>{`${framework.title} | HCW`}</title>
        <meta name="description" content={framework.summary || framework.description} />
      </Helmet>

      {/* Sidebar for extras */}
      <ContextSidebar content={framework.sidebarContent || ''} />

      {/* Back */}
      <Button variant="ghost" asChild className="mb-6">
        <Link to={`/${provider}/frameworks`}>
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to Frameworks
        </Link>
      </Button>

      {/* Header */}
      <div className="mb-8">
        <div className="mb-6 flex justify-end">
          <ShareVia
            title={framework.title || 'Framework'}
            summary={framework.summary || framework.description || ''}
          />
        </div>

        <div className="flex flex-wrap gap-2 mb-4">
          {framework.category && <Badge variant="default">{framework.category}</Badge>}
          {framework.complexity && <Badge variant="secondary">{framework.complexity}</Badge>}
          {(framework.tags || []).map((tag, i) => (
            <Badge key={i} variant="outline">
              {tag}
            </Badge>
          ))}
        </div>

        <h1 className="type-page-title mb-4 text-ink">{framework.title}</h1>

        <p className="type-lead text-ink-2 mb-6">{framework.summary || framework.description}</p>

        <div className="flex gap-3 flex-wrap">
          {framework.docLink && (
            <Button asChild>
              <a href={framework.docLink} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="h-4 w-4 mr-2" />
                Official Docs
              </a>
            </Button>
          )}
          {code && (
            <Button variant="outline">
              <Code className="h-4 w-4 mr-2" />
              View IaC Example
            </Button>
          )}
          <Button variant="outline">
            <BookOpen className="h-4 w-4 mr-2" />
            Assessment Checklist
          </Button>
        </div>
      </div>

      <ListenToArticle audio={framework.listenAudio} />

      <Separator className="my-8" />

      {/* Content Tabs */}
      <Tabs defaultValue="overview" className="mb-12">
        <TabsList className={`grid w-full ${hasImplementation ? 'grid-cols-4' : 'grid-cols-3'}`}>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="pillars">{partsTab}</TabsTrigger>
          {hasImplementation && <TabsTrigger value="implementation">Implementation</TabsTrigger>}
          <TabsTrigger value="resources">Resources</TabsTrigger>
        </TabsList>

        {/* ── OVERVIEW ── */}
        <TabsContent value="overview" className="mt-6">
          <div className="grid md:grid-cols-3 gap-6">
            <div
              className={`${scores.length > 0 ? 'md:col-span-2' : 'md:col-span-3'} prose page-text`}
            >
              {framework.overviewHtml || framework.postContent || framework.blogDraft ? (
                <RichTextBody
                  value={framework.overviewHtml || framework.postContent || framework.blogDraft}
                />
              ) : (
                <div className="space-y-4">
                  <h2 className="type-section-title">Framework Overview</h2>
                  <p className="text-ink-2">{framework.summary || framework.description}</p>
                  <div className="grid md:grid-cols-2 gap-4 mt-6">
                    <Card className="bg-card">
                      <CardHeader>
                        <CardTitle className="text-base">What It Covers</CardTitle>
                      </CardHeader>
                      <CardContent>
                        <ul className="list-disc space-y-2 pl-6 text-ink-2">
                          <li>Architecture design principles</li>
                          <li>Operational best practices</li>
                          <li>Security and compliance guidance</li>
                          <li>Cost optimization strategies</li>
                        </ul>
                      </CardContent>
                    </Card>
                    <Card className="bg-card">
                      <CardHeader>
                        <CardTitle className="text-base">Target Audience</CardTitle>
                      </CardHeader>
                      <CardContent>
                        <ul className="list-disc space-y-2 pl-6 text-ink-2">
                          <li>Cloud architects</li>
                          <li>Solution engineers</li>
                          <li>DevOps / platform teams</li>
                          <li>Technical leadership</li>
                        </ul>
                      </CardContent>
                    </Card>
                  </div>
                </div>
              )}
            </div>

            {scores.length > 0 && (
              <div className="md:col-span-1">
                <div className="sticky top-6">
                  <SourcedScores scores={scores} />
                </div>
              </div>
            )}
          </div>
        </TabsContent>

        {/* ── PILLARS ── */}
        <TabsContent value="pillars" className="mt-6">
          <div className="space-y-4">
            <PillarCards parts={parts} />

            {framework.patterns && framework.patterns.length > 0 && (
              <>
                <h3 className="type-card-title mt-8 mb-4">Architecture Patterns</h3>
                <div className="grid md:grid-cols-3 gap-4">
                  {framework.patterns.map((pattern, i) => (
                    <Card key={i} className="bg-card">
                      <CardContent className="pt-4 pb-4">
                        <p className="font-semibold">{pattern}</p>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              </>
            )}
          </div>
        </TabsContent>

        {/* ── IMPLEMENTATION ── */}
        <TabsContent value="implementation" className="mt-6 space-y-6">
          {framework.commandExample && (
            <Card className="bg-card">
              <CardHeader>
                <CardTitle className="text-base">CLI Command Reference</CardTitle>
              </CardHeader>
              <CardContent>
                <CodeSample label="CLI commands" code={framework.commandExample} />
              </CardContent>
            </Card>
          )}
          {code && (
            <Card className="bg-card">
              <CardHeader>
                <CardTitle className="text-base">IaC Example</CardTitle>
              </CardHeader>
              <CardContent>
                <CodeSample label="Infrastructure as code example" code={code} />
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* ── RESOURCES ── */}
        <TabsContent value="resources" className="mt-6">
          {framework.docLink ? (
            <Card className="bg-card hover:bg-low transition-colors">
              <CardContent className="flex items-center justify-between pt-6">
                <div>
                  <p className="font-semibold">Official Documentation</p>
                  <p className="text-ink-2 truncate max-w-md">{framework.docLink}</p>
                </div>
                <Button variant="outline" size="sm" asChild>
                  <a href={framework.docLink} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="h-4 w-4 mr-2" />
                    Open
                  </a>
                </Button>
              </CardContent>
            </Card>
          ) : (
            <Card className="bg-card">
              <CardContent className="pt-6">
                <p className="text-ink-2">No resources linked yet.</p>
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
