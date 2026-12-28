/**
 * Stage 1: the global options every later stage reads (#634), including the
 * kind and idea origin the saved record will carry (ADR 0033 §4).
 */
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading from '@/components/admin/shared/CardHeading';
import TaxonomyPicker from '@/components/admin/shared/TaxonomyPicker';
import { CONTENT_TYPE_OPTIONS } from './contentBlocks';
import {
  PROVIDER_OPTIONS_WITH_AUTO as PROVIDER_OPTIONS,
  BLOG_LANDING_ZONE_OPTIONS,
} from '@/config/admin';
import { getPublishTargetLabel } from './pageMeta';

export default function StageOneCard({
  provider,
  setProvider,
  inferredProvider,
  hasProviderMismatch,
  contentType,
  setContentType,
  blogLandingProvider,
  setBlogLandingProvider,
  resolvedBlogLandingProvider,
  title,
  setTitle,
  publishedDate,
  setPublishedDate,
  kind = 'article',
  ideaOrigin = 'imported-source',
  setTaxonomy = () => {},
}) {
  return (
    <Card>
      <CardHeading title="Stage 1: Options" titleClassName="text-base">
        Global options: what the new item will be, chosen before anything is drafted. Its cloud
        provider, its content type, where a blog is listed, an optional title and date, and its kind
        and idea origin. The later stages all read these.
      </CardHeading>
      <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <Label htmlFor="stage-one-provider">Cloud provider</Label>
          <select
            // Each line under the pull-down is named only while it is drawn.
            aria-describedby={
              [
                inferredProvider && !provider && 'stage-one-provider-hint',
                hasProviderMismatch && 'stage-one-provider-differs-hint',
              ]
                .filter(Boolean)
                .join(' ') || undefined
            }
            id="stage-one-provider"
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
            className="site-field mt-1"
          >
            {PROVIDER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          {inferredProvider && !provider && (
            <p id="stage-one-provider-hint" className="mb-0 text-sm text-muted-foreground mt-1">
              Auto-detected from URL: {inferredProvider}
            </p>
          )}
          {hasProviderMismatch && (
            <p id="stage-one-provider-differs-hint" className="mb-0 text-sm text-destructive mt-1">
              Selected provider differs from URL signal ({inferredProvider}).
            </p>
          )}
        </div>

        <div>
          <Label htmlFor="stage-one-content-type">Content type</Label>
          <select
            id="stage-one-content-type"
            value={contentType}
            onChange={(e) => setContentType(e.target.value)}
            className="site-field mt-1"
          >
            {CONTENT_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <Label htmlFor="stage-one-target">Goes to</Label>
          <Input
            id="stage-one-target"
            value={`${getPublishTargetLabel(contentType)} (locked)`}
            disabled
          />
        </div>

        <div>
          <Label htmlFor="stage-one-landing-zone">Blog home</Label>
          <select
            aria-describedby="stage-one-landing-zone-hint"
            id="stage-one-landing-zone"
            value={blogLandingProvider}
            onChange={(e) => setBlogLandingProvider(e.target.value)}
            disabled={contentType !== 'blog'}
            className="site-field mt-1 disabled:opacity-60"
          >
            {BLOG_LANDING_ZONE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <p id="stage-one-landing-zone-hint" className="mb-0 text-sm text-muted-foreground mt-1">
            {contentType === 'blog'
              ? `It will live under /${(resolvedBlogLandingProvider || 'provider').toLowerCase()}/blog`
              : 'Only a blog post has one.'}
          </p>
        </div>

        <div>
          <Label htmlFor="stage-one-title">Title (optional)</Label>
          <Input
            id="stage-one-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="A working title"
          />
        </div>

        <div>
          <Label htmlFor="stage-one-date">Published date</Label>
          <Input
            id="stage-one-date"
            value={publishedDate}
            onChange={(e) => setPublishedDate(e.target.value)}
            type="date"
          />
        </div>

        <div className="md:col-span-2">
          <TaxonomyPicker kind={kind} ideaOrigin={ideaOrigin} onChange={setTaxonomy} />
        </div>
      </CardContent>
    </Card>
  );
}
