import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getJSON, postJSON, sendJSON } from '@/lib/api';
import AudioServiceCards from './AudioServiceCards';

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal()),
  getJSON: vi.fn(),
  postJSON: vi.fn(),
  putJSON: vi.fn(() => Promise.resolve({})),
  sendJSON: vi.fn(() => Promise.resolve({})),
}));

const draw = () =>
  render(
    <MemoryRouter>
      <AudioServiceCards />
    </MemoryRouter>
  );
const card = (container, id) => within(container.querySelector(`[data-service="${id}"]`));

describe('the audio services on AI services', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sendJSON.mockResolvedValue({});
    getJSON.mockResolvedValue({ services: {} });
  });

  it('says what each does, where it is used, what it costs and where it is set up', () => {
    const { container } = draw();
    const eleven = card(container, 'elevenlabs');
    expect(
      eleven.getByText(/Listen & Learn, Live pages \(Audio\), Platform settings/)
    ).toBeInTheDocument();
    expect(eleven.getByText(/monthly plan with a credit allowance/)).toBeInTheDocument();
    expect(eleven.getByRole('link', { name: 'Integrations → Keys' })).toHaveAttribute(
      'href',
      '/admin/integrations?tab=keys'
    );
    expect(eleven.getByRole('link', { name: 'Settings → Audio' })).toHaveAttribute(
      'href',
      '/admin/platform-settings?tab=audio'
    );
    const plaud = card(container, 'plaud');
    expect(plaud.getByText(/Recording hub, Interviews/)).toBeInTheDocument();
    expect(plaud.getByRole('link', { name: 'Recording hub → Settings' })).toHaveAttribute(
      'href',
      '/admin/recording-hub?tab=settings'
    );
    expect(plaud.getByRole('link', { name: 'Plaud on Integrations' })).toHaveAttribute(
      'href',
      expect.stringContaining('service=plaud')
    );
  });

  it('offers no switch and no model control: neither is a provider a chat falls through to', () => {
    draw();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByText(/Models \(/)).toBeNull();
  });

  it('runs the Integrations test and shows its answer', async () => {
    getJSON.mockImplementation((path) =>
      Promise.resolve(
        path === 'cms/podcast/elevenlabs'
          ? { configured: true, subscription: { tier: 'example', creditsLeft: 9, creditLimit: 10 } }
          : { services: {} }
      )
    );
    draw();
    fireEvent.click(screen.getByRole('button', { name: 'Test ElevenLabs' }));
    expect(
      await screen.findByText('Connected on the example plan, with 9 of 10 credits left.')
    ).toBeInTheDocument();
    expect(postJSON).not.toHaveBeenCalled();
  });

  it('shows the server’s sentence when the key is refused, and stays usable', async () => {
    getJSON.mockImplementation((path) =>
      path === 'cms/podcast/elevenlabs'
        ? Promise.resolve({ configured: false, reason: 'ELEVENLABS_API_KEY is not set' })
        : Promise.reject(new Error('not there'))
    );
    draw();
    fireEvent.click(screen.getByRole('button', { name: 'Test ElevenLabs' }));
    expect(await screen.findByText('ELEVENLABS_API_KEY is not set')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Test ElevenLabs' })).toBeEnabled()
    );
  });
});
