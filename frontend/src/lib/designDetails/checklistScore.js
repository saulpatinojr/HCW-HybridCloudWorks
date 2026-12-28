import { getFramework } from '@/config/wellArchitectedPillars';

/** What one checklist line is worth: done, half done, or left to the reader. */
const WORTH = { met: 1, partly: 0.5, open: 0 };

const average = (numbers) => numbers.reduce((sum, n) => sum + n, 0) / numbers.length;

/**
 * Scores a design against the vendor's own checklist. A pillar's score is the
 * share of its lines the design meets, a half for "partly", as a number out of
 * 100, so anybody can count it again from the lines on the page. The overall
 * score is the average of the pillars.
 *
 * Pillars come back in the vendor's order. A line under a pillar the vendor
 * does not have is left out. Null when there is nothing to score.
 */
export function scoreChecklist(waf) {
  const framework = getFramework(waf?.provider);
  if (!framework || !Array.isArray(waf?.checklist)) return null;
  const pillars = framework.pillars
    .map((pillar) => {
      const lines = waf.checklist.filter((entry) => entry.pillar === pillar.id);
      return {
        ...pillar,
        lines,
        score: Math.round(100 * average(lines.map(({ result }) => WORTH[result] ?? 0))),
        checklistLength: waf.checklistLength?.[pillar.id],
      };
    })
    .filter(({ lines }) => lines.length > 0);
  if (pillars.length === 0) return null;
  return { framework, pillars, overall: Math.round(average(pillars.map(({ score }) => score))) };
}
