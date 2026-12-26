/**
 * The Learning voices picker (ADR 0055). What must hold: nothing chosen says
 * the podcast voices are used (or that a run is refused when there are none);
 * a save sends the two hosts, and the narrator only when one was chosen;
 * equal hosts cannot be saved; and a server without the setting leaves a
 * sentence and no form.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const getJSON = vi.fn();
const sendJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
  postJSON: vi.fn(),
  authedFetch: vi.fn(),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

const { default: LearningVoices } = await import('./LearningVoices');
const { settingRoute, useSetting } = await import('./settingShared');

const ROUTE = settingRoute('learning-voices');
const ONE = 'ExampleVoice00000001';
const TWO = 'ExampleVoice00000002';
const THREE = 'ExampleVoice00000003';
const voice = (voiceId, name) => ({ voiceId, name, labels: {}, usable: true, hasPreview: true });
const LIST = { voices: [voice(ONE, 'Ann'), voice(TWO, 'Bea'), voice(THREE, 'Cy')] };
const PODCAST = { Maya: ONE, Elena: TWO };
const UNSET = { value: { Maya: '', Elena: '', Narrator: '' }, exists: false, stored: null };

function Harness({ podcast }) {
  const setting = useSetting('learning-voices', true);
  return <LearningVoices setting={setting} podcastVoices={podcast} voiceList={{ list: LIST }} />;
}

const choose = (label, value) =>
  fireEvent.change(screen.getByRole('combobox', { name: label }), { target: { value } });
const save = () => screen.getByRole('button', { name: 'Save' });

beforeEach(() => {
  getJSON.mockReset().mockResolvedValue(UNSET);
  sendJSON.mockReset().mockImplementation(async (_route, _method, value) => ({
    value,
    exists: true,
    stored: 'valid',
  }));
});

describe('LearningVoices', () => {
  it('says the podcast voices are used while nothing is chosen, and can copy them', async () => {
    render(<Harness podcast={PODCAST} />);
    expect(await screen.findByText(/Learning is read in the podcast voices/)).toBeInTheDocument();
    expect(save()).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Copy podcast voices' }));
    expect(screen.getByRole('combobox', { name: 'Maya in Learning' })).toHaveValue(ONE);
    expect(save()).toBeEnabled();
  });

  it('says a run is refused when no voices are saved anywhere', async () => {
    render(<Harness podcast={null} />);
    expect(await screen.findByText(/a Learning run is refused/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy podcast voices' })).not.toBeInTheDocument();
  });

  it('saves the two hosts, and the narrator only when one was chosen', async () => {
    render(<Harness podcast={PODCAST} />);
    await screen.findByRole('combobox', { name: 'Maya in Learning' });
    choose('Maya in Learning', TWO);
    choose('Elena in Learning', THREE);
    fireEvent.click(save());
    await waitFor(() =>
      expect(sendJSON).toHaveBeenCalledWith(ROUTE, 'PUT', { Maya: TWO, Elena: THREE })
    );
    await waitFor(() => expect(save()).toBeEnabled());
    choose('Narrator (optional)', ONE);
    fireEvent.click(save());
    await waitFor(() =>
      expect(sendJSON).toHaveBeenLastCalledWith(ROUTE, 'PUT', {
        Maya: TWO,
        Elena: THREE,
        Narrator: ONE,
      })
    );
  });

  it('goes back to the podcast voices with one press, offered only while voices are saved', async () => {
    getJSON.mockResolvedValue({
      value: { Maya: TWO, Elena: THREE },
      exists: true,
      stored: 'valid',
    });
    render(<Harness podcast={PODCAST} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Use the podcast voices' }));
    await waitFor(() =>
      expect(sendJSON.mock.calls).toEqual([[ROUTE, 'PUT', { Maya: '', Elena: '' }]])
    );
    expect(await screen.findByText(/Learning is read in the podcast voices/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Use the podcast voices' })).toBeNull();
  });

  it('keeps the saved voices when a server from before this refuses to clear them', async () => {
    getJSON.mockResolvedValue({
      value: { Maya: TWO, Elena: THREE },
      exists: true,
      stored: 'valid',
    });
    sendJSON.mockRejectedValue(
      Object.assign(new Error('Maya needs a voice: choose one for each host'), { status: 400 })
    );
    render(<Harness podcast={PODCAST} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Use the podcast voices' }));
    await waitFor(() => expect(sendJSON).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('button', { name: 'Use the podcast voices' })).toBeEnabled();
    expect(screen.getByRole('combobox', { name: 'Maya in Learning' })).toHaveValue(TWO);
  });

  it('does not offer the podcast voices when none are saved', async () => {
    getJSON.mockResolvedValue({
      value: { Maya: TWO, Elena: THREE },
      exists: true,
      stored: 'valid',
    });
    render(<Harness podcast={null} />);
    await screen.findByRole('combobox', { name: 'Maya in Learning' });
    expect(screen.queryByRole('button', { name: 'Use the podcast voices' })).toBeNull();
  });

  it('will not save one voice for both hosts', async () => {
    render(<Harness podcast={PODCAST} />);
    await screen.findByRole('combobox', { name: 'Maya in Learning' });
    choose('Maya in Learning', ONE);
    choose('Elena in Learning', ONE);
    expect(screen.getByText(/need different voices/)).toBeInTheDocument();
    expect(save()).toBeDisabled();
  });

  it('says the server update is needed when the setting is not known, with no form', async () => {
    getJSON.mockRejectedValue(
      Object.assign(new Error('Unknown platform setting'), { status: 404 })
    );
    render(<Harness podcast={PODCAST} />);
    expect(await screen.findByText(/once the server update is in/)).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows any other failure with a retry', async () => {
    getJSON.mockRejectedValueOnce(Object.assign(new Error('HTTP 500'), { status: 500 }));
    render(<Harness podcast={PODCAST} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Learning voices: HTTP 500');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('combobox', { name: 'Maya in Learning' })).toBeInTheDocument();
  });
});
