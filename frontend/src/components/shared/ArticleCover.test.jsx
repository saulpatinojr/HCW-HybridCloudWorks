/**
 * The picture of an article: its own cover, and a drawn one wherever the page
 * would otherwise have an empty frame or the same stock tile again.
 */
import React from 'react';
import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ArticleCover from './ArticleCover';
import CoverArt from './CoverArt';
import { coverTopic } from '@/lib/coverTopic';
import { VALID_PROVIDERS } from '@/context/ProviderContext';

const drawn = (container) => container.querySelector('svg[data-cover-art]');

describe('ArticleCover', () => {
  it('shows the stored cover when there is one', () => {
    const { container } = render(<ArticleCover title="A" src="https://example.com/a.png" />);
    expect(container.querySelector('img')).toHaveAttribute('src', 'https://example.com/a.png');
    expect(drawn(container)).toBeNull();
  });

  it.each([
    ['no cover', undefined],
    ['a video for a cover', 'https://example.com/clip.mp4'],
    ['a stock cover', '/images/default-heroes/azure.png'],
    ['a stock cover by its whole address', 'https://x.test/images/default-heroes/multi.png'],
  ])('draws one for %s', (_, src) => {
    const { container } = render(<ArticleCover title="Zero trust" provider="azure" src={src} />);
    expect(container.querySelector('img')).toBeNull();
    expect(drawn(container)).toHaveAttribute('data-cover-art', 'security');
    // The title stands beside it, so the drawing says nothing to a screen reader.
    expect(drawn(container)).toHaveAttribute('aria-hidden', 'true');
  });

  it('draws one when the stored cover does not load', () => {
    const { container } = render(<ArticleCover title="A" src="https://example.com/gone.png" />);
    fireEvent.error(container.querySelector('img'));
    expect(container.querySelector('img')).toBeNull();
    expect(drawn(container)).not.toBeNull();
  });
});

describe('CoverArt', () => {
  const html = (props) => render(<CoverArt {...props} />).container.innerHTML;

  it('gives each of the nine providers its own drawing', () => {
    const all = VALID_PROVIDERS.map((provider) => html({ provider, topic: 'ai', seed: 'same' }));
    expect(new Set(all).size).toBe(VALID_PROVIDERS.length);
  });

  it('is the same picture for the same piece, and mostly another for its neighbours', () => {
    const of = (seed) => html({ provider: 'azure', topic: 'security', seed });
    expect(of('one')).toBe(of('one'));
    const seeds = Array.from({ length: 12 }, (_, index) => `an-article-${index}`);
    expect(new Set(seeds.map(of)).size).toBeGreaterThan(6);
  });

  it('never gives neighbours in a list or in rows of three the same ground', () => {
    const ground = (place) =>
      render(<CoverArt provider="azure" topic="ai" seed="same" place={place} />)
        .container.querySelector('rect')
        .getAttribute('fill');
    for (let place = 0; place < 12; place += 1) {
      expect(ground(place)).not.toBe(ground(place + 1));
      expect(ground(place)).not.toBe(ground(place + 3));
    }
  });

  it('draws something for a topic or a provider it does not know', () => {
    expect(html({ provider: 'nobody', topic: 'nothing', seed: 'x' })).toContain('<svg');
  });
});

describe('coverTopic', () => {
  it.each([
    ['Zero Trust for the AI Era', 'security'],
    ['GA: Agent kit for Azure Cosmos DB', 'ai'],
    ['Cut your Azure bill: cost basics', 'cost'],
    ['Azure Migrate for beginners', 'migration'],
    ['The new certification exam', 'learning'],
    ['A tierless design', 'architecture'],
  ])('reads "%s" as %s', (title, topic) => {
    expect(coverTopic(title)).toBe(topic);
  });
});
