import { describe, expect, it } from 'vitest';
import { picturesToPlace, placePictures } from './placePictures';

const url = (name) => `/api/public/media/covers/${name}.png`;
const picture = (name, after, align = 'right') => ({
  imageUrl: url(name),
  after,
  align,
  caption: `About ${name}.`,
});
const tag = (name, align = 'right') =>
  `<module type="picture" align="${align}">{"imageUrl":"${url(name)}","caption":"About ${name}."}</module>`;
const BODY =
  'Opening line.\n\nThe role was still on\nat midnight and nobody saw it.\n\n## Four roles\n\nA reader looks and never touches.';

describe('placePictures', () => {
  it('puts a side picture above its paragraph and a full-width one under it', () => {
    const { text, placed } = placePictures(BODY, [
      picture('night', 'role was still on at midnight'),
      picture('jobs', 'A reader looks and never touches', 'all'),
    ]);
    expect(placed).toBe(2);
    expect(text).toBe(
      `Opening line.\n\n${tag('night')}\n\nThe role was still on\nat midnight and nobody saw it.\n\n## Four roles\n\nA reader looks and never touches.\n\n${tag('jobs', 'all')}\n\n`
    );
  });

  it('puts one for the first paragraph at the top', () => {
    expect(placePictures('Only line.', [picture('a', 'Only line')]).text).toBe(
      `${tag('a')}\n\nOnly line.`
    );
  });

  it('leaves out a picture that is already there, or whose words are gone', () => {
    const once = placePictures(BODY, [picture('night', 'role was still on at midnight')]).text;
    expect(placePictures(once, [picture('night', 'role was still on at midnight')])).toEqual({
      text: once,
      placed: 0,
    });
    expect(picturesToPlace(BODY, [picture('x', 'words that were cut')])).toEqual([]);
    expect(picturesToPlace(BODY, undefined)).toEqual([]);
  });

  it('stops at the number of blocks an article may hold', () => {
    const full = `${'<module type="fact" align="left">A.</module>\n\n'.repeat(13)}One.\n\nTwo.`;
    expect(placePictures(full, [picture('a', 'One.'), picture('b', 'Two.')]).placed).toBe(1);
  });

  it('reads the words as words, whatever signs are in them', () => {
    expect(placePictures('Wait (30 s)?\n\nEnd.', [picture('a', 'Wait (30 s)?')]).placed).toBe(1);
  });
});
