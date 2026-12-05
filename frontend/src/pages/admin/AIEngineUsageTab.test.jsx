import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AIEngineUsageTab, { labelForSource, SOURCE_LABELS } from './AIEngineUsageTab';
import { aiEngine } from '@/lib/aiEngine';

vi.mock('@/lib/aiEngine', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    aiEngine: {
      ...actual.aiEngine,
      getUsageRecords: vi.fn(),
      getAiFeatures: vi.fn(),
    },
  };
});

vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }) => <div data-testid="responsive-container">{children}</div>,
  BarChart: ({ children }) => <div data-testid="bar-chart">{children}</div>,
  Bar: () => <div data-testid="bar" />,
  XAxis: () => <div data-testid="x-axis" />,
  YAxis: () => <div data-testid="y-axis" />,
  CartesianGrid: () => <div data-testid="cartesian-grid" />,
  Tooltip: () => <div data-testid="tooltip" />,
}));

describe('AIEngineUsageTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('labelForSource', () => {
    it('returns predefined human label when found in SOURCE_LABELS', () => {
      expect(labelForSource('admin')).toBe(SOURCE_LABELS.admin);
      expect(labelForSource('images:cover')).toBe(SOURCE_LABELS['images:cover']);
    });

    it('formats ai: prefixed features using catalogue or fallback slug', () => {
      const catalogue = {
        summarize: { label: 'Summary Generation' },
      };
      expect(labelForSource('ai:summarize', catalogue)).toBe('AI — Summary Generation');
      expect(labelForSource('ai:unknown_feat', catalogue)).toBe('AI — unknown_feat');
    });

    it('falls back to raw source string when not recognized', () => {
      expect(labelForSource('custom-unknown-source')).toBe('custom-unknown-source');
    });
  });

  describe('component rendering', () => {
    it('shows loading state initially', () => {
      aiEngine.getUsageRecords.mockReturnValue(new Promise(() => {}));
      aiEngine.getAiFeatures.mockReturnValue(new Promise(() => {}));

      const { container } = render(<AIEngineUsageTab />);
      expect(container.querySelector('.animate-spin')).toBeInTheDocument();
    });

    it('shows error message if usage fetch fails', async () => {
      aiEngine.getUsageRecords.mockRejectedValue(new Error('Permission denied'));
      aiEngine.getAiFeatures.mockResolvedValue({ catalogue: {} });

      render(<AIEngineUsageTab />);

      await waitFor(() => {
        expect(screen.getByText('Usage could not be read')).toBeInTheDocument();
        expect(screen.getByText('Permission denied')).toBeInTheDocument();
      });
      expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
    });

    it('renders empty state when no records are returned', async () => {
      aiEngine.getUsageRecords.mockResolvedValue([]);
      aiEngine.getAiFeatures.mockResolvedValue({ catalogue: {} });

      render(<AIEngineUsageTab />);

      await waitFor(() => {
        expect(screen.getByText('No usage logged yet')).toBeInTheDocument();
      });
    });

    it('renders usage statistics and table when records exist', async () => {
      aiEngine.getUsageRecords.mockResolvedValue([
        {
          id: 'rec-1',
          source: 'admin',
          provider: 'google',
          model: 'gemini-1.5-pro',
          totalTokens: 150,
          estimatedCostUsd: 0.002,
          timestamp: new Date().toISOString(),
        },
      ]);
      aiEngine.getAiFeatures.mockResolvedValue({ catalogue: {} });

      render(<AIEngineUsageTab />);

      await waitFor(() => {
        expect(screen.getByText('Est. Cost (USD)')).toBeInTheDocument();
        expect(screen.getByText('Total Tokens')).toBeInTheDocument();
        expect(screen.getAllByText('Admin playground').length).toBeGreaterThanOrEqual(1);
        expect(screen.getAllByText('google').length).toBeGreaterThanOrEqual(1);
      });
    });
  });
});

describe('unknown and very small costs', () => {
  it('excludes missing costs from subtotals and preserves small paid calls', async () => {
    aiEngine.getUsageRecords.mockResolvedValue([
      { id: 'unknown', provider: 'gemini', model: 'new-model', totalTokens: 10 },
      {
        id: 'tiny',
        provider: 'openai',
        model: 'gpt-5-nano',
        totalTokens: 1,
        estimatedCostUsd: 0.00000005,
      },
      { id: 'free', provider: 'nvidia', model: 'trial', totalTokens: 1, estimatedCostUsd: 0 },
    ]);
    aiEngine.getAiFeatures.mockResolvedValue({ catalogue: {} });
    render(<AIEngineUsageTab />);
    expect(
      await screen.findByText(/1 call with unknown cost excluded; subtotal is incomplete/)
    ).toBeInTheDocument();
    // What the figures are, and why one task row holds most of an audio
    // run's cost, are behind the question marks (#1951).
    for (const [name, words] of [
      ['About Usage & Cost', /not a provider invoice/],
      ['About Breakdown by Task', /What spent the money/],
    ]) {
      expect(screen.queryByText(words)).toBeNull();
      fireEvent.click(screen.getByRole('button', { name }));
      expect(screen.getByRole('group', { name })).toHaveTextContent(words);
      fireEvent.keyDown(document.activeElement, { key: 'Escape' });
    }
    expect(screen.getByText('unpriced')).toBeInTheDocument();
    expect(screen.getAllByText('$0.00000005').length).toBeGreaterThan(0);
    const totals = aiEngine.aggregateByProvider([
      { provider: 'gemini' },
      { provider: 'gemini', estimatedCostUsd: 0 },
    ]);
    expect(totals.gemini).toMatchObject({ calls: 2, costUsd: 0, unpriced: 1 });
  });
});
