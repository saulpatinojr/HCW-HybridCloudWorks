/** Coming up, on the Speaking page: a card for each talk, three small months, and a month view. */
import React from 'react';
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { runAxe } from '@/test-utils/axe';
import { speakingLists } from '@/lib/speakingPage';
import { downloadTalk } from '@/lib/talkIcs';
import UpcomingTalks from './UpcomingTalks';

vi.mock('@/lib/talkIcs', () => ({ downloadTalk: vi.fn() }));

const TODAY = '2027-02-09';
const row = (id, name, date, over) => ({
  id,
  name,
  date,
  status: 'accepted',
  display: true,
  ...over,
});
const { upcoming } = speakingLists(
  [
    row('b', 'Platform Day', '2027-03-11'),
    row('a', 'Example Cloud Week', '2027-02-17', {
      startTime: '10:30',
      endTime: '11:15',
      timeZone: 'America/Chicago',
      location: 'Austin, Texas',
      eventUrl: 'https://example.com/',
      sessions: [{ title: 'Zero trust in plain words' }],
    }),
  ],
  TODAY
);

it('lists the next talk first, with its hours, its page and a file for the visitor’s calendar', async () => {
  const { container } = render(<UpcomingTalks talks={upcoming} today={TODAY} />);
  const [first, second] = screen.getAllByRole('article');
  expect(
    within(first).getByRole('heading', { name: 'Zero trust in plain words' })
  ).toBeInTheDocument();
  expect(
    within(first).getByText('Wednesday, February 17, 10:30 AM to 11:15 AM Central, Austin, Texas')
  ).toBeInTheDocument();
  expect(
    within(first).getByRole('link', { name: 'Event page for Example Cloud Week' })
  ).toHaveAttribute('href', 'https://example.com/');
  expect(within(second).queryByRole('link')).not.toBeInTheDocument();
  fireEvent.click(
    within(first).getByRole('button', { name: 'Add Example Cloud Week to my calendar' })
  );
  expect(downloadTalk).toHaveBeenCalledWith(upcoming[0]);
  // A day with a talk in the small months goes to that talk's card.
  const day = screen.getByRole('link', { name: 'Wednesday, February 17, Example Cloud Week' });
  expect(container.querySelector(day.getAttribute('href'))).toBe(first);
  expect(await runAxe(container)).toHaveNoViolations();
});

it('shows one month at a time, with the picked talk under it', async () => {
  const { container } = render(<UpcomingTalks talks={upcoming} today={TODAY} />);
  fireEvent.click(screen.getByRole('button', { name: 'Month' }));
  expect(screen.getByRole('table', { name: 'February 2027' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Previous month' })).toBeDisabled();
  expect(screen.getByRole('article')).toHaveTextContent('Zero trust in plain words');
  fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
  expect(screen.getByRole('article')).toHaveTextContent('Platform Day');
  expect(await runAxe(container)).toHaveNoViolations();
  fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
  expect(screen.getByText('No talks this month.')).toBeInTheDocument();
});
