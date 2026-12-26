import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ListenToArticle, { lengthLabel } from './ListenToArticle';

const TAKE = '20261226093000a1b2c3';
const audio = { url: `/api/public/article-audio/content-1/${TAKE}`, durationSeconds: 372 };
const player = () => screen.getByLabelText('Article audio');

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe('ListenToArticle', () => {
  it('shows the player, its length and that the audio is made with AI, and loads nothing yet', () => {
    render(<ListenToArticle audio={audio} />);
    expect(screen.getByText(/Listen to this article · 6 min/)).toBeInTheDocument();
    expect(screen.getByText('This audio is made with AI.')).toBeInTheDocument();
    expect(player()).toHaveAttribute('preload', 'none');
    expect(player().getAttribute('src')).toContain(audio.url);
  });

  it.each([
    undefined,
    null,
    {},
    { url: 'https://example.com/a.mp3' },
    { url: '//example.com/api/public/article-audio/a/20261226093000a1b2c3' },
    { url: '/api/public/media/podcast/a.mp3' },
    { url: 'javascript:alert(1)' },
  ])('draws nothing for %j', (value) => {
    const { container } = render(<ListenToArticle audio={value} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('says the audio is not available when it cannot be read, for that recording only', () => {
    const view = render(<ListenToArticle audio={audio} />);
    fireEvent.error(player());
    expect(screen.getByRole('status')).toHaveTextContent('not available right now');
    expect(screen.queryByLabelText('Article audio')).toBeNull();
    view.rerender(
      <ListenToArticle audio={{ ...audio, url: audio.url.replace('a1b2c3', 'd4e5f6') }} />
    );
    expect(player()).toBeInTheDocument();
  });

  it('goes on from where the listener stopped, for this recording only', () => {
    const { unmount } = render(<ListenToArticle audio={audio} />);
    Object.defineProperty(player(), 'duration', { value: 372, configurable: true });
    player().currentTime = 120;
    fireEvent.pause(player());
    unmount();
    render(<ListenToArticle audio={audio} />);
    Object.defineProperty(player(), 'duration', { value: 372, configurable: true });
    fireEvent.loadedMetadata(player());
    expect(player().currentTime).toBe(120);
    cleanup();
    render(<ListenToArticle audio={{ ...audio, url: audio.url.replace('a1b2c3', 'd4e5f6') }} />);
    fireEvent.loadedMetadata(player());
    expect(player().currentTime).toBe(0);
  });

  it('writes a length only when there is one', () => {
    expect(lengthLabel(20)).toBe('1 min');
    expect(lengthLabel(null)).toBe('');
    expect(lengthLabel(0)).toBe('');
  });
});
