/**
 * The list pages that share ContentListingTemplate, when a list has nothing
 * in it: the page's own sentence is shown, and the page asks search engines
 * to leave it out ("do not index") only once the list has been read.
 */
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { HelmetProvider } from 'react-helmet-async';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ContentListingTemplate } from './ContentListingTemplate';
import ProviderCodePage from '@/components/shared/ProviderCodePage';

const codeData = vi.hoisted(() => ({ current: { items: [], loading: false, error: null } }));
vi.mock('@/hooks/useCoderCornerData', () => ({
  useCoderCornerData: () => codeData.current,
}));

const inPage = (ui) =>
  render(
    <HelmetProvider>
      <MemoryRouter>{ui}</MemoryRouter>
    </HelmetProvider>
  );

const noIndexTag = () => document.head.querySelector('meta[name="robots"][content="noindex"]');
const titleIs = (title) => waitFor(() => expect(document.title).toBe(title));

beforeEach(() => {
  codeData.current = { items: [], loading: false, error: null };
});

describe('ContentListingTemplate with nothing in the list', () => {
  it('shows the page’s own sentence and asks not to be indexed', async () => {
    inPage(<ContentListingTemplate title="Things" description="d" emptyMessage="Nothing yet." />);

    expect(screen.getByText('Nothing yet.')).toBeInTheDocument();
    expect(screen.queryByText(/published yet/)).toBeNull();
    await waitFor(() => expect(noIndexTag()).not.toBeNull());
  });

  it('keeps the general sentence, and can be indexed, for a page that passes none', async () => {
    inPage(<ContentListingTemplate title="Things" description="d" itemType="guide" />);

    expect(screen.getByText('No guides published yet.')).toBeInTheDocument();
    await titleIs('Things | HCW');
    expect(noIndexTag()).toBeNull();
  });

  it('says nothing and can be indexed while the list is loading', async () => {
    inPage(
      <ContentListingTemplate title="Things" description="d" emptyMessage="Nothing yet." loading />
    );

    await titleIs('Things | HCW');
    expect(screen.queryByText('Nothing yet.')).toBeNull();
    expect(noIndexTag()).toBeNull();
  });

  it('can be indexed once there is an item', async () => {
    inPage(
      <ContentListingTemplate
        title="Things"
        description="d"
        emptyMessage="Nothing yet."
        items={[{ title: 'A made-up item', description: 'For the test.' }]}
      />
    );

    expect(screen.getByText('A made-up item')).toBeInTheDocument();
    await titleIs('Things | HCW');
    expect(screen.queryByText('Nothing yet.')).toBeNull();
    expect(noIndexTag()).toBeNull();
  });
});

describe('the Code list page with no pieces', () => {
  it('says so in plain words, with the provider’s name', async () => {
    inPage(<ProviderCodePage provider="docker" title="Docker Code Patterns" description="d" />);

    expect(
      screen.getByText('I have not published Docker code tutorials here yet.')
    ).toBeInTheDocument();
    await waitFor(() => expect(noIndexTag()).not.toBeNull());
  });

  it('does not say so, and can be indexed, when the list could not be read', async () => {
    codeData.current = { items: [], loading: false, error: new Error('HTTP 500') };
    inPage(<ProviderCodePage provider="docker" title="Docker Code Patterns" description="d" />);

    await titleIs('Docker Code Patterns | HCW');
    expect(screen.queryByText(/I have not published/)).toBeNull();
    expect(screen.getByText('Please try again shortly.')).toBeInTheDocument();
    // The error's own text is never shown.
    expect(document.body).not.toHaveTextContent('HTTP 500');
    expect(noIndexTag()).toBeNull();
  });

  it('does not say so while loading', async () => {
    codeData.current = { items: [], loading: true, error: null };
    inPage(<ProviderCodePage provider="docker" title="Docker Code Patterns" description="d" />);

    await titleIs('Docker Code Patterns | HCW');
    expect(screen.queryByText(/I have not published/)).toBeNull();
    expect(noIndexTag()).toBeNull();
  });
});
