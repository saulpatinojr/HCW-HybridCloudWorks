/**
 * The AI tab as the server fills it since the AI cost change: the twelve
 * services in the server's order, the Claude credit estimate and its form,
 * what the owner typed about each plan, and the subscriptions figures. Then
 * the same tab against a server from before that change.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

import { AI_SERVICES } from '../../../../../functions/src/lib/cost/ai-services.js';
import AiTab from './AiTab';
import ServicesTab from './ServicesTab';
import { SERVER_UPDATE_NEEDED } from './ClaudeBalanceForm';
import { SUMMARY } from './fixture';
import {
  AI_CARDS,
  EMPTY_AI_SUMMARY,
  ESTIMATED_CREDIT,
  NEW_SUMMARY,
  NO_CREDIT,
  UNREAD_CARDS,
} from './aiFixture';

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

const getJSON = vi.fn();
const sendJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
}));
vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));

const onRefresh = vi.fn();
const renderTab = (summary = NEW_SUMMARY) =>
  render(
    <MemoryRouter>
      <AiTab summary={summary} onRefresh={onRefresh} />
    </MemoryRouter>
  );
const withClaude = (over) => ({
  ...NEW_SUMMARY,
  ai: {
    ...NEW_SUMMARY.ai,
    providers: NEW_SUMMARY.ai.providers.map((p) => (p.id === 'anthropic' ? { ...p, ...over } : p)),
  },
});
const planOf = (label) => screen.getByRole('region', { name: `${label}: plan and price` });
const balanceForm = () => screen.getByRole('form', { name: 'Claude balance' });
const type = (label, value) =>
  fireEvent.change(within(balanceForm()).getByLabelText(label), { target: { value } });

beforeEach(() => {
  getJSON.mockReset();
  sendJSON.mockReset().mockResolvedValue({ ok: true, settings: {} });
  onRefresh.mockReset();
});
afterEach(() => window.history.replaceState(null, '', '/'));

describe('the twelve AI services', () => {
  it('are the server’s, in the server’s order', () => {
    expect(AI_CARDS).toEqual(AI_SERVICES.map(({ id, label, kind }) => [id, label, kind]));
    renderTab();
    const titles = screen
      .getAllByRole('heading', { level: 3 })
      .map((heading) => heading.textContent)
      .filter((text) => AI_CARDS.some(([, label]) => text.startsWith(label)));
    expect(titles.map((text) => AI_CARDS.find(([, label]) => text.startsWith(label))[1])).toEqual(
      AI_CARDS.map(([, label]) => label)
    );
  });

  it('say "not configured" only when the key is known to be missing', () => {
    renderTab();
    expect(screen.getByRole('heading', { name: /^Plaud/ })).toHaveTextContent('not configured');
    expect(screen.getByRole('heading', { name: /^OpenAI/ })).not.toHaveTextContent('not');
  });

  it('show dashes and "not read yet" before anything was read', () => {
    renderTab({
      ...NEW_SUMMARY,
      ai: { ...NEW_SUMMARY.ai, providers: UNREAD_CARDS, summary: EMPTY_AI_SUMMARY },
    });
    expect(screen.getByRole('heading', { name: /^OpenAI/ })).toHaveTextContent('not read yet');
    expect(screen.getByRole('heading', { name: /^Perplexity/ })).not.toHaveTextContent('not read');
    expect(screen.getByText('Estimated spend').closest('div')).toHaveTextContent('—');
    expect(screen.queryByText(/undefined|null|NaN/)).toBeNull();
  });
});

describe('what the owner typed about a plan', () => {
  it('shows the plan, the price and the renewal, with a link that opens the row', () => {
    renderTab();
    const block = planOf('ElevenLabs');
    expect(block).toHaveTextContent('Example plan');
    expect(block).toHaveTextContent('$7.00');
    expect(block).toHaveTextContent('in 13 days');
    expect(
      within(block).getByRole('link', { name: 'Edit the plan and price of ElevenLabs' })
    ).toHaveAttribute('href', '/admin/cost?tab=services&subscription=first-entry-elevenlabs');
    expect(within(block).getByRole('link', { name: 'Billing page of ElevenLabs' })).toHaveAttribute(
      'href',
      'https://example.com/billing'
    );
  });

  it('says a gap is not filled in, never zero, and keeps the row’s own currency', () => {
    renderTab();
    const gap = planOf('Perplexity');
    expect(within(gap).getAllByText('not filled in')).toHaveLength(3);
    expect(gap).not.toHaveTextContent('$0');
    expect(
      within(gap).getByRole('link', { name: 'Fill in the plan and price of Perplexity' })
    ).toHaveAttribute('href', '/admin/cost?tab=services&subscription=first-entry-perplexity');
    expect(planOf('GitHub Copilot')).toHaveTextContent('€24.00');
    expect(planOf('GitHub Copilot')).toHaveTextContent('Yearly');
    expect(planOf('Firecrawl')).toHaveTextContent('Free');
  });

  it('asks which row it is when more than one could be, naming the ones it can', () => {
    renderTab();
    const block = planOf('Claude subscription');
    expect(block).toHaveTextContent('Which one is it?');
    expect(within(block).getByRole('link', { name: 'Open Claude example one' })).toHaveAttribute(
      'href',
      '/admin/cost?tab=services&subscription=svc-a'
    );
    expect(within(block).getByRole('link', { name: 'Open row 2' })).toBeInTheDocument();
  });

  it('points at the Services tab when a plan has no row, and says nothing for a pay-per-call service', () => {
    renderTab();
    expect(
      within(planOf('Plaud')).getByRole('link', { name: 'Add Plaud on the Services tab' })
    ).toHaveAttribute('href', '/admin/cost?tab=services');
    expect(screen.queryByRole('region', { name: 'OpenAI: plan and price' })).toBeNull();
  });

  it('keeps the subscriptions apart from the usage estimate', () => {
    renderTab();
    expect(screen.getByText('Known, per month').closest('div')).toHaveTextContent('$7.00');
    expect(screen.getByText('Known, per month').closest('div')).toHaveTextContent(
      '1 in another currency not counted'
    );
    expect(screen.getByText('Price missing').closest('div')).toHaveTextContent('3');
    fireEvent.click(screen.getByRole('button', { name: 'About AI subscriptions' }));
    expect(screen.getByRole('group', { name: 'About AI subscriptions' })).toHaveTextContent(
      /count them twice/
    );
  });
});

describe('the Claude credit', () => {
  it('shows what is left as an estimate, and the calls it could not price', () => {
    renderTab();
    expect(
      screen.getByRole('progressbar', { name: 'Claude (Anthropic API) credit used' })
    ).toHaveAttribute('aria-valuetext', '25% used');
    expect(screen.getByText('Left (estimate)').closest('div')).toHaveTextContent('$30.00');
    expect(screen.getByText('Balance typed').closest('div')).toHaveTextContent('$40.00');
    expect(screen.getByText('Spent since').closest('div')).toHaveTextContent('61 calls');
    expect(screen.getByText(/2 of those calls have no known price/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the Claude billing page' })).toHaveAttribute(
      'href',
      'https://platform.claude.com/spending/billing'
    );
  });

  it('says when no balance is typed, when it waits for a reading, and when a reading failed', () => {
    const { unmount } = renderTab(withClaude({ credit: NO_CREDIT }));
    expect(screen.getByText(/No balance typed yet/)).toBeInTheDocument();
    unmount();
    renderTab(
      withClaude({ credit: { ...ESTIMATED_CREDIT, state: 'not-read-yet', lastReadFailed: true } })
    );
    expect(screen.getByText(/The balance is saved/)).toBeInTheDocument();
    expect(screen.getByText(/last reading of the spend since then failed/)).toBeInTheDocument();
    expect(screen.queryByText('Left (estimate)')).toBeNull();
  });

  it('saves the amount and the day alone, then asks the page to read again', async () => {
    renderTab(withClaude({ credit: NO_CREDIT }));
    const save = within(balanceForm()).getByRole('button', { name: 'Save balance' });
    expect(save).toBeDisabled();
    type('Balance now (USD)', '12.5');
    type('Read on', '2026-11-12');
    fireEvent.submit(balanceForm());
    await waitFor(() => expect(onRefresh).toHaveBeenCalledWith(false));
    expect(sendJSON.mock.calls).toEqual([
      ['cms/cost/settings', 'PUT', { claudeBalance: { amountUsd: 12.5, date: '2026-11-12' } }],
    ]);
  });

  it('sends nothing while the boxes still say what is saved', () => {
    renderTab();
    expect(within(balanceForm()).getByLabelText('Balance now (USD)')).toHaveValue(40);
    fireEvent.submit(balanceForm());
    expect(sendJSON).not.toHaveBeenCalled();
  });

  it('counts a new balance from today, not from the day of the old one', async () => {
    renderTab();
    const day = within(balanceForm()).getByLabelText('Read on');
    const savedDay = day.value;
    type('Balance now (USD)', '60');
    const today = day.max;
    expect(today > savedDay).toBe(true);
    expect(day).toHaveValue(today);
    const amount = within(balanceForm()).getByLabelText('Balance now (USD)');
    amount.focus();
    fireEvent.submit(balanceForm());
    expect(await within(balanceForm()).findByRole('status')).toHaveTextContent('Saved.');
    expect(sendJSON.mock.calls).toEqual([
      ['cms/cost/settings', 'PUT', { claudeBalance: { amountUsd: 60, date: today } }],
    ]);
  });

  it('keeps the form, its focus and "Saved." when the page reads the new balance', async () => {
    const page = (credit) => (
      <MemoryRouter>
        <AiTab summary={withClaude({ credit })} onRefresh={onRefresh} />
      </MemoryRouter>
    );
    const { rerender } = render(page(ESTIMATED_CREDIT));
    type('Balance now (USD)', '60');
    const save = within(balanceForm()).getByRole('button', { name: 'Save balance' });
    const amount = within(balanceForm()).getByLabelText('Balance now (USD)');
    fireEvent.submit(balanceForm());
    await within(balanceForm()).findByText('Saved.');
    amount.focus();
    const { date } = sendJSON.mock.calls[0][2].claudeBalance;
    rerender(page({ ...ESTIMATED_CREDIT, balanceUsd: 60, balanceDate: date }));
    expect(amount).toHaveFocus();
    expect(within(balanceForm()).getByText('Saved.')).toBeInTheDocument();
    expect(save).toBeDisabled();
  });

  it('clears a saved balance', async () => {
    renderTab();
    fireEvent.click(within(balanceForm()).getByRole('button', { name: 'Clear balance' }));
    await waitFor(() =>
      expect(sendJSON).toHaveBeenCalledWith('cms/cost/settings', 'PUT', { claudeBalance: null })
    );
  });

  it('says the server needs its update when it does not know the setting, and keeps the draft', async () => {
    sendJSON.mockRejectedValue(
      Object.assign(new Error('Unknown setting(s): claudeBalance. Allowed: telegram'), {
        status: 400,
      })
    );
    renderTab(withClaude({ credit: NO_CREDIT }));
    type('Balance now (USD)', '9');
    fireEvent.submit(balanceForm());
    expect(await screen.findByRole('alert')).toHaveTextContent(SERVER_UPDATE_NEEDED);
    expect(within(balanceForm()).getByLabelText('Balance now (USD)')).toHaveValue(9);
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('shows the server’s own sentence for any other refusal', async () => {
    sendJSON.mockRejectedValue(
      Object.assign(new Error('claudeBalance.date must be a real day'), { status: 400 })
    );
    renderTab(withClaude({ credit: NO_CREDIT }));
    type('Balance now (USD)', '9');
    fireEvent.submit(balanceForm());
    expect(await screen.findByRole('alert')).toHaveTextContent('must be a real day');
  });
});

describe('a server from before this change', () => {
  it('still draws every card it sends, and says what waits for the server', () => {
    renderTab(SUMMARY);
    expect(screen.getByText(/needs its next update before it can estimate/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /ElevenLabs/ })).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Claude balance' })).toBeNull();
    expect(screen.queryByText('Price missing')).toBeNull();
    expect(screen.getByText('Estimated spend').closest('div')).toHaveTextContent('$4.23');
  });
});

describe('a link to one row of the Services sheet', () => {
  const open = (id) => {
    window.history.replaceState(null, '', `/admin/cost?tab=services&subscription=${id}`);
    getJSON.mockResolvedValue({ ok: true, today: '2026-11-13', items: SUMMARY.services.items });
    return render(
      <MemoryRouter>
        <ServicesTab summary={SUMMARY} />
      </MemoryRouter>
    );
  };

  it('opens that row’s form once, even when the row is also listed as overdue', async () => {
    const [overdue] = SUMMARY.services.overdue;
    open(overdue.id);
    expect(await screen.findAllByRole('form', { name: `Edit: ${overdue.name}` })).toHaveLength(1);
  });

  it('says so when the row is gone', async () => {
    open('no-such-row');
    expect(await screen.findByText(/no longer on the sheet/)).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: /^Edit:/ })).toBeNull();
  });
});
