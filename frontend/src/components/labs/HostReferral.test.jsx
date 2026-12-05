/**
 * The referral line on the labs pages (owner decision 2026-12-05, #666): it
 * renders nothing until the owner's link is set, and once set the link is
 * marked as paid (`rel="sponsored"`), opens a new tab safely and says so,
 * and the sentence around it discloses the referral and the commission.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import HostReferral, { HOST_REFERRAL_URL } from './HostReferral';

const LINK = 'https://example.com/referral/hcw-sample';

describe('HostReferral', () => {
  // Holds for either state of the constant, so setting the owner's link is
  // the one-line change the component's header promises.
  it('uses the configured link by default, and renders nothing while it is empty', () => {
    const { container } = render(<HostReferral />);
    if (HOST_REFERRAL_URL) {
      expect(screen.getByTestId('host-referral-link')).toHaveAttribute('href', HOST_REFERRAL_URL);
    } else {
      expect(container).toBeEmptyDOMElement();
      expect(screen.queryByTestId('host-referral')).toBeNull();
    }
  });

  it('renders nothing for an empty link passed in', () => {
    const { container } = render(<HostReferral url="" className="mt-3" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('with a link, shows a disclosed, sponsored link that opens a new tab', () => {
    render(<HostReferral url={LINK} />);
    const aside = screen.getByRole('complementary', { name: 'Where the lab host runs' });
    const link = screen.getByRole('link', {
      name: 'referral link to Hostinger (opens in a new tab)',
    });
    expect(link).toHaveAttribute('href', LINK);
    expect(link).toHaveAttribute('target', '_blank');
    const rel = link.getAttribute('rel').split(/\s+/);
    expect(rel).toEqual(expect.arrayContaining(['sponsored', 'noopener', 'noreferrer']));
    expect(link).toHaveTextContent(/referral link/i);
    expect(aside).toHaveTextContent(/referral/i);
    expect(aside).toHaveTextContent(/commission/i);
    expect(aside.textContent).not.toMatch(/\bvps\b/i);
    expect(aside.querySelector('img, svg')).toBeNull();
  });
});
