import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HeroStats } from './CertDetailParts';

const cert = (extra = {}) => ({ hours: 40, prepTime: '6 weeks', ...extra });

describe('HeroStats and the pass rate', () => {
  it('shows no pass rate when the figure has no recorded source', () => {
    render(<HeroStats cert={cert({ successRate: '71%' })} hoursClass="" passRateClass="" />);
    expect(screen.getByText('Study Hours')).toBeInTheDocument();
    expect(screen.queryByText('Avg. Pass Rate')).not.toBeInTheDocument();
    expect(screen.queryByText(/71%/)).not.toBeInTheDocument();
  });

  it('shows the pass rate with a link to its source when one is recorded', () => {
    render(
      <HeroStats
        cert={cert({ successRate: '71%', successRateSource: 'https://example.com/report' })}
        hoursClass=""
        passRateClass=""
      />
    );
    expect(screen.getByText('Avg. Pass Rate')).toBeInTheDocument();
    expect(screen.getByText(/71%/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Source for the pass rate/ })).toHaveAttribute(
      'href',
      'https://example.com/report'
    );
  });
});
