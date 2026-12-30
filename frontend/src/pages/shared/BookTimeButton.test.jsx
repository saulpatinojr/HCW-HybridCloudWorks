/** "Book time with me": drawn only when a usable link has been published. */
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const loadSpeakingSnapshot = vi.hoisted(() => vi.fn());
vi.mock('@/components/widgets/sessionizeFeed', () => ({ loadSpeakingSnapshot }));

const { default: BookTimeButton } = await import('./BookTimeButton');
const { default: ContactSection } = await import('./about/ContactSection');

const LINK = 'https://booking.example/me?anonymous';
const button = () => screen.queryByRole('link', { name: /Book time with me/ });

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  loadSpeakingSnapshot.mockReset();
});

describe('BookTimeButton', () => {
  it('opens the published booking page in a new tab', async () => {
    loadSpeakingSnapshot.mockResolvedValue({ items: [], meta: { bookingUrl: LINK } });
    render(<BookTimeButton />);
    await waitFor(() => expect(button()).toHaveAttribute('href', LINK));
    expect(button()).toHaveAttribute('target', '_blank');
    expect(button()).toHaveAttribute('rel', 'noopener noreferrer');
    expect(button()).toHaveAccessibleName('Book time with me (opens in a new tab)');
  });

  it.each([
    ['no meta', { items: [], meta: null }],
    ['no link', { items: [], meta: { speakerId: 'abc' } }],
    ['a link that is not https', { items: [], meta: { bookingUrl: 'javascript:alert(1)' } }],
  ])('draws nothing with %s', async (_case, doc) => {
    loadSpeakingSnapshot.mockResolvedValue(doc);
    const { container } = render(<BookTimeButton />);
    await waitFor(() => expect(loadSpeakingSnapshot).toHaveBeenCalled());
    await Promise.resolve();
    expect(container).toBeEmptyDOMElement();
  });

  it('draws nothing while the link is read, or when it could not be read', async () => {
    loadSpeakingSnapshot.mockRejectedValue(new Error('offline'));
    const { container } = render(<BookTimeButton />);
    expect(container).toBeEmptyDOMElement();
    await waitFor(() => expect(console.error).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('is in the Contact section', async () => {
    loadSpeakingSnapshot.mockResolvedValue({ items: [], meta: { bookingUrl: LINK } });
    render(
      <MemoryRouter>
        <ContactSection />
      </MemoryRouter>
    );
    await waitFor(() => expect(button()).toHaveAttribute('href', LINK));
  });
});
