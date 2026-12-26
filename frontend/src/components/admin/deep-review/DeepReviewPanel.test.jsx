/**
 * The Deep review card (ADR 0051). What carries the weight: the button queues
 * the deep-review job for this draft and asks the page to reload when it
 * ends; it waits for a save; a verdict shows with every finding located and
 * whether it blocks; a failed review says it blocks; and a review of text
 * that has changed since says so.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createHash, webcrypto } from 'node:crypto';

// The admin site runs over https, where the browser has crypto.subtle; jsdom
// may not, so the test gives it Node's.
if (!globalThis.crypto?.subtle) vi.stubGlobal('crypto', webcrypto);

const runJob = vi.fn();
vi.mock('@/lib/jobs', () => ({ runJob: (...args) => runJob(...args) }));

const { default: DeepReviewPanel } = await import('./DeepReviewPanel');

const TEXT = {
  title: 'Ten widgets',
  subtitle: '',
  body: '## Quotas\n\nThe acme service allows ten widgets.',
};
const hashOf = ({ title, subtitle, body }) =>
  createHash('sha256').update(`${title}\n${subtitle}\n${body}`).digest('hex').slice(0, 16);

const REVIEW = {
  status: 'complete',
  verdict: 'CHANGES_REQUIRED',
  finishedAt: '2026-12-20T12:00:00Z',
  contentHash: hashOf(TEXT),
  summary: { claims: 2, verified: 1, incorrect: 1, unverified: 0, opinion: 0, blocking: 1 },
  findings: [
    {
      id: 'f1',
      severity: 'high',
      area: 'facts',
      location: 'Section “Quotas”, paragraph 1',
      issue: 'The draft says ten widgets. The documentation says twenty.',
      correction: 'Say twenty.',
      source: 'https://learn.microsoft.com/acme/limits',
      blocking: true,
    },
  ],
  claims: [
    {
      id: 'c1',
      claim: 'Ten widgets per region.',
      status: 'incorrect',
      location: 'Section “Quotas”, paragraph 1',
      source: 'https://learn.microsoft.com/acme/limits',
    },
    { id: 'c2', claim: 'It is GA.', status: 'verified', location: 'Opening, paragraph 1' },
  ],
  sources: [{ url: 'https://learn.microsoft.com/acme/limits', read: true }],
  usage: { costUsd: 0.4821, models: ['gemini/gemini-3.6-flash'] },
};

const button = () => screen.getByRole('button', { name: /Run Deep review|Run again/ });

describe('DeepReviewPanel', () => {
  beforeEach(() => runJob.mockReset());

  it('queues the deep-review job for this draft, then asks the page to reload', async () => {
    runJob.mockResolvedValue({ status: 'succeeded', result: { verdict: 'SIGN_OFF' } });
    const onReviewed = vi.fn();
    render(<DeepReviewPanel contentId="d1" review={null} text={TEXT} onReviewed={onReviewed} />);
    fireEvent.click(button());
    await waitFor(() => expect(onReviewed).toHaveBeenCalledTimes(1));
    expect(runJob).toHaveBeenCalledWith('deep-review', { contentId: 'd1' }, expect.any(Object));
  });

  it('shows the job error in the card, as the live server words it before its deploy', async () => {
    runJob.mockResolvedValue({ status: 'failed', error: 'Unknown job type: deep-review' });
    const onReviewed = vi.fn();
    render(<DeepReviewPanel contentId="d1" review={null} text={TEXT} onReviewed={onReviewed} />);
    fireEvent.click(button());
    await waitFor(() =>
      expect(screen.getByText('Unknown job type: deep-review')).toBeInTheDocument()
    );
    expect(onReviewed).toHaveBeenCalled();
  });

  it('waits for a save', () => {
    render(<DeepReviewPanel contentId="d1" review={null} text={TEXT} dirty />);
    expect(button()).toBeDisabled();
    expect(screen.getByText(/Save first/)).toBeInTheDocument();
  });

  it('shows the verdict, that it blocks, and every finding with where it is and its source', () => {
    render(<DeepReviewPanel contentId="d1" review={REVIEW} text={TEXT} />);
    expect(screen.getByText('Changes required')).toBeInTheDocument();
    expect(screen.getByText(/Publishing is blocked/)).toBeInTheDocument();
    expect(
      screen.getByText('2 claims: 1 verified, 1 incorrect · 1 finding, 1 blocking')
    ).toBeInTheDocument();
    const findings = screen.getByRole('list', { name: 'Review findings' });
    expect(findings).toHaveTextContent('Section “Quotas”, paragraph 1');
    expect(findings).toHaveTextContent('Fix: Say twenty.');
    expect(findings).toHaveTextContent('blocking');
    expect(
      screen.getAllByRole('link', { name: 'https://learn.microsoft.com/acme/limits' }).length
    ).toBeGreaterThan(0);
    expect(screen.getByText(/\$0\.48/)).toBeInTheDocument();
    expect(button()).toHaveTextContent('Run again');
  });

  it('says when the text has changed since the review', async () => {
    render(
      <DeepReviewPanel
        contentId="d1"
        review={REVIEW}
        text={{ ...TEXT, body: `${TEXT.body} Edited.` }}
      />
    );
    expect(await screen.findByText(/changed since this review/)).toBeInTheDocument();
  });

  it('does not call an unchanged draft stale', async () => {
    render(<DeepReviewPanel contentId="d1" review={REVIEW} text={TEXT} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/changed since this review/)).not.toBeInTheDocument();
  });

  it('says a failed review blocks publishing', () => {
    render(
      <DeepReviewPanel
        contentId="d1"
        review={{ status: 'failed', error: 'The source check failed.' }}
        text={TEXT}
      />
    );
    expect(
      screen.getByText(/The last review did not finish: The source check failed\./)
    ).toHaveTextContent(/blocks publishing/);
  });

  it('says in plain words that the credit is used up, once, with the Claude billing link', async () => {
    const sentence =
      'The Claude account has no credit left, so Claude did not answer. Add credit at https://platform.claude.com/spending/billing and try again.';
    runJob.mockResolvedValue({ status: 'failed', error: sentence });
    const props = { contentId: 'd1', text: TEXT };
    const { rerender } = render(<DeepReviewPanel {...props} review={null} />);
    fireEvent.click(button());
    const link = await screen.findByRole('link', { name: 'Claude billing' });
    expect(link).toHaveAttribute('href', 'https://platform.claude.com/spending/billing');
    // The page reloads the draft, which now carries the same failure.
    rerender(<DeepReviewPanel {...props} review={{ status: 'failed', error: sentence }} />);
    expect(screen.getAllByRole('link', { name: 'Claude billing' })).toHaveLength(1);
    expect(screen.getByText(/cannot be published/)).toBeInTheDocument();
    expect(screen.queryByText(/did not answer/)).not.toBeInTheDocument();
  });

  it('reads a review stored before Claude took over the same way, without its code', () => {
    render(
      <DeepReviewPanel
        contentId="d1"
        text={TEXT}
        review={{ status: 'failed', error: 'The Deep review could not finish (HTTP_402).' }}
      />
    );
    expect(screen.getByRole('link', { name: 'Claude billing' })).toBeInTheDocument();
    expect(screen.queryByText(/HTTP_402/)).not.toBeInTheDocument();
  });

  it('links the page that switches web search on', () => {
    render(
      <DeepReviewPanel
        contentId="d1"
        text={TEXT}
        review={{
          status: 'failed',
          error:
            'Web search is switched off in the Claude account. Switch on web search and web fetch at https://platform.claude.com/settings/capabilities and try again.',
        }}
      />
    );
    expect(screen.getByRole('link')).toHaveAttribute(
      'href',
      'https://platform.claude.com/settings/capabilities'
    );
  });

  it('keeps the button off while a review is running elsewhere', () => {
    const running = { status: 'running', startedAt: new Date().toISOString() };
    render(<DeepReviewPanel contentId="d1" review={running} text={TEXT} />);
    expect(button()).toBeDisabled();
    expect(screen.getByText(/A review is running/)).toBeInTheDocument();
  });
});
