/**
 * A reference design drawn as a plan: its parts as boxes and what joins them
 * as lines, in the page's own colors. Each design has two drawings, a wide
 * one for a computer and a small one for a phone, so a word on it is never
 * shrunk below reading size; CSS shows the one that fits
 * (styles/hubs.css, `.plan-drawing-wide`).
 *
 * A drawing shows the shape of a design and not every part of it. The
 * design's own page has the full diagram and the files.
 */
import React from 'react';

const INK = 'var(--ink)';
const LINE = 'var(--tone)';

function Words({ x, y, size = 16, weight = 600, fill = INK, anchor = 'middle', children }) {
  return (
    <text x={x} y={y} fontSize={size} fontWeight={weight} fill={fill} textAnchor={anchor}>
      {children}
    </text>
  );
}

/**
 * A part. `label` may be two lines, as a list; `sub` is a quieter line under
 * it; `main` fills it with the theme's soft tone; `dashed` is a part outside
 * the design's own edge.
 */
function Box({ at: [x, y, width, height], label = [], sub, main, dashed, group, size = 16 }) {
  const lines = [label].flat();
  const rows = lines.length + (sub ? 1 : 0);
  const first = y + height / 2 - ((rows - 1) * (size + 4)) / 2 + size * 0.35;
  const ink = main ? 'var(--on-soft)' : INK;
  let fill = 'hsl(var(--card))';
  if (group) fill = 'none';
  if (main) fill = 'var(--soft)';
  return (
    <>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        rx="12"
        fill={fill}
        stroke={main ? 'none' : LINE}
        strokeWidth="1.5"
        strokeDasharray={dashed ? '4 6' : undefined}
      />
      {lines.map((line, index) => (
        <Words
          key={line}
          x={x + width / 2}
          y={Math.round(first + index * (size + 4))}
          size={size}
          fill={ink}
        >
          {line}
        </Words>
      ))}
      {sub && (
        <Words
          x={x + width / 2}
          y={Math.round(first + lines.length * (size + 4))}
          size={size - 2}
          weight={400}
          fill={ink}
        >
          {sub}
        </Words>
      )}
    </>
  );
}

function Wire({ d, width = 2, dashed }) {
  return (
    <path
      d={d}
      fill="none"
      stroke={LINE}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeDasharray={dashed ? '4 6' : undefined}
    />
  );
}

