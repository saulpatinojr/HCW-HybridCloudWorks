import React from 'react';
import { expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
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
