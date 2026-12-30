import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { labDurationLabel } from '@/data/labs/catalogue';
import LabPreflightCard, { PREFLIGHT_TOOLS } from './LabPreflightCard';

describe('LabPreflightCard (Audit P2-2)', () => {
  it('renders pre-flight briefing heading, description, and trust pills', () => {
    render(<LabPreflightCard />);
    expect(screen.getByTestId('lab-preflight-card')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /Hybrid Lab Pre-Flight Briefing/i })
    ).toBeInTheDocument();

    const trustPills = screen.getByTestId('lab-preflight-trust');
    // The listed labs' own length, not a number typed into the card.
    expect(screen.getByTestId('lab-preflight-duration')).toHaveTextContent(labDurationLabel());
    expect(trustPills).not.toHaveTextContent('15-Min');
    expect(trustPills).toHaveTextContent('Browser Terminal');
    expect(trustPills).toHaveTextContent('Zero Cloud Account Required');
  });

  it('labels the terminal as example output, not as a running sandbox', () => {
    render(<LabPreflightCard />);
    expect(screen.getByText('Example output')).toBeInTheDocument();
    expect(screen.queryByText(/SANDBOX READY/i)).not.toBeInTheDocument();
  });

  it('renders pre-installed toolchains with commands and roles', () => {
    render(<LabPreflightCard />);
    for (const tool of PREFLIGHT_TOOLS) {
      expect(screen.getByText(tool.cmd)).toBeInTheDocument();
      expect(screen.getByText(tool.role)).toBeInTheDocument();
    }
  });

  it('lists only commands the lab image carries', () => {
    // lab-image/Dockerfile installs no tflint, no ansible-lint and no docker.
    expect(PREFLIGHT_TOOLS.map((tool) => tool.cmd)).toEqual([
      'terraform',
      'ansible-playbook',
      'az',
    ]);
    render(<LabPreflightCard />);
    expect(screen.getByTestId('lab-preflight-card')).not.toHaveTextContent(
      /tflint|ansible-lint|Initialized providers/
    );
  });

  it('renders explicit read:user identity scope guarantee and privacy disclosure', () => {
    render(<LabPreflightCard />);
    const privacy = screen.getByTestId('lab-privacy-assurance');
    expect(privacy).toHaveTextContent('Privacy & Security Disclosure');
    expect(privacy).toHaveTextContent('read:user scope');
    expect(privacy).toHaveTextContent(/never request repository access/i);
  });

  it('renders in compact mode with appropriate max-width styling', () => {
    const { container } = render(<LabPreflightCard compact />);
    const section = container.querySelector('[data-testid="lab-preflight-card"]');
    expect(section).toHaveClass('page-text');
  });
});
