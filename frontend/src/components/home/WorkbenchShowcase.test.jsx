import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import WorkbenchShowcase from './WorkbenchShowcase';
import { LAB_ACCESS_RULE, labDurationLabel } from '@/data/labs/catalogue';
import { estimateMonthlyBaseline } from '@/lib/landingZone/presets';

function renderShowcase() {
  return render(
    <MemoryRouter>
      <WorkbenchShowcase />
    </MemoryRouter>
  );
}

describe('WorkbenchShowcase (Audit P1-2)', () => {
  it('renders the interactive workbench section and heading', () => {
    renderShowcase();
    expect(screen.getByTestId('workbench-showcase')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /Engineered Workbenches\. Zero Local Setup\./i })
    ).toBeInTheDocument();
  });

  it('renders the Landing Zone Builder workbench card with 1-click CTA and FOCUS 1.4 copy', () => {
    renderShowcase();
    const lzCard = screen.getByTestId('workbench-card-landing-zone');
    expect(lzCard).toBeInTheDocument();
    expect(lzCard).toHaveTextContent(/Landing Zone Builder/i);
    // The tool's own name and reach: Azure, and no claim to be production-ready.
    expect(lzCard).not.toHaveTextContent(/Multi-Cloud|Production-Ready/i);
    expect(lzCard).toHaveTextContent(/Azure Verified Modules/i);
    expect(lzCard).toHaveTextContent(/FOCUS 1\.4/i);

    const launchLzLink = screen.getByRole('link', { name: /Launch Landing Zone Builder/i });
    expect(launchLzLink).toHaveAttribute('href', '/tools/landing-zone');
  });

  it('shows the cost floor the Builder itself works out for its default build, not a typed figure', () => {
    renderShowcase();
    const expected = `$${estimateMonthlyBaseline().totalMonthlyUsd.toLocaleString('en-US')}/mo`;
    expect(screen.getByTestId('workbench-card-landing-zone')).toHaveTextContent(
      `Standing cost floor, default build: ${expected}`
    );
  });

  it('labels the terminal as example output and claims no running session', () => {
    renderShowcase();
    const labCard = screen.getByTestId('workbench-card-labs');
    expect(labCard).toHaveTextContent(/Example output/i);
    expect(labCard).not.toHaveTextContent(/Active Session/i);
  });

  it('renders the Ephemeral Container Browser Labs card with 1-click CTA and trust guarantees', () => {
    renderShowcase();
    const labCard = screen.getByTestId('workbench-card-labs');
    expect(labCard).toBeInTheDocument();
    expect(labCard).toHaveTextContent(/Ephemeral Container Browser Labs/i);
    // Who can open a workspace is said here, where a visitor decides to launch.
    expect(screen.getByTestId('workbench-lab-access')).toHaveTextContent(LAB_ACCESS_RULE);
    // The time is the listed labs' own, never a number typed into the card.
    expect(screen.getByTestId('workbench-lab-duration')).toHaveTextContent(
      `${labDurationLabel()}, with zero local setup and zero cloud bill`
    );
    // Only tools the lab image carries: it has no tflint, and the example
    // terminal claims no provider the labs do not use.
    expect(labCard).toHaveTextContent('az and terraform are ready when it opens');
    expect(labCard).not.toHaveTextContent(/tflint|ansible-lint|~15 min|aws, google/i);
    expect(labCard).toHaveTextContent('terraform init -backend=false && terraform validate');

    const launchLabLink = screen.getByRole('link', { name: /Launch Browser Labs/i });
    expect(launchLabLink).toHaveAttribute('href', '/education/labs');
  });
});
