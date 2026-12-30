/**
 * /frameworks: each vendor's pillars from the pillar file, with the page
 * they were read from and the day it was checked, and nothing else.
 */
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { WELL_ARCHITECTED } from '@/config/wellArchitectedPillars';
import { comparedFrameworks } from '@/lib/frameworkComparison';
import FrameworksComparePage from './FrameworksComparePage';

const renderPage = (props) =>
  render(
    <HelmetProvider>
      <FrameworksComparePage {...props} />
    </HelmetProvider>
  );

const column = (provider) => screen.getByTestId(`framework-${provider}`);

describe('the Frameworks page', () => {
  it('lists three clouds’ pillars from the one file, each in the vendor’s own order', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Frameworks' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Pillars' })).toBeInTheDocument();
    for (const provider of ['azure', 'aws', 'gcp']) {
      const filed = WELL_ARCHITECTED[provider];
      const inColumn = within(column(provider));
      expect(inColumn.getByRole('heading', { level: 3 })).toHaveTextContent(filed.frameworkName);
      const names = inColumn.getAllByRole('listitem').map((item) => item.textContent);
      expect(names).toEqual(filed.pillars.map((pillar) => `${pillar.label} (opens in a new tab)`));
    }
    expect(screen.getAllByRole('article')).toHaveLength(3);
  });

  it('shows each set’s source link and the day it was checked', () => {
    renderPage();
    for (const provider of ['azure', 'aws', 'gcp']) {
      const filed = WELL_ARCHITECTED[provider];
      const inColumn = within(column(provider));
      // Each Source link says which framework it is the source of, so the
      // three are not three links all called "Source". (The test's reader
      // drops the space before the hidden words; a browser keeps it.)
      const sourceName = new RegExp(`^Source ?${filed.frameworkName} \\(opens in a new tab\\)$`);
      expect(inColumn.getByRole('link', { name: sourceName })).toHaveAttribute(
        'href',
        filed.sourceUrl
      );
      const day = column(provider).querySelector('time');
      expect(day).toHaveAttribute('datetime', filed.checkedOn);
      expect(day).toHaveTextContent(filed.checkedOn);
      expect(column(provider)).toHaveTextContent(
        `Source ${filed.frameworkName} (opens in a new tab), checked on ${filed.checkedOn}`
      );
    }
  });

  it('links each pillar to the vendor’s page for it, in a new tab', () => {
    renderPage();
    const [first] = WELL_ARCHITECTED.gcp.pillars;
    const link = within(column('gcp')).getByRole('link', { name: new RegExp(`^${first.label}`) });
    expect(link).toHaveAttribute('href', first.docUrl);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('shows no provider whose set has no source, and no score', () => {
    const { azure, aws, gcp } = WELL_ARCHITECTED;
    renderPage({ sets: comparedFrameworks({ azure, aws: { ...aws, sourceUrl: '' }, gcp }) });
    expect(screen.queryByTestId('framework-aws')).not.toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(document.body.textContent).not.toMatch(/\d\s*(of|\/)\s*\d|%/);
  });

  it('names each column and its list by the framework’s name alone', () => {
    renderPage();
    for (const provider of ['azure', 'aws', 'gcp']) {
      const { frameworkName } = WELL_ARCHITECTED[provider];
      expect(screen.getByRole('article', { name: frameworkName })).toBe(column(provider));
      expect(within(column(provider)).getByRole('list', { name: frameworkName })).toBeTruthy();
      // The heading's link still says it opens a new tab, once.
      expect(within(column(provider)).getByRole('heading', { level: 3 })).toHaveTextContent(
        new RegExp(`^${frameworkName} \\(opens in a new tab\\)$`)
      );
    }
  });

  it('describes itself to a search engine and to a shared link in the same words', async () => {
    renderPage();
    const names = ['azure', 'aws', 'gcp'].map((p) => WELL_ARCHITECTED[p].frameworkName);
    const expected = `Pillars: ${names.join(', ')}.`;
    await waitFor(() =>
      expect(document.head.querySelector('meta[name="description"]')?.content).toBe(expected)
    );
    expect(document.head.querySelector('meta[property="og:description"]')?.content).toBe(expected);
  });

  it('says so when there is nothing to show', () => {
    renderPage({ sets: [] });
    expect(screen.getByTestId('no-frameworks')).toHaveTextContent(
      'Nothing has been published yet.'
    );
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
  });
});
