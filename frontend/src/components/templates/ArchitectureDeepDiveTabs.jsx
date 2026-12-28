import React from 'react';
import { Link } from 'react-router';
import { Download, FlaskConical } from 'lucide-react';
import DesignServices from '@/components/architecture/DesignServices';
import MonthlyCost from '@/components/architecture/MonthlyCost';
import CodeSample from '@/components/shared/CodeSample';
import RichTextBody from '@/components/shared/RichTextBody';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatIsoDay } from '@/lib/designDetails/isoDay';
import { downloadText } from '@/lib/downloadText';
// Lazy: WafAssessment pulls chart.js (vendor-charts) via FrameworkRadar.
const WafAssessment = React.lazy(() => import('@/components/architecture/WafAssessment'));

// The deep-dive tabs of ArchitectureDetailTemplate. Each one renders only when
// its section has content; the flags come from architectureModel.

// One tab's content. A link to `#<part>` lands on the empty anchor, which keeps
// the tabs in view above it.
function Part({ name, className = '', children }) {
  return (
    <TabsContent value={name} className="mt-0">
      <div id={name} className="scroll-mt-40 pt-6" />
      <div className={className}>{children}</div>
    </TabsContent>
  );
}

// A plain card holding a bulleted list; nothing at all for an empty one.
function BulletListCard({ title, items }) {
  if (items.length === 0) return null;
  return (
    <Card className="bg-card">
      <CardHeader>
        <CardTitle className="text-lg">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="list-disc space-y-2 pl-6 text-ink-2">
          {items.map((entry, idx) => (
            <li key={idx}>{entry}</li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function WhenNotToUseCard({ reasons }) {
  return (
    <Card
      className="border-transparent bg-warn-soft text-warn"
      data-testid="blueprint-when-not-to-use"
    >
      <CardHeader className="pb-3">
        <CardTitle className="text-lg">When not to use this architecture</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="list-disc space-y-2 pl-6">
          {reasons.map((reason, idx) => (
            <li key={idx} className="leading-relaxed">
              {reason}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function OverviewTab({ sections }) {
  const { overviewContent, specComponents, specPatterns, whenNotToUse, hasWhenNotToUse } = sections;
  const hasSpecs = specComponents.length > 0 || specPatterns.length > 0;
  return (
    <Part name="overview" className="space-y-6">
      {String(overviewContent).trim() && (
        <div className="prose page-text">
          <RichTextBody value={overviewContent} />
        </div>
      )}
      {hasSpecs && (
        <div className="grid md:grid-cols-2 gap-6">
          <BulletListCard title="Key components" items={specComponents} />
          <BulletListCard title="Patterns" items={specPatterns} />
        </div>
      )}
      {hasWhenNotToUse && <WhenNotToUseCard reasons={whenNotToUse} />}
    </Part>
  );
}

function WafTab({ waf }) {
  return (
    <Part name="security">
      <React.Suspense fallback={<p className="text-ink-2">Loading assessment…</p>}>
        <WafAssessment waf={waf} />
      </React.Suspense>
    </Part>
  );
}

// The browser lab beside a design. It says what the lab is, and never that
// anyone checked the design with it: no lab runs these designs.
function LabCard({ labId }) {
  return (
    <Card className="border-transparent bg-soft text-on-soft" data-testid="blueprint-lab">
      <CardHeader className="pb-3">
        <CardTitle className="text-lg">Practice in a browser lab</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p>
          The lab opens in your browser with the command-line tools already installed, so there is
          nothing to set up. It works on its own small example, not on this design.
        </p>
        <div className="pt-1">
          <Button asChild>
            <Link to={`/education/labs/${labId}`}>
              <FlaskConical className="h-4 w-4 mr-2" />
              Open the browser lab
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// Says what was done with the code and what was not. A design whose Terraform
// is only checked for its form must never read as one that has run.
function TerraformCard({ code, checked }) {
  return (
    <Card className="bg-card" data-testid="design-terraform">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0">
        <CardTitle className="text-lg">The Terraform</CardTitle>
        <Button variant="outline" onClick={() => downloadText(code, 'main.tf')}>
          <Download className="h-4 w-4 mr-2" aria-hidden="true" />
          Download main.tf
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {checked && <p className="m-0 page-text text-ink-2">{checked}</p>}
        <CodeSample label="Terraform configuration" code={code} tall />
      </CardContent>
    </Card>
  );
}

// A part a finished design does without, and why, so it does not look forgotten.
function LeftOutCard({ title, reason }) {
  return (
    <Card className="col-span-full bg-card" data-testid="design-left-out">
      <CardHeader>
        <CardTitle className="text-lg">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="m-0 page-text text-ink-2">{reason}</p>
      </CardContent>
    </Card>
  );
}

function ImplementationTab({ architecture, sections }) {
  const { hasLab, leftOut, terraformCode, terraformChecked, deploymentSteps } = sections;
  return (
    <Part name="build" className="space-y-6">
      {deploymentSteps.length > 0 && (
        <Card className="bg-card">
          <CardHeader>
            <CardTitle className="text-lg">Steps, in order</CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="list-decimal space-y-2 pl-6 text-ink-2">
              {deploymentSteps.map((step, idx) => (
                <li key={idx} className="[overflow-wrap:anywhere]">
                  {step}
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      )}

      {terraformCode && <TerraformCard code={terraformCode} checked={terraformChecked} />}
      {leftOut.terraform && <LeftOutCard title="The Terraform" reason={leftOut.terraform} />}

      {hasLab && <LabCard labId={architecture.interactiveLabId} />}
    </Part>
  );
}

function breakdownLabel(row) {
  return row.item || row.label || row.category;
}

function breakdownValue(row) {
  return row.cost || row.share || row.percentage || row.value;
}

function CostTrapCard({ trap }) {
  return (
    <div className="rounded-lg bg-card p-4 flex flex-col gap-2">
      <div className="font-semibold text-ink">{trap.service}</div>
      <p className="text-ink-2">
        <span className="font-semibold text-bad">Trap: </span>
        {trap.trap}
      </p>
      {trap.mitigation && (
        <p className="text-ink-2">
          <span className="font-semibold text-ok">Mitigation: </span>
          {trap.mitigation}
        </p>
      )}
      {trap.source && (
        <p className="m-0 text-sm text-ink-2">
          Prices:{' '}
          <a
            href={trap.source.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-link underline-offset-2 hover:underline"
          >
            the provider&rsquo;s page
            <span className="sr-only"> for {trap.service}</span>
          </a>
          , read {formatIsoDay(trap.source.readOn)}
        </p>
      )}
    </div>
  );
}

function CostTrapsCard({ traps }) {
  return (
    <Card className="col-span-full bg-low" data-testid="blueprint-finops-cost-traps">
      <CardHeader className="pb-3">
        <CardTitle className="text-lg">Cost traps</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid md:grid-cols-2 gap-4">
          {traps.map((trap, idx) => (
            <CostTrapCard key={idx} trap={trap} />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function EstimateCard({ estimate }) {
  return (
    <Card className="bg-card">
      <CardHeader>
        <CardTitle className="text-lg">Estimated monthly cost</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-3xl font-semibold text-ink">{estimate}</p>
      </CardContent>
    </Card>
  );
}

function BreakdownCard({ rows }) {
  return (
    <Card className="bg-card">
      <CardHeader>
        <CardTitle className="text-lg">Cost breakdown</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {rows.map((row, idx) => (
          <div key={idx} className="flex justify-between gap-2">
            <span className="text-ink-2">{breakdownLabel(row)}</span>
            <span className="font-semibold">{breakdownValue(row)}</span>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

// A design with its own list of prices shows that list. One without keeps the
// estimate and the breakdown it was stored with.
function CostTab({ sections, cost }) {
  const { estimatedMonthly, costOptimizations, costBreakdown, finopsCostTraps, leftOut } = sections;
  const itemized = Array.isArray(cost?.lines) && cost.lines.length > 0;
  return (
    <Part name="cost" className="grid gap-6 md:grid-cols-3">
      {itemized && <MonthlyCost cost={cost} />}
      {leftOut.cost && <LeftOutCard title="Monthly cost" reason={leftOut.cost} />}
      {!itemized && String(estimatedMonthly).trim() && <EstimateCard estimate={estimatedMonthly} />}
      {!itemized && costBreakdown.length > 0 && <BreakdownCard rows={costBreakdown} />}
      {costOptimizations.length > 0 && (
        <div className={itemized ? 'col-span-full' : ''}>
          <BulletListCard title="Ways to pay less" items={costOptimizations} />
        </div>
      )}
      {finopsCostTraps.length > 0 && <CostTrapsCard traps={finopsCostTraps} />}
    </Part>
  );
}

const LOADING = <p className="mt-6 text-ink-2">Loading this part of the design…</p>;

// The tabs, and the part of the design each one opens.
export function DeepDive({ architecture, sections, pending, activeTab, onTab }) {
  const { availableTabs, serviceDetails } = sections;
  return (
    <section id="architecture-deep-dive" className="mt-10 mb-12 scroll-mt-24">
      <h2 className="type-section-title mb-4 text-ink">The design in detail</h2>
      <Tabs value={activeTab} onValueChange={onTab}>
        <TabsList
          className="flex h-auto w-full flex-wrap justify-start gap-1 p-1"
          aria-label="Parts of the design"
        >
          {availableTabs.map((tab) => (
            <TabsTrigger key={tab.value} value={tab.value} className="min-w-28 flex-1">
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>

        {sections.hasOverview && <OverviewTab sections={sections} />}
        {pending && activeTab !== 'overview' && LOADING}
        {!pending && (
          <>
            {sections.hasServices && (
              <Part name="services">
                <DesignServices services={serviceDetails} />
              </Part>
            )}
            {sections.hasWaf && <WafTab waf={architecture.waf} />}
            {sections.hasImplementation && (
              <ImplementationTab architecture={architecture} sections={sections} />
            )}
            {sections.hasCost && <CostTab sections={sections} cost={architecture.costAnalysis} />}
          </>
        )}
      </Tabs>
    </section>
  );
}
