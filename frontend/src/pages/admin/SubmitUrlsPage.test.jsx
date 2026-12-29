import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import SubmitUrlsPage from './SubmitUrlsPage';

const mockFetchPromptSets = vi.fn().mockResolvedValue([]);
const mockFetchPromptSet = vi.fn().mockResolvedValue({});
const mockFetchPromptNames = vi.fn().mockResolvedValue([]);
const mockFetchPrompt = vi.fn().mockResolvedValue({});
const mockFetchPageAssignment = vi.fn().mockResolvedValue(null);
const mockSavePageAssignment = vi.fn().mockResolvedValue({});

vi.mock('@/hooks/useImagePrompts', () => ({
  useImagePrompts: () => ({
    fetchPromptSets: mockFetchPromptSets,
    fetchPromptSet: mockFetchPromptSet,
    fetchPromptNames: mockFetchPromptNames,
    fetchPrompt: mockFetchPrompt,
    fetchPageAssignment: mockFetchPageAssignment,
    savePageAssignment: mockSavePageAssignment,
  }),
}));

vi.mock('@/lib/api', () => ({
  getJSON: vi.fn().mockResolvedValue({}),
  postJSON: vi.fn().mockResolvedValue({}),
  sendJSON: vi.fn().mockResolvedValue({}),
}));

describe('SubmitUrlsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('renders the workflow header, summary card, and all four stage cards', () => {
    render(
      <MemoryRouter initialEntries={['/admin/new-content']}>
        <SubmitUrlsPage />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { level: 1, name: /New content/i })).toBeInTheDocument();
    // Card headings are three words at most (#1951).
    for (const name of [
      'Your choices so far',
      'Stage 1: Options',
      'Stage 2: Sources',
      'Stage 3: Images',
      'Stage 4: Draft',
    ]) {
      expect(screen.getByRole('heading', { name })).toBeInTheDocument();
    }
    expect(screen.getByLabelText('Builder progress')).toHaveTextContent('Step 1');
  });

  // The admin design system keeps explanations off the page (#1951): what a
  // card is for is behind the question mark beside its heading. One row per
  // explanation, so one that goes missing fails here.
  it.each([
    ['About Your choices so far', /The draft, the images and the saved item all use these/],
    ['About Stage 1: Options', /Global options: what the new item will be, chosen before/],
    ['About Stage 1: Options', /an optional title and date, and its kind\s+and idea origin/],
    ['About Stage 2: Sources', /URL submission: give the address of the article the draft is/],
    ['About Stage 2: Sources', /keeps it in this\s+browser tab only/],
    ['About Stage 2: Sources', /stored on the site when you save it in Stage 4/],
    ['About Stage 3: Images', /Image generation: upload your own pictures, have the site generate/],
    ['About Stage 4: Draft', /Content draft: edit the generated title, summary and text/],
    ['About Stage 4: Draft', /the checklist shows what is still missing/],
    ['About Saved to Image gallery', /pictures generated on this page since it was opened/],
    ['How this works: New content', /Stage 4 previews the page, checks readiness and saves/],
  ])('keeps the explanation behind "%s"', (name, says) => {
    render(
      <MemoryRouter initialEntries={['/admin/new-content']}>
        <SubmitUrlsPage />
      </MemoryRouter>
    );
    expect(screen.queryByText(says)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name }));
    expect(screen.getByRole('group', { name }).textContent).toMatch(says);
  });

  // The gallery is called what the menu calls it, and the link goes where
  // the menu's does: both read from the nav registry (#2064).
  it('names the Image gallery as the menu does, and links it', () => {
    render(
      <MemoryRouter initialEntries={['/admin/new-content']}>
        <SubmitUrlsPage />
      </MemoryRouter>
    );
    expect(screen.queryByText(/AI Image gallery/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Open Image gallery' })).toHaveAttribute(
      'href',
      '/admin/image-gallery'
    );
  });

  it('keeps on the page what pressing a button does', () => {
    render(
      <MemoryRouter initialEntries={['/admin/new-content']}>
        <SubmitUrlsPage />
      </MemoryRouter>
    );
    // Beside Generate and beside Submit: not behind a question mark.
    expect(
      screen.getByText('Generated images are saved to the Image gallery automatically.')
    ).toBeInTheDocument();
    expect(screen.getByText(/Submit has the AI write a title, a summary/)).toBeInTheDocument();
    expect(screen.getByText(/are sent with the URL when you press Submit/)).toBeInTheDocument();
    expect(screen.getByText(/They are read when you press Submit/)).toBeInTheDocument();
  });

  it('allows entering a title and updating stage 1 fields', () => {
    render(
      <MemoryRouter initialEntries={['/admin/new-content']}>
        <SubmitUrlsPage />
      </MemoryRouter>
    );

    const titleInput = screen.getByPlaceholderText(/A working title/i);
    expect(titleInput).toBeInTheDocument();
    fireEvent.change(titleInput, { target: { value: 'My Awesome New Article' } });
    expect(titleInput).toHaveValue('My Awesome New Article');
  });
});
