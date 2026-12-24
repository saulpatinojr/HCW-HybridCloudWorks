import React from 'react';
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import MediaImage from './MediaImage';
import RichTextBody from './RichTextBody';

it('hides a picture in HTML text that fails to load, and leaves the others', () => {
  render(
    <RichTextBody value='<p><img src="/m/gone.png" alt="Gone"><img src="/m/ok.png" alt="Fine"></p>' />
  );
  fireEvent.error(screen.getByAltText('Gone'));
  expect(screen.getByAltText('Gone')).not.toBeVisible();
  expect(screen.getByAltText('Fine')).toBeVisible();
});

it('reads a markdown picture on the old storage from its copy in Azure', () => {
  const { container } = render(
    <RichTextBody value="![A made-up picture](https://storage.googleapis.com/hybridcloudworks-61e8d.appspot.com/covers/a.png)" />
  );
  expect(container.querySelector('img').getAttribute('src')).toContain(
    '/api/public/media/covers/a.png'
  );
});

it('hides a picture that had failed before the page’s code started', () => {
  const failed = {
    complete: () => true,
    currentSrc: () => 'https://example.com/gone.png',
    naturalWidth: () => 0,
  };
  const spies = Object.entries(failed).map(([name, value]) =>
    vi.spyOn(HTMLImageElement.prototype, name, 'get').mockImplementation(value)
  );
  const html = render(<RichTextBody value='<p><img src="/m/gone.png" alt="In HTML"></p>' />);
  expect(html.getByAltText('In HTML')).not.toBeVisible();

  const cover = render(<MediaImage src="/m/gone.png" alt="A cover" fallback={<i>None</i>} />);
  expect(cover.getByText('None')).toBeInTheDocument();
  spies.forEach((spy) => spy.mockRestore());
});