/** Wide drawings are 640 by 360, small ones 360 by 260. */
const PLANS = {
  'secure-2-tier-azure': {
    wide: (
      <>
        <Wire d="M110 180H130M250 180H300M420 180H470" />
        <Box at={[14, 144, 96, 72]} label="Internet" dashed />
        <Box at={[280, 60, 330, 240]} group />
        <Words x={296} y={88} anchor="start">
          Virtual network
        </Words>
        <Box at={[130, 130, 120, 100]} label={['Application', 'Gateway']} sub="with WAF" main />
        <Box at={[300, 130, 120, 100]} label="Web subnet" sub="NSG" />
        <Box at={[470, 130, 120, 100]} label="Azure SQL" sub="private endpoint" />
      </>
    ),
    small: (
      <>
        <Wire d="M180 82V116M104 50H116M166 182H194" />
        <Box at={[14, 24, 90, 52]} label="Internet" dashed />
        <Box at={[116, 16, 128, 68]} label="App Gateway" sub="with WAF" main />
        <Box at={[14, 116, 332, 128]} group />
        <Box at={[30, 146, 136, 72]} label="Web subnet" sub="NSG" />
        <Box at={[194, 146, 136, 72]} label="Azure SQL" sub="private" />
      </>
    ),
  },
  'enterprise-hub-spoke-landing-zone': {
    wide: (
      <>
        <Wire d="M320 180L120 70M320 180L520 70M320 180L120 290M320 180L520 290M320 180V320" />
        <Box at={[230, 120, 180, 120]} label="Hub network" sub="Firewall, Bastion, DNS" main />
        <Box at={[40, 36, 160, 68]} label="Identity" />
        <Box at={[440, 36, 160, 68]} label="Corp" />
        <Box at={[40, 256, 160, 68]} label="Management" />
        <Box at={[440, 256, 160, 68]} label="Online" />
        <Box at={[230, 304, 180, 44]} label="On-premises" dashed />
      </>
    ),
    small: (
      <>
        <Wire d="M180 130L70 46M180 130L290 46M180 130L70 214M180 130L290 214" />
        <Box at={[95, 88, 170, 84]} label="Hub network" sub="Firewall and DNS" main />
        <Box at={[12, 16, 116, 52]} label="Identity" />
        <Box at={[232, 16, 116, 52]} label="Corp" />
        <Box at={[12, 192, 116, 52]} label="Management" />
        <Box at={[232, 192, 116, 52]} label="Online" />
      </>
    ),
  },
  'azure-vmware-estate-migration': {
    wide: (
      <>
        <Wire d="M208 128H416M208 176H416M208 224H416M512 270V300" />
        <Box at={[32, 48, 176, 222]} group />
        <Words x={120} y={82}>
          Your vSphere
        </Words>
        <Box at={[56, 110, 128, 36]} label="VMs" />
        <Box at={[56, 158, 128, 36]} label="VMs" />
        <Box at={[56, 206, 128, 36]} label="VMs" />
        <Box at={[262, 146, 100, 60]} label={['Dependency', 'map']} />
        <Box at={[416, 48, 192, 222]} main />
        <Words x={512} y={82} fill="var(--on-soft)">
          VMware Solution
        </Words>
        <Box at={[440, 110, 144, 36]} label="Wave 1" />
        <Box at={[440, 158, 144, 36]} label="Wave 2" />
        <Box at={[440, 206, 144, 36]} label="Wave 3" />
        <Box at={[416, 300, 192, 44]} label="Recovery Services" />
      </>
    ),
    small: (
      <>
        <Box at={[12, 20, 130, 220]} group />
        <Words x={77} y={48}>
          Your vSphere
        </Words>
        <Box at={[206, 20, 142, 220]} main />
        <Words x={277} y={48} fill="var(--on-soft)">
          Azure VMware
        </Words>
        <Wire d="M126 86H222M126 144H222M126 202H222" />
        <Box at={[28, 64, 98, 44]} label="VMs" />
        <Box at={[28, 122, 98, 44]} label="VMs" />
        <Box at={[28, 180, 98, 44]} label="VMs" />
        <Box at={[222, 64, 110, 44]} label="Wave 1" />
        <Box at={[222, 122, 110, 44]} label="Wave 2" />
        <Box at={[222, 180, 110, 44]} label="Wave 3" />
      </>
    ),
  },
  'finops-guardrails-azure': {
    wide: (
      <>
        <Wire d="M184 90H230M184 180H230M184 270H230M370 180H424" />
        <Box at={[24, 64, 160, 52]} label="Subscription" />
        <Box at={[24, 154, 160, 52]} label="Subscription" />
        <Box at={[24, 244, 160, 52]} label="Subscription" />
        <Box at={[230, 48, 140, 264]} label={['Azure Policy', 'and budgets']} main />
        <Box at={[424, 64, 192, 90]} label="Cost exports" />
        <Box at={[424, 206, 192, 90]} label="Cost alerts" />
        <Wire d="M520 154V206" />
      </>
    ),
    small: (
      <>
        <Wire d="M180 64V96M180 156V180" />
        <Box at={[8, 16, 108, 48]} label="Subscription" />
        <Box at={[126, 16, 108, 48]} label="Subscription" />
        <Box at={[244, 16, 108, 48]} label="Subscription" />
        <Box at={[60, 96, 240, 60]} label="Policy and budgets" main />
        <Box at={[60, 180, 240, 60]} label="Exports and cost alerts" />
      </>
    ),
  },
  'global-data-tier-cosmos-sql': {
    wide: (
      <>
        <Wire d="M244 146H396" width={4} />
        <Wire d="M244 242H396" dashed />
        <Box at={[48, 60, 220, 240]} group />
        <Words x={158} y={92}>
          Region one
        </Words>
        <Box at={[72, 112, 172, 68]} label="Cosmos DB" main />
        <Box at={[72, 208, 172, 68]} label="Azure SQL" />
        <Box at={[372, 60, 220, 240]} group />
        <Words x={482} y={92}>
          Region two
        </Words>
        <Box at={[396, 112, 172, 68]} label="Cosmos DB" main />
        <Box at={[396, 208, 172, 68]} label="Azure SQL" />
        <Words x={320} y={134} weight={400}>
          both write
        </Words>
        <Words x={320} y={230} weight={400}>
          copies to
        </Words>
      </>
    ),
    small: (
      <>
        <Wire d="M140 96H220" width={4} />
        <Wire d="M140 186H220" dashed />
        <Box at={[8, 16, 152, 228]} group />
        <Words x={84} y={44}>
          Region one
        </Words>
        <Box at={[22, 64, 124, 64]} label="Cosmos DB" main />
        <Box at={[22, 154, 124, 64]} label="Azure SQL" />
        <Box at={[200, 16, 152, 228]} group />
        <Words x={276} y={44}>
          Region two
        </Words>
        <Box at={[214, 64, 124, 64]} label="Cosmos DB" main />
        <Box at={[214, 154, 124, 64]} label="Azure SQL" />
      </>
    ),
  },
  'zero-trust-identity-control-plane': {
    wide: (
      <>
        <Wire d="M120 180H160M300 180H340M480 180H520M410 240V290M500 102V258M500 102H520M500 258H520" />
        <Box at={[24, 146, 96, 68]} label="A person" dashed />
        <Box at={[160, 120, 140, 120]} label="Entra ID" sub="who you are" main />
        <Box at={[340, 120, 140, 120]} label={['Conditional', 'Access']} sub="is it safe now" />
        <Box at={[520, 76, 96, 52]} label="Apps" />
        <Box at={[520, 154, 96, 52]} label="Data" />
        <Box at={[520, 232, 96, 52]} label="Azure" />
        <Box at={[340, 290, 140, 48]} label="PIM" />
      </>
    ),
    small: (
      <>
        <Wire d="M180 66V92M180 152V186M60 212H300" />
        <Box at={[80, 14, 200, 52]} label="Entra ID" main />
        <Box at={[80, 92, 200, 60]} label="Conditional Access" />
        <Box at={[10, 186, 104, 56]} label="Apps" />
        <Box at={[128, 186, 104, 56]} label="Data" />
        <Box at={[246, 186, 104, 56]} label="Azure" />
      </>
    ),
  },
  'event-driven-serverless-mesh': {
    wide: (
      <>
        <Wire d="M144 90L230 170M144 270L230 190M330 180H376M476 180L530 100M476 180H530M476 180L530 260" />
        <Box at={[24, 60, 120, 60]} label="Orders" />
        <Box at={[24, 240, 120, 60]} label="Devices" />
        <Box at={[230, 140, 110, 80]} label="Event Grid" main />
        <Box at={[376, 140, 100, 80]} label="Functions" />
        <Box at={[530, 74, 92, 52]} label="Queue" />
        <Box at={[530, 154, 92, 52]} label="Queue" />
        <Box at={[530, 234, 92, 52]} label="Queue" />
        <Words x={576} y={316}>
          Service Bus
        </Words>
      </>
    ),
    small: (
      <>
        <Wire d="M70 40H130M250 40H294V96M226 126H140M74 156V218H130" />
        <Box at={[8, 16, 92, 48]} label="Orders" />
        <Box at={[124, 12, 126, 56]} label="Event Grid" main />
        <Box at={[226, 96, 126, 60]} label="Functions" />
        <Box at={[8, 96, 132, 60]} label="Service Bus" />
        <Box at={[130, 192, 222, 52]} label="Your applications" />
      </>
    ),
  },
  'aks-landing-zone': {
    wide: (
      <>
        <Wire d="M150 180H220M420 124H480M420 236H480" />
        <Box at={[24, 144, 126, 72]} label="Entra ID" sub="workload identity" />
        <Box at={[190, 48, 256, 264]} group />
        <Words x={318} y={82}>
          Private network
        </Words>
        <Box at={[220, 104, 200, 176]} label="AKS cluster" sub="Azure CNI, Defender" main />
        <Box at={[480, 90, 136, 68]} label={['Container', 'Registry']} />
        <Box at={[480, 202, 136, 68]} label="Defender" />
      </>
    ),
    small: (
      <>
        <Wire d="M180 68V100M124 160V192M236 160V192" />
        <Box at={[80, 16, 200, 52]} label="Entra ID" />
        <Box at={[40, 100, 280, 64]} label="Private AKS cluster" sub="Azure CNI" main />
        <Box at={[24, 192, 150, 52]} label="Container Registry" />
        <Box at={[186, 192, 150, 52]} label="Defender" />
      </>
    ),
  },
};

/** Whether a design has a drawing. */
export const hasPlan = (slug) => Object.hasOwn(PLANS, slug);

/** `title` names the drawing for someone who cannot see it. */
export default function PlanDrawing({ slug, title, smallOnly = false }) {
  if (!hasPlan(slug)) return null;
  const plan = PLANS[slug];
  const small = (
    <svg
      viewBox="0 0 360 260"
      role="img"
      aria-label={`Plan of ${title}`}
      className={smallOnly ? 'plan-drawing' : 'plan-drawing plan-drawing-small'}
    >
      {plan.small}
    </svg>
  );
  if (smallOnly) return small;
  return (
    <>
      <svg
        viewBox="0 0 640 360"
        role="img"
        aria-label={`Plan of ${title}`}
        className="plan-drawing plan-drawing-wide"
      >
        {plan.wide}
      </svg>
      {small}
    </>
  );
}
