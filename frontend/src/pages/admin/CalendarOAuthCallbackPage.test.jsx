/** The page Microsoft returns to after Connect business account: it succeeds by leaving. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React, { StrictMode } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { postJSON } from '@/lib/api';
import { RETURN_ADDRESS } from '@/components/admin/calendar/outside/BusinessAccount';
import { rememberReturn } from '@/lib/signInReturn';
import CalendarOAuthCallbackPage, { stoppedWords } from './CalendarOAuthCallbackPage';

vi.mock('@/lib/api', () => ({ getJSON: vi.fn(), postJSON: vi.fn(), sendJSON: vi.fn() }));

const PATH = new URL(RETURN_ADDRESS).pathname;

function Landed() {
  const { pathname, search, hash, state } = useLocation();
  return (
    <>
      <p data-testid="where">{pathname + search + hash}</p>
      <p data-testid="problem">{state?.business?.problem || 'none'}</p>
    </>
  );
}
const CALENDARS = '/admin/calendar?tab=outside#business-account';
const SETUP = '/admin/integrations?tab=setup';
const come = async (search, home = CALENDARS) => {
  render(
    <StrictMode>
      <MemoryRouter initialEntries={[PATH + search]}>
        <Routes>
          <Route path={PATH} element={<CalendarOAuthCallbackPage />} />
          <Route path="/admin/calendar" element={<Landed />} />
          <Route path="/admin/integrations" element={<Landed />} />
        </Routes>
      </MemoryRouter>
    </StrictMode>
  );
  await waitFor(() => expect(screen.getByTestId('where')).toBeInTheDocument());
  expect(screen.getByTestId('where')).toHaveTextContent(home);
  return screen.getByTestId('problem').textContent;
};

beforeEach(() => {
  vi.resetAllMocks();
  postJSON.mockResolvedValue({ ok: true, bookings: {} });
});

describe('CalendarOAuthCallbackPage', () => {
  it('sits where the server sends the browser back to', () => {
    const app = readFileSync(join(process.cwd(), 'src', 'App.jsx'), 'utf8');
    expect(app).toContain(`path="${PATH.replace('/admin/', '')}"`);
  });

  it('hands the code and state over once, and goes back to the tab', async () => {
    expect(await come('?code=the-code&state=the-state&session_state=x')).toBe('none');
    expect(postJSON.mock.calls).toEqual([
      ['cms/work-bookings/finish', { state: 'the-state', code: 'the-code' }],
    ]);
  });

  it('goes back to Setup when the sign-in started there, whether it worked or not', async () => {
    rememberReturn(SETUP);
    expect(await come('?code=c&state=s', SETUP)).toBe('none');
    cleanup();
    postJSON.mockRejectedValue(new Error('This sign-in was already used.'));
    rememberReturn(SETUP);
    expect(await come('?code=c&state=s', SETUP)).toBe('This sign-in was already used.');
    cleanup();
    // It counts once: the next sign-in, from the Calendar, goes back to the Calendar.
    postJSON.mockResolvedValue({ ok: true });
    expect(await come('?code=c&state=s')).toBe('none');
  });

  it('takes the server’s reason back with it', async () => {
    postJSON.mockRejectedValue(new Error('This sign-in was already used.'));
    expect(await come('?code=c&state=s')).toBe('This sign-in was already used.');
  });

  it('asks the server nothing when Microsoft stopped the sign-in', async () => {
    const words = await come('?error=access_denied&error_description=AADSTS65004%3A+User+declined');
    expect(words).toMatch(/turned the sign-in down/);
    expect(postJSON).not.toHaveBeenCalled();
  });

  it('gives Microsoft’s number and never its sentence', () => {
    const words = stoppedWords('invalid_client', 'AADSTS650052: PRIVATE-WORDS for the org');
    expect(words).toContain('(AADSTS650052)');
    expect(words).not.toContain('PRIVATE-WORDS');
    expect(stoppedWords('server_error', null)).toMatch(/^Microsoft stopped the sign-in, so/);
    expect(stoppedWords('access_denied', null)).toMatch(/turned the sign-in down/);
  });
});
