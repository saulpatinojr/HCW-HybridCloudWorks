/** The contact form's topic list, and the link that starts it on "Speaking Engagement". */
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-helmet-async', () => ({
  Helmet: ({ children }) => <>{children}</>,
}));

// The one place the site leaves the page; stood in for here so no real navigation happens.
vi.mock('@/lib/hardNavigate', () => ({ hardAssign: vi.fn(), hardReplace: vi.fn() }));
const { hardAssign } = await import('@/lib/hardNavigate');

const { default: ContactPage, mailLinkFor, CONTACT_ADDRESS } = await import('./ContactPage');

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

describe('ContactPage sending', () => {
  it('builds a mail link with the topic as the subject and the message, then the name, as the text', () => {
    const link = mailLinkFor({
      name: 'Alex Rivera',
      topic: 'Speaking Engagement',
      message: 'Would you speak at Example Conf 2027? & more',
    });
    expect(link.startsWith(`mailto:${CONTACT_ADDRESS}?subject=Speaking%20Engagement&body=`)).toBe(
      true
    );
    expect(decodeURIComponent(link.split('&body=')[1])).toBe(
      'Would you speak at Example Conf 2027? & more\n\nAlex Rivera'
    );
  });

  it('falls back to a general subject and leaves out an empty name', () => {
    const link = mailLinkFor({ name: ' ', topic: '', message: 'Hello' });
    expect(link).toBe(`mailto:${CONTACT_ADDRESS}?subject=General%20Inquiry&body=Hello`);
  });

  it('opens the email app when the form is sent, and says that is what it does', () => {
    hardAssign.mockClear();
    render(
      <MemoryRouter initialEntries={['/contact?topic=speaking']}>
        <ContactPage />
      </MemoryRouter>
    );
    fireEvent.change(screen.getByLabelText('Your Message'), { target: { value: 'Hello there' } });
    fireEvent.submit(screen.getByRole('button', { name: /Open in my email app/ }).closest('form'));
    expect(hardAssign).toHaveBeenCalledTimes(1);
    expect(hardAssign.mock.calls[0][0]).toContain('subject=Speaking%20Engagement');
    expect(hardAssign.mock.calls[0][0]).toContain('body=Hello%20there');
    expect(screen.getByText(/Nothing is sent from this page/)).toBeInTheDocument();
  });
});
