/** The picture on a talk's card: which one is tried, and what stands in when none loads. */
import React from 'react';
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import SessionCard from './SessionCard';
import { sessionView } from './sessionView';

const BUCKET = 'hybridcloudworks-61e8d.appspot.com';
const STORED = `https://storage.googleapis.com/${BUCKET}/speakerevents/event-1/images/event-image.jpg`;
const ELSEWHERE = 'https://events.example.com/june-meetup.jpeg';

function show(session) {
  const view = sessionView(
    { id: 'event-1', name: 'A talk', date: '2026-06-24', ...session },
    0,
    2026
  );
  const { container } = render(<SessionCard view={view} onToggle={vi.fn()} onImage={vi.fn()} />);
  return () => container.querySelector('img');
}

it("tries the site's own copy when the other site's picture does not load", () => {
  const picture = show({ image: STORED, eventImageUrl: ELSEWHERE });
  expect(picture().src).toBe(ELSEWHERE);
  fireEvent.error(picture());
  expect(picture().src).toContain('/api/public/media/speakerevents/event-1/images/event-image.jpg');
});

it('draws the talk once no picture is left', () => {
  const picture = show({ image: STORED, eventImageUrl: ELSEWHERE });
  fireEvent.error(picture());
  fireEvent.error(picture());
  expect(picture()).toBeNull();
  expect(screen.queryByRole('button', { name: /View image/ })).toBeNull();
});

it('does not ask twice for one picture named in both fields', () => {
  const picture = show({ image: STORED, eventImageUrl: STORED });
  fireEvent.error(picture());
  expect(picture()).toBeNull();
});
