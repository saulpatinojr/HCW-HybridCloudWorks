/**
 * A hub card or a section's "more" link that would open a section with
 * nothing published is not a link: the card stays, as plain words.
 * The published counts are fixed here: GitHub has code pieces, Ansible none.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import ProviderLandingTemplate from '@/components/shared/ProviderLandingTemplate';
import { GuideCards } from './LandingSections';
import { PlaceholderLink } from '@/pages/docker/DockerPlaceholderPage';

vi.mock('@/data/publishedRoutes', async (original) => ({
  ...(await original()),
  publishedCount: (provider, section) => (provider === 'github' && section === 'code' ? 2 : 0),
}));
vi.mock('@/context/ProviderContext', async (original) => ({
  ...(await original()),
  useProviderConfig: () => ({ name: 'Example', displayName: 'Example' }),
}));

const inPage = (ui) =>
  render(
    <HelmetProvider>
      <MemoryRouter>{ui}</MemoryRouter>
    </HelmetProvider>
  );

describe('a hub link to a section', () => {
  it('is a link when the section has something, and plain words when it has nothing', () => {
    inPage(
      <GuideCards
        guides={[
          { name: 'GitHub code', description: 'Published.', to: '/github/code' },
          { name: 'Ansible code', description: 'Nothing yet.', to: '/ansible/code' },
          { name: 'A guide', description: 'A page of its own.', to: '/terraform/modules' },
        ]}
      />
    );
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/github/code',
      '/terraform/modules',
    ]);
    expect(screen.getByRole('heading', { name: 'Ansible code' })).toBeInTheDocument();
  });

  it('leaves out a section’s "more" link to an empty section and keeps the others', () => {
    inPage(
      <ProviderLandingTemplate
        provider="ansible"
        latestContent={false}
        hero={{ title: 'Example hub', cta: { label: 'Learn', to: '/ansible/education' } }}
        sections={[
          {
            title: 'Patterns',
            action: { label: 'All patterns', to: '/ansible/code' },
            content: null,
          },
          { title: 'Code', action: { label: 'All code', to: '/github/code' }, content: null },
        ]}
      />
    );
    expect(screen.queryByRole('link', { name: /All patterns/ })).toBeNull();
    expect(screen.getByRole('link', { name: /All code/ })).toHaveAttribute('href', '/github/code');
    expect(screen.getByRole('heading', { name: 'Patterns' })).toBeInTheDocument();
  });

  it('is not drawn among a Docker guide’s links when the section has nothing', () => {
    inPage(
      <>
        <PlaceholderLink link={{ label: 'The article series', to: '/docker/blog' }} />
        <PlaceholderLink link={{ label: 'Back to the Docker hub', to: '/docker' }} />
      </>
    );
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/docker',
    ]);
  });
});
