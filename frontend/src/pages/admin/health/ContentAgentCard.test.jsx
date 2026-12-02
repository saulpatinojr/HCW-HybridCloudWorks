/**
 * An agent key's card on Health, Overview: the word in its top corner for a
 * key that can be used, one that was revoked (switched off by the owner) and
 * one that was never made (#2053).
 */
import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ContentAgentCard, agentCardStatus } from './ContentAgentCard';
import { contentAgentVerdict } from './digestVerdicts';

const NO_REFUSALS = { total: 0, byReason: [], lastAt: null, bounded: false, unavailable: false };
const TWO_REFUSALS = {
  total: 2,
  byReason: [{ reason: 'wrong-key', count: 2 }],
  lastAt: '2026-04-12T08:40:00Z',
  bounded: false,
  unavailable: false,
};

/** A made-up agent's block, as the ops snapshot carries one. */
const agentWith = (key, denials = NO_REFUSALS) => ({
  id: 'example',
  label: 'Example Agent',
  key: {
    present: true,
    active: true,
    createdAt: '2026-04-01T00:00:00Z',
    rotatedAt: null,
    revokedAt: null,
    lastUsedAt: '2026-04-12T08:50:00Z',
    unavailable: false,
    ...key,
  },
  sectionsOff: [],
  denials,
  lastCheckedAt: '2026-04-12T09:00:00Z',
});

const REVOKED = { active: false, revokedAt: '2026-04-11T00:00:00Z' };
const NEVER_MADE = { present: false, active: false, createdAt: null, lastUsedAt: null };

const renderCard = (agent) =>
  render(
    <MemoryRouter>
      <ContentAgentCard agent={agent} />
    </MemoryRouter>
  );

/** The word in the card's top corner, as its id (healthy, degraded, unknown …). */
const cornerStatus = () =>
  screen
    .getByTestId('content-agent-card')
    .querySelector('[data-slot="status"] [data-status]')
    .getAttribute('data-status');

describe('ContentAgentCard', () => {
  it('does not say Healthy for a revoked key that nothing is calling', () => {
    renderCard(agentWith(REVOKED));
    const card = screen.getByTestId('content-agent-card');
    expect(cornerStatus()).toBe('unknown');
    expect(within(card).queryByText('Healthy')).not.toBeInTheDocument();
    // The card says what it is: the Key badge and the sentence both name it.
    expect(within(card).getByText('revoked')).toBeInTheDocument();
    expect(within(card).getByText(/Example Agent's key is revoked/)).toBeInTheDocument();
  });

  it('keeps Degraded for a revoked key that is still being called', () => {
    renderCard(agentWith(REVOKED, TWO_REFUSALS));
    const card = screen.getByTestId('content-agent-card');
    expect(cornerStatus()).toBe('degraded');
    expect(within(card).getByText('revoked')).toBeInTheDocument();
    expect(within(card).getByText(/2 refusals in the last day/)).toBeInTheDocument();
  });

  it('does not say Healthy for a key that was never made, and says there is none', () => {
    renderCard(agentWith(NEVER_MADE));
    const card = screen.getByTestId('content-agent-card');
    expect(cornerStatus()).toBe('unknown');
    expect(within(card).queryByText('Healthy')).not.toBeInTheDocument();
    expect(within(card).getByText('none')).toBeInTheDocument();
    expect(within(card).getByText(/Example Agent has no key yet/)).toBeInTheDocument();
  });

  it('still says Healthy for a key in use with no refusals, and Degraded with some', () => {
    const { unmount } = renderCard(agentWith({}));
    expect(cornerStatus()).toBe('healthy');
    expect(
      within(screen.getByTestId('content-agent-card')).getByText('active')
    ).toBeInTheDocument();
    unmount();
    renderCard(agentWith({}, TWO_REFUSALS));
    expect(cornerStatus()).toBe('degraded');
  });
});

describe('agentCardStatus', () => {
  const statusFor = (agent) => agentCardStatus(agent.key, contentAgentVerdict(agent));

  it('lets only a key that can be used read healthy', () => {
    expect(statusFor(agentWith({}))).toBe('healthy');
    expect(statusFor(agentWith(REVOKED))).toBe('unknown');
    expect(statusFor(agentWith(NEVER_MADE))).toBe('unknown');
  });

  it('passes every other word through as the verdict gave it', () => {
    expect(statusFor(agentWith(REVOKED, TWO_REFUSALS))).toBe('degraded');
    expect(statusFor(agentWith({}, TWO_REFUSALS))).toBe('degraded');
    // Refusals that could not be counted, and a key record that could not be read.
    expect(statusFor(agentWith(REVOKED, { ...NO_REFUSALS, unavailable: true }))).toBe('unknown');
    expect(statusFor(agentWith({ present: false, active: false, unavailable: true }))).toBe(
      'unknown'
    );
  });
});
