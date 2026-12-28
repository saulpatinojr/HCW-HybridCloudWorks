/**
 * The drawn diagrams of the architecture designs in `../architectures.js`.
 *
 * One JSON file per design, written by the drawing tool and not by hand: the
 * picture's size and words, and for each step of "How it works" where its
 * number is and which parts light up. The files a reader gets are in
 * `public/diagrams/<provider>/`: the picture (`.svg`), the same for a link
 * preview (`.png`), and the editable source (`.drawio`).
 *
 * How to add or change one: docs/content/design-diagrams.md. The test beside
 * this file fails when a picture and its data, or its page, stop matching.
 */
import secure2TierAzure from './azure/secure-2-tier-azure.json';

const DIAGRAMS = {
  azure: { 'secure-2-tier-azure': secure2TierAzure },
};

/** Every drawn design as `{ provider, slug }`. */
export const DRAWN_DESIGNS = Object.entries(DIAGRAMS).flatMap(([provider, bySlug]) =>
  Object.keys(bySlug).map((slug) => ({ provider, slug }))
);

/** The diagram of a built-in design with the addresses of its files, or null. */
export function designDiagram(provider, slug) {
  const catalogue = Object.hasOwn(DIAGRAMS, provider) ? DIAGRAMS[provider] : {};
  if (!Object.hasOwn(catalogue, slug)) return null;
  const base = `/diagrams/${provider}/${slug}`;
  return {
    ...catalogue[slug],
    picture: `${base}.svg`,
    sharePicture: `${base}.png`,
    source: `${base}.drawio`,
  };
}
