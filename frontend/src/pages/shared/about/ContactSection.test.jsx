/** The contact form's topic list, and the link that starts it on "Speaking Engagement". */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

// The one place the site leaves the page; stood in for here so no real navigation happens.
vi.mock('@/lib/hardNavigate', () => ({ hardAssign: vi.fn(), hardReplace: vi.fn() }));
const { hardAssign } = await import('@/lib/hardNavigate');

const {
  default: ContactSection,
  mailLinkFor,
  CONTACT_ADDRESS,
  LONGEST_MAIL_LINK,
} = await import('./ContactSection');

function topicAt(address) {
  render(
    <MemoryRouter initialEntries={[address]}>
      <ContactSection />
    </MemoryRouter>
  );
  return screen.getByLabelText('Inquiry Topic');
}

describe('ContactSection channels', () => {
  it.each([
    ['Sessionize', 'https://sessionize.com/saulpatinojr/'],
    ['Popl', 'https://popl.co/profile/saulpatino'],
    ['LinkedIn', 'https://www.linkedin.com/in/saulpatino/'],
    ['GitHub', 'https://github.com/saulpatinojr'],
    ['Twitter', 'https://x.com/HCW_Architect'],
  ])('sends %s to the owner’s own profile', (name, href) => {
    render(
      <MemoryRouter>
        <ContactSection />
      </MemoryRouter>
    );
    expect(screen.getByRole('link', { name })).toHaveAttribute('href', href);
  });
});

describe('ContactSection topic', () => {
  it('starts on Speaking Engagement when the link asks for the speaking topic', () => {
    expect(topicAt('/about?topic=speaking#contact')).toHaveValue('Speaking Engagement');
  });

  it.each(['/about', '/about?topic=other', '/about?topic=constructor'])(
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

describe('ContactSection sending', () => {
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
      'Would you speak at Example Conf 2027? & more\r\n\r\nAlex Rivera'
    );
  });

  it('falls back to a general subject and leaves out an empty name', () => {
    const link = mailLinkFor({ name: ' ', topic: '', message: 'Hello' });
    expect(link).toBe(`mailto:${CONTACT_ADDRESS}?subject=General%20Inquiry&body=Hello`);
  });

  function renderForm() {
    hardAssign.mockClear();
    render(
      <MemoryRouter initialEntries={['/about?topic=speaking#contact']}>
        <ContactSection />
      </MemoryRouter>
    );
    return {
      message: screen.getByLabelText('Your Message'),
      button: screen.getByRole('button', { name: /Open in my email app/ }),
    };
  }

  it('opens the email app when the button is pressed, and says that is what it does', () => {
    const { message, button } = renderForm();
    fireEvent.change(message, { target: { value: 'Hello there' } });
    fireEvent.click(button);
    expect(hardAssign).toHaveBeenCalledTimes(1);
    expect(hardAssign.mock.calls[0][0]).toContain('subject=Speaking%20Engagement');
    expect(hardAssign.mock.calls[0][0]).toContain('body=Hello%20there');
    expect(screen.getByText(/Nothing is sent from this page/)).toBeInTheDocument();
    expect(button).toHaveAccessibleDescription(/If no email app opens, write to/);
  });

  it('has no submit button, so nothing is sent the browser’s own way before the script loads', () => {
    const { button } = renderForm();
    expect(button).toHaveAttribute('type', 'button');
    expect(button.closest('form').querySelector('[type="submit"]')).toBeNull();
    // No box that looks used but is not: the reply address is the sender's own.
    expect(screen.queryByLabelText('Email Address')).toBeNull();
  });

  it.each(['', '   \n  '])('opens nothing for an empty message (%j)', (value) => {
    const { message, button } = renderForm();
    fireEvent.change(message, { target: { value } });
    fireEvent.click(button);
    expect(hardAssign).not.toHaveBeenCalled();
    expect(message.checkValidity()).toBe(false);
  });

  it('asks for a long message to be copied instead of opening a link an email app may cut', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { message, button } = renderForm();
    const long = 'word '.repeat(LONGEST_MAIL_LINK / 4);
    fireEvent.change(message, { target: { value: long } });
    fireEvent.click(button);
    expect(hardAssign).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('too long for some email apps');

    fireEvent.click(screen.getByRole('button', { name: 'Copy my message' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Copied.'));
    expect(writeText).toHaveBeenCalledWith(long.trim());
  });
});
