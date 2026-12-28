/**
 * The furniture around the four stages: the step header, the selection
 * summary, and the result banner (#634).
 *
 * Small and presentational. They sit together because none is big enough to
 * earn a file and all three exist only for this page.
 */
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading from '@/components/admin/shared/CardHeading';
import { CheckCircle, AlertCircle } from 'lucide-react';
import { getQueueReviewPath } from './persistStage';
import { getPublishTargetLabel } from './pageMeta';

/**
 * The step and readiness badges under the page header. The heading itself is
 * the shared PageHeader on SubmitUrlsPage (ADR 0033 §7); this strip is the
 * builder's own progress: Options → Draft → Images → Final QA.
 *
 * Until #1951 a grey line above the badges named the four steps. What each
 * stage does is in the Page's own question mark (SUBMIT_HELP on
 * SubmitUrlsPage), so the strip is the badges alone.
 */
export function WorkflowHeader({ currentStep, readinessComplete, readinessScore, readinessTotal }) {
  return (
    <div className="flex flex-wrap gap-2" aria-label="Builder progress">
      {[1, 2, 3, 4].map((step) => (
        <Badge key={step} variant={currentStep >= step ? 'default' : 'outline'}>
          Step {step}
        </Badge>
      ))}
      <Badge variant={readinessComplete ? 'default' : 'outline'}>
        {readinessScore} of {readinessTotal} checks passed
      </Badge>
    </div>
  );
}

export function SelectionSummaryCard({
  provider,
  inferredProvider,
  contentType,
  resolvedBlogLandingProvider,
  publishedDate,
}) {
  const resolvedProvider = provider || inferredProvider || 'Auto-detect';
  return (
    <Card className="border-border/60">
      <CardHeading title="Your choices so far" titleClassName="text-sm">
        The draft, the images and the saved item all use these.
      </CardHeading>
      <CardContent className="flex flex-wrap gap-2">
        <Badge variant="outline">Provider: {resolvedProvider}</Badge>
        {/* One badge: "Type" and "Target" were both drawn from this one value,
            so they always said the same thing (#2064). */}
        <Badge variant="outline">Type: {getPublishTargetLabel(contentType)}</Badge>
        {contentType === 'blog' && (
          <Badge variant="outline">
            Blog home: {resolvedBlogLandingProvider || 'Match provider'}
          </Badge>
        )}
        {publishedDate && <Badge variant="outline">Date: {publishedDate}</Badge>}
      </CardContent>
    </Card>
  );
}

/**
 * The result banner under the stages: success or error and its message, and on
 * success a link to the new item in the Review queue.
 */
export default function FeedbackCard({ variant, message, contentId }) {
  const isSuccess = variant === 'success';
  const borderClass = isSuccess ? 'border-ok-border' : 'border-bad-border';
  const iconClass = isSuccess ? 'text-ok' : 'text-bad';
  const Icon = isSuccess ? CheckCircle : AlertCircle;

  return (
    <Card className={borderClass}>
      <CardContent className="p-4 md:p-6 flex items-start gap-3">
        <Icon className={`h-5 w-5 shrink-0 mt-0.5 ${iconClass}`} />
        <div className="text-sm space-y-1">
          <p className="last:mb-0 font-medium">{isSuccess ? 'Success' : 'Error'}</p>
          <p className={`last:mb-0 ${isSuccess ? '' : 'text-muted-foreground'}`}>{message}</p>
          {isSuccess && contentId && (
            <a
              href={getQueueReviewPath(contentId)}
              className="text-foreground underline underline-offset-2"
            >
              Open in Review queue
            </a>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
