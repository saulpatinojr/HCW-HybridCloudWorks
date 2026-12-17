/** The contact form's topic list, and the link that starts it on "Speaking Engagement". */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-helmet-async', () => ({
  Helmet: ({ children }) => <>{children}</>,
}));

const { default: ContactPage } = await import('./ContactPage');

function topicAt(address) {
  render(
    <MemoryRouter initialEntries={[address]}>
      <ContactPage />
    </MemoryRouter>
  );
  return screen.getByLabelText('Inquiry Topic');
}

describe('ContactPage topic', () => {
  it('starts on Speaking Engagement when the link asks for the speaking topic', () => {
    expect(topicAt('/contact?topic=speaking')).toHaveValue('Speaking Engagement');
  });

  it.each(['/contact', '/contact?topic=other', '/contact?topic=constructor'])(
    'keeps the list as it was at %s: the same four topics, starting on the first',
    (address) => {
      const topic = topicAt(address);
      const options = [...topic.querySelectorAll('option')].map((option) => option.textContent);
      expect(options).toEqual([
        'Speaking Engagement',
        'Collaborative Project',
        'Technical Question',
        'General Inquiry',
      ]);
      expect(topic).toHaveValue(options[0]);
    }
  );
});
