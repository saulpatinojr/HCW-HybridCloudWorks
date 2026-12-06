/**
 * The referral line on the labs pages (owner decision 2026-12-05, #666): it
 * renders nothing until the owner's link is set on Admin → Labs → Settings,
 * and once set the link is marked as paid (`rel="sponsored"`), opens a new
 * tab safely and says so, and the sentence around it discloses the referral
 * and the commission. The link is read from GET public/labs/host-referral
 * after hydration, never written in a file, and a server without that route
 * (a 404) simply leaves the line hidden.
 */
import React from 'react';
import { renderToString } from 'react-dom/server';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchLabsHostReferral = vi.fn();
vi.mock('@/lib/publicApi', () => ({
  fetchLabsHostReferral: (...args) => fetchLabsHostReferral(...args),
}));

import HostReferral from './HostReferral';
import { readHostReferralUrl, resetHostReferralUrl } from '@/hooks/useHostReferralUrl';

const LINK = 'https://example.com/referral/hcw-sample';

beforeEach(() => {
  resetHostReferralUrl();
  fetchLabsHostReferral.mockReset();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('HostReferral', () => {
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

describe('HostReferral with the link set in the admin portal', () => {
  it('pre-renders nothing and never calls the API while the page is built', () => {
    fetchLabsHostReferral.mockResolvedValue({ hostReferralUrl: LINK });
    expect(renderToString(<HostReferral className="mt-3" />)).toBe('');
    expect(fetchLabsHostReferral).not.toHaveBeenCalled();
  });

  it('shows the link the server answers, after the first render', async () => {
    fetchLabsHostReferral.mockResolvedValue({ hostReferralUrl: LINK });
    const { container } = render(<HostReferral />);
    expect(container).toBeEmptyDOMElement();
    expect(await screen.findByTestId('host-referral-link')).toHaveAttribute('href', LINK);
    expect(fetchLabsHostReferral).toHaveBeenCalledTimes(1);
  });

  it('asks once per page load, however many lines are on the page', async () => {
    fetchLabsHostReferral.mockResolvedValue({ hostReferralUrl: LINK });
    render(
      <>
        <HostReferral />
        <HostReferral />
      </>
    );
    expect(await screen.findAllByTestId('host-referral-link')).toHaveLength(2);
    expect(fetchLabsHostReferral).toHaveBeenCalledTimes(1);
  });

  it('stays hidden when no link is set', async () => {
    fetchLabsHostReferral.mockResolvedValue({ hostReferralUrl: '' });
    const { container } = render(<HostReferral />);
    await vi.waitFor(() => expect(fetchLabsHostReferral).toHaveBeenCalled());
    await Promise.resolve();
    expect(container).toBeEmptyDOMElement();
  });

  it('stays hidden, with nothing logged, against a server without the route (404)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    // publicGet answers null for a 404.
    fetchLabsHostReferral.mockResolvedValue(null);
    const { container } = render(<HostReferral />);
    await vi.waitFor(() => expect(fetchLabsHostReferral).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(container).toBeEmptyDOMElement();
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('stays hidden when the request fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fetchLabsHostReferral.mockRejectedValue(new Error('network down'));
    const { container } = render(<HostReferral />);
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});

describe('HostReferral given a link directly', () => {
  it('renders nothing for a link the site would not show', () => {
    const { container } = render(<HostReferral url="javascript:alert(1)" />);
    expect(container.innerHTML).toBe('');
  });
});

describe('readHostReferralUrl', () => {
  it('takes an https link and trims it', () => {
    expect(readHostReferralUrl({ hostReferralUrl: ` ${LINK} ` })).toBe(LINK);
    expect(readHostReferralUrl({ hostReferralUrl: `${LINK}?code=A1` })).toBe(`${LINK}?code=A1`);
  });

  it.each([
    ['null (a 404)', null],
    ['no field', {}],
    ['a number', { hostReferralUrl: 5 }],
    ['http', { hostReferralUrl: 'http://example.com/r' }],
    ['javascript', { hostReferralUrl: 'javascript:alert(1)' }],
    ['a path', { hostReferralUrl: '/r' }],
    ['a quote', { hostReferralUrl: 'https://example.com/"x' }],
    ['a user name', { hostReferralUrl: 'https://user@example.com/r' }],
    ['a user name and password', { hostReferralUrl: 'https://user:pass@example.com/r' }],
    ['a zero-width space', { hostReferralUrl: 'https://example.com/a\u200Bb' }],
    ['a soft hyphen', { hostReferralUrl: 'https://example.com/a\u00ADb' }],
    ['no host name', { hostReferralUrl: 'https://:443/x' }],
    ['a link that does not parse', { hostReferralUrl: 'https://[bad/x' }],
    ['a link over 2048 characters', { hostReferralUrl: `https://example.com/${'a'.repeat(2048)}` }],
  ])('answers no link for %s', (_label, body) => {
    expect(readHostReferralUrl(body)).toBe('');
  });
});
