import { describe, expect, it } from 'vitest';
import { NOT_ON_THE_SERVER_YET, imageChangeFailure } from './imageChangeFailure';

const failure = (message, status) => Object.assign(new Error(message), { status });

describe('imageChangeFailure', () => {
  it('says the server update is not live yet for a 404 the server did not explain', () => {
    const err = failure(
      'cms/images/img-1/transform failed with HTTP 404. Try again or check the logs.',
      404
    );
    expect(imageChangeFailure(err, 'Could not apply image edits.')).toBe(NOT_ON_THE_SERVER_YET);
  });

  it('keeps the sentence the server gave, on a 404 and on any other status', () => {
    expect(
      imageChangeFailure(failure('Source image blob is missing from storage', 404), 'fallback')
    ).toBe('Source image blob is missing from storage');
    expect(imageChangeFailure(failure('Some pages still show the old image.', 409), 'x')).toBe(
      'Some pages still show the old image.'
    );
  });

  it('falls back when there is no message at all', () => {
    expect(imageChangeFailure(null, 'Could not replace image file.')).toBe(
      'Could not replace image file.'
    );
    expect(imageChangeFailure({}, 'Could not replace image file.')).toBe(
      'Could not replace image file.'
    );
  });
});
