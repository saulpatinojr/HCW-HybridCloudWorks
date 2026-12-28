import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DETAILED_DESIGNS, loadDesignDetails } from '@/data/designDetails';
import ChecklistAssessment from './ChecklistAssessment';

vi.mock('@/components/widgets/FrameworkRadar', () => ({ default: () => null }));

const SCOPE = /describes how a whole team manages cloud cost/;

/** The designs whose assessment says that its framework is about a whole team. */
async function designsWithTheNote() {
  const named = [];
  for (const { provider, slug } of DETAILED_DESIGNS) {
    const { waf } = await loadDesignDetails(provider, slug);
    const { unmount } = render(<ChecklistAssessment waf={waf} />);
    expect(screen.getByTestId('waf-overall'), slug).toBeInTheDocument();
    if (screen.queryByText(SCOPE)) named.push(`${provider}/${slug}`);
    unmount();
  }
  return named;
}

describe('ChecklistAssessment', () => {
  it('explains a low score on the FinOps designs, and on no other', async () => {
    const finops = DETAILED_DESIGNS.filter(({ provider }) => provider === 'finops');
    expect(finops).toHaveLength(6);
    const named = await designsWithTheNote();
    expect(named.sort()).toEqual(finops.map(({ slug }) => `finops/${slug}`).sort());
    // About cost, and still held against Microsoft's list for one workload.
    expect(named).not.toContain('azure/finops-guardrails-azure');
  });
});
