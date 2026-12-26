/**
 * A book's own voices (ADR 0055). What must hold: the ElevenLabs voices are
 * offered, empty means the Learning voice; an older stored voice name shows
 * as empty and is not sent back once a voice is changed; and a server from
 * before the change, or one that could not be read, leaves a sentence and
 * asks for no voice list.
 */
import React, { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  sendJSON: vi.fn(),
  postJSON: vi.fn(),
  authedFetch: vi.fn(),
}));

const { default: VoiceSettingsFields } = await import('./VoiceSettingsFields');

const ANN = 'ExampleVoice00000001';
const LIST = {
  voices: [{ voiceId: ANN, name: 'Ann', labels: {}, usable: true, hasPreview: true }],
};
const CATALOG = { learningVoices: { source: 'learning', voices: {} } };
const OLD = {
  provider: 'gemini',
  speakers: { Maya: 'Kore', Elena: 'Leda' },
  narrator: 'Kore',
  language: 'en-US',
  speakingRate: 1,
};

function Harness({ catalog, onChange }) {
  const [value, setValue] = useState(OLD);
  return (
    <VoiceSettingsFields
      value={value}
      catalog={catalog}
      onChange={(next) => {
        setValue(next);
        onChange?.(next);
      }}
    />
  );
}

beforeEach(() => {
  getJSON.mockReset().mockResolvedValue(LIST);
});

describe('VoiceSettingsFields', () => {
  it('shows an older voice name as empty and sends only ElevenLabs voices', async () => {
    const onChange = vi.fn();
    render(<Harness catalog={CATALOG} onChange={onChange} />);
    const maya = screen.getByRole('combobox', { name: 'Host Maya' });
    expect(maya).toHaveValue('');
    await screen.findAllByRole('option', { name: 'Ann' });
    fireEvent.change(maya, { target: { value: ANN } });
    expect(onChange).toHaveBeenLastCalledWith({
      provider: 'auto',
      speakers: { Maya: ANN, Elena: '' },
      narrator: '',
      language: 'en-US',
      speakingRate: 1,
    });
    expect(screen.queryByText(/same voice/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'Host Elena' }), {
      target: { value: ANN },
    });
    expect(screen.getByText(/have the same voice/)).toBeInTheDocument();
  });

  it.each([
    ['an older server', { model: {} }, /once the server update is in/],
    ['a failed read', { error: 'HTTP 500' }, /could not be read: HTTP 500/],
    ['a read under way', null, /Reading the voices/],
  ])('shows a sentence and no fields for %s', (_name, catalog, says) => {
    render(<Harness catalog={catalog} />);
    expect(screen.getByText(says)).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(getJSON).not.toHaveBeenCalled();
  });

  it('says why the voices could not be listed', async () => {
    getJSON.mockRejectedValue(new Error('HTTP 502'));
    render(<Harness catalog={CATALOG} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('ElevenLabs voices: HTTP 502');
  });
});
