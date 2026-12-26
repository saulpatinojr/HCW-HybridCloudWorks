import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import ArticleVoice, { creditsFrom } from './ArticleVoice';
import { voicesOf } from './VoiceSelect';

const voice = (voiceId, name, type, usable = true) => ({
  voiceId,
  name,
  type,
  usable,
  labels: {},
  unavailableReason: usable ? null : 'Not on this plan.',
});
const list = {
  voices: [
    voice('d'.repeat(20), 'Sarah', 'default'),
    voice('l'.repeat(20), 'Lib', 'library', false),
    voice('o'.repeat(20), 'My voice', 'own'),
  ],
};
const setting = (over = {}) => ({
  value: { voiceId: '', monthlyCredits: 20000 },
  meta: { exists: false },
  loading: false,
  saving: false,
  error: null,
  setValue: vi.fn(),
  save: vi.fn(),
  reload: vi.fn(),
  ...over,
});
afterEach(cleanup);

describe('ArticleVoice', () => {
  it('lists the owner’s own voices first and says Default voices are ending', () => {
    expect(voicesOf(list).map((v) => v.name)).toEqual(['My voice', 'Sarah', 'Lib']);
    render(<ArticleVoice setting={setting()} voiceList={{ list }} />);
    const select = screen.getByLabelText('Voice for articles');
    const groups = within(select)
      .getAllByRole('group')
      .map((group) => group.getAttribute('label'));
    expect(groups).toEqual(['Your voices', 'Usable on this plan', 'Not available on this plan']);
    expect(
      within(select).getByRole('option', { name: /Sarah — last day 31 December 2026/ })
    ).toBeInTheDocument();
  });

  it('warns when the chosen voice is a Default one', () => {
    render(
      <ArticleVoice
        setting={setting({ value: { voiceId: 'd'.repeat(20), monthlyCredits: 1 } })}
        voiceList={{ list }}
      />
    );
    expect(screen.getByText(/Choose another one/)).toBeInTheDocument();
  });

  it('saves the voice and the limit as a number', () => {
    const own = 'o'.repeat(20);
    const s = setting({ value: { voiceId: own, monthlyCredits: '15000' } });
    render(<ArticleVoice setting={s} voiceList={{ list }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(s.save).toHaveBeenCalledWith({ voiceId: own, monthlyCredits: 15000 });
  });

  it('will not save a limit that is not a whole number', () => {
    render(
      <ArticleVoice
        setting={setting({ value: { voiceId: '', monthlyCredits: '2,000' } })}
        voiceList={{ list }}
      />
    );
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect([creditsFrom(''), creditsFrom('-1'), creditsFrom('99999999'), creditsFrom('0')]).toEqual(
      [null, null, null, 0]
    );
  });
});
