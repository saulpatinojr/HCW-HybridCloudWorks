import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import LinkedSentence from './LinkedSentence';

describe('LinkedSentence', () => {
  it('links the address that fixes the problem and leaves the full stop outside it', () => {
    const { container } = render(
      <p>
        <LinkedSentence>
          No credit left. Add credit at https://platform.claude.com/spending/billing. Then try
          again.
        </LinkedSentence>
      </p>
    );
    expect(screen.getByRole('link')).toHaveAttribute(
      'href',
      'https://platform.claude.com/spending/billing'
    );
    expect(screen.getByRole('link')).toHaveAttribute('rel', 'noopener noreferrer');
    expect(container.textContent).toMatch(/billing\. Then try/);
  });

  it('leaves any other address as text, a look-alike host included', () => {
    render(
      <p>
        <LinkedSentence>
          {
            'See https://example.com/a and https://platform.claude.com.example.com/b and http://elevenlabs.io'
          }
        </LinkedSentence>
      </p>
    );
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('passes through what is not a sentence', () => {
    render(
      <p>
        <LinkedSentence>
          <b>kept</b>
        </LinkedSentence>
        <LinkedSentence>{undefined}</LinkedSentence>
      </p>
    );
    expect(screen.getByText('kept')).toBeInTheDocument();
  });
});
