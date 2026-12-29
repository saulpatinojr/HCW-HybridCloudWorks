/**
 * The three outcomes the guard used to collapse into one (#503).
 *
 * The owner opened /admin/integrations, was told "Access Denied —
 * spatino@hybridcloudworks.com is not authorized", and was offered "Bootstrap
 * My Admin Access". His `admins` record was fine; the token had expired.
 * Signing out and back in "fixed" a problem that was never authorization.
 *
 * So these tests are written against the distinction rather than the wording:
 * a rejected token must never produce a denial, and the bootstrap button must
 * appear only when the server says bootstrapping would actually succeed. They
 * drive the real `useAdminAuth` — mocking the hook would test the mock, and
 * the defect lived in the seam between the hook and this component.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

import AdminAuthGuard from './AdminAuthGuard';
import { clearAdminStatusCache } from '@/hooks/useAdminAuth';
import { useAdminRole } from '@/hooks/useAdminRole';

const authedFetch = vi.fn();
const postJSON = vi.fn();
const signIn = vi.fn();
const signOutUser = vi.fn();
const reauthenticateForApi = vi.fn();

let tellGate = () => {};
let currentUser = { uid: 'oid-1', email: 'spatino@hybridcloudworks.com', displayName: 'Owner' };

vi.mock('@/lib/api', () => ({
  authedFetch: (...args) => authedFetch(...args),
  postJSON: (...args) => postJSON(...args),
}));

vi.mock('@/lib/entraAuth', () => ({
  onAuthStateChanged: (callback) => {
    tellGate = callback;
    callback(currentUser);
    return () => {};
  },
  signIn: (...args) => signIn(...args),
  signOutUser: (...args) => signOutUser(...args),
  reauthenticateForApi: (...args) => reauthenticateForApi(...args),
}));

/** What `authedFetch` resolves with on a 2xx: a Response-ish with .json(). */
const answers = (body) => authedFetch.mockResolvedValue({ json: async () => body });

/**
 * What `authedFetch` throws on a non-2xx — an Error carrying the status and,
 * since #517, whatever the API said in `WWW-Authenticate`.
 */
const fails = (status, message, wwwAuthenticate = {}) =>
  authedFetch.mockImplementation(async () => {
    const err = new Error(message);
    err.status = status;
    err.wwwAuthenticate = wwwAuthenticate;
    throw err;
  });

const Portal = () => <div>Admin portal</div>;
const renderGuard = () =>
  render(
    <MemoryRouter>
      <AdminAuthGuard>
        <Portal />
      </AdminAuthGuard>
    </MemoryRouter>
  );

beforeEach(() => {
  vi.clearAllMocks();
  clearAdminStatusCache();
  window.sessionStorage.clear();
  window.localStorage.clear();
  currentUser = { uid: 'oid-1', email: 'spatino@hybridcloudworks.com', displayName: 'Owner' };
  // The auto-recovery redirect never resolves in a browser — the page
  // navigates away. Resolving is close enough and keeps the test finite.
  reauthenticateForApi.mockResolvedValue(null);
});

afterEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
});

describe('a rejected or unobtainable token', () => {
  it('never renders Access Denied — it re-authenticates instead', async () => {
    fails(401, 'Authentication required');
    renderGuard();

    await waitFor(() => expect(reauthenticateForApi).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("This account can't open Admin")).toBeNull();
    expect(screen.queryByRole('button', { name: /give me admin access/i })).toBeNull();
  });

  it('re-authenticates at most once per tab, then says so honestly', async () => {
    // The state after the redirect has already come back and the token is
    // still rejected — a misconfigured audience, not an expired session. The
    // second attempt would be an infinite redirect loop.
    window.sessionStorage.setItem('hcw.admin.session-recovery-attempted', '1');
    fails(401, 'Authentication required');
    renderGuard();

    expect(await screen.findByText('Your access was not checked')).toBeTruthy();
    expect(reauthenticateForApi).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /sign in again/i })).toBeTruthy();
    expect(screen.queryByText("This account can't open Admin")).toBeNull();
    expect(screen.queryByRole('button', { name: /give me admin access/i })).toBeNull();
  });

  it('a token that could not be acquired at all is unknown, not denied', async () => {
    window.sessionStorage.setItem('hcw.admin.session-recovery-attempted', '1');
    authedFetch.mockImplementation(async () => {
      const err = new Error('Not authenticated. Please sign in.');
      err.authRecovery = 'reauthenticate';
      throw err;
    });
    renderGuard();

    expect(await screen.findByText('Your access was not checked')).toBeTruthy();
    expect(screen.queryByText("This account can't open Admin")).toBeNull();
  });
});

describe('a 401 that says why (#517)', () => {
  // The distinction the whole of #517 exists to make. `insufficient_scope`
  // means the token verified and lacks a permission, so re-acquiring it returns
  // the same token and the same refusal. Redirecting would be a wasted round
  // trip that teaches the operator nothing.
  it('does not re-authenticate on insufficient_scope — the same token would come back', async () => {
    fails(401, 'Authentication required', {
      error: 'insufficient_scope',
      error_description: 'The access token is missing the access_as_admin scope.',
    });
    renderGuard();

    expect(await screen.findByText('Admin needs a settings change')).toBeTruthy();
    expect(reauthenticateForApi).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /sign in again/i })).toBeNull();
    expect(screen.queryByText("This account can't open Admin")).toBeNull();
  });

  // A retry cannot help either: the same token comes back with the same
  // refusal, so the card offers no button at all (#517), only sign out.
  it('offers no retry button either: the same token would be refused again', async () => {
    fails(401, 'Authentication required', { error: 'insufficient_scope' });
    renderGuard();

    await screen.findByText('Admin needs a settings change');
    expect(screen.queryByRole('button', { name: /try again/i })).toBeNull();
    expect(screen.getByRole('button', { name: /sign out/i })).toBeTruthy();
  });

  it('shows what the API said, because someone has to go and change it', async () => {
    fails(401, 'Authentication required', {
      error: 'insufficient_scope',
      error_description: 'The access token is missing the access_as_admin scope.',
    });
    renderGuard();

    expect(await screen.findByText(/missing the access_as_admin scope/i)).toBeTruthy();
  });

  // A configuration failure must not burn the one automatic recovery either —
  // it is not a session problem, so the flag stays clean for a later expiry.
  it('leaves the once-per-tab recovery unspent', async () => {
    fails(401, 'Authentication required', { error: 'insufficient_scope' });
    renderGuard();

    await screen.findByText('Admin needs a settings change');
    expect(window.sessionStorage.getItem('hcw.admin.session-recovery-attempted')).toBeNull();
  });

  it('still re-authenticates on invalid_token, which signing in does fix', async () => {
    fails(401, 'Authentication required', {
      error: 'invalid_token',
      error_description: 'jwt expired',
    });
    renderGuard();

    await waitFor(() => expect(reauthenticateForApi).toHaveBeenCalledTimes(1));
  });

  // An older API, or a proxy that strips the header, must behave exactly as it
  // did before #517 rather than falling into the new branch.
  it('treats a 401 with no challenge as a session problem, as before', async () => {
    fails(401, 'Authentication required');
    renderGuard();

    await waitFor(() => expect(reauthenticateForApi).toHaveBeenCalledTimes(1));
  });
});

describe('a check that could not run for any other reason', () => {
  it('offers a retry and never redirects — a 500 is not an expired session', async () => {
    fails(500, 'Failed to get admin status');
    renderGuard();

    expect(await screen.findByText('Your access was not checked')).toBeTruthy();
    expect(reauthenticateForApi).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /try again/i })).toBeTruthy();
    expect(screen.queryByText("This account can't open Admin")).toBeNull();
  });

  it('does not cache the failure, so the retry actually re-asks', async () => {
    fails(503, 'Service unavailable');
    renderGuard();
    await screen.findByText('Your access was not checked');
    const callsAfterFirstCheck = authedFetch.mock.calls.length;

    answers({ isAdmin: true, role: 'super_admin', permissions: ['manage:admins'] });
    screen.getByRole('button', { name: /try again/i }).click();

    expect(await screen.findByText('Admin portal')).toBeTruthy();
    expect(authedFetch.mock.calls.length).toBeGreaterThan(callsAfterFirstCheck);
  });
});

describe('an answer from the registry', () => {
  it('renders the portal for an admin', async () => {
    answers({ isAdmin: true, role: 'super_admin', permissions: ['manage:admins'] });
    renderGuard();

    expect(await screen.findByText('Admin portal')).toBeTruthy();
    expect(reauthenticateForApi).not.toHaveBeenCalled();
  });

  it('hands the verified role down to the portal, so the menu and the gates read it (AP-F4)', async () => {
    answers({ isAdmin: true, role: 'editor', permissions: [] });
    /** Prints the context's role, so the case reads what the guard handed down rather than what it fetched. */
    const RoleReader = () => <div>Role: {useAdminRole() ?? 'none'}</div>;
    render(
      <AdminAuthGuard>
        <RoleReader />
      </AdminAuthGuard>
    );

    expect(await screen.findByText('Role: editor')).toBeTruthy();
  });

  it('denies a genuine non-admin, and offers no bootstrap when the server says it would fail', async () => {
    answers({ isAdmin: false, uid: 'oid-1', email: 'someone@example.com', canBootstrap: false });
    renderGuard();

    expect(await screen.findByText("This account can't open Admin")).toBeTruthy();
    expect(screen.queryByRole('button', { name: /give me admin access/i })).toBeNull();
    expect(screen.getByRole('button', { name: /sign out/i })).toBeTruthy();
  });

  it('offers bootstrap only when the server says it would succeed', async () => {
    answers({ isAdmin: false, uid: 'oid-1', email: 'first@example.com', canBootstrap: true });
    renderGuard();

    expect(await screen.findByText("This account can't open Admin")).toBeTruthy();
    expect(screen.getByRole('button', { name: /give me admin access/i })).toBeTruthy();
  });

  it('says a refused bootstrap as an alert in the bad colour (#2029)', async () => {
    // Fails if: the message goes back to one grey line for both outcomes.
    answers({ isAdmin: false, uid: 'oid-1', email: 'first@example.com', canBootstrap: true });
    postJSON.mockRejectedValue(new Error('Admins already exist.'));
    renderGuard();

    fireEvent.click(await screen.findByRole('button', { name: /give me admin access/i }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Admins already exist.');
    expect(alert).toHaveClass('text-bad');
    expect(alert).not.toHaveClass('text-muted-foreground');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('says a granted bootstrap as a status line in the ok colour (#2029)', async () => {
    answers({ isAdmin: false, uid: 'oid-1', email: 'first@example.com', canBootstrap: true });
    postJSON.mockResolvedValue({ initialBootstrap: true });
    // The guard reloads the page 600 ms after a success; this test ends first.
    vi.useFakeTimers({ toFake: ['setTimeout'], shouldAdvanceTime: true });
    try {
      renderGuard();
      fireEvent.click(await screen.findByRole('button', { name: /give me admin access/i }));
      const status = await screen.findByRole('status');
      expect(status).toHaveTextContent('You are the first admin');
      expect(status).toHaveClass('text-ok');
      expect(screen.queryByRole('alert')).toBeNull();
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it('re-arms the one automatic recovery, so the next expiry is handled quietly too', async () => {
    window.sessionStorage.setItem('hcw.admin.session-recovery-attempted', '1');
    answers({ isAdmin: true, role: 'editor', permissions: [] });
    renderGuard();

    await screen.findByText('Admin portal');
    expect(window.sessionStorage.getItem('hcw.admin.session-recovery-attempted')).toBeNull();
  });
});

describe('no session at all', () => {
  it('asks the visitor to sign in rather than telling them they are unauthorized', async () => {
    currentUser = null;
    renderGuard();

    expect(await screen.findByText('Sign in to Admin')).toBeTruthy();
    expect(screen.queryByText("This account can't open Admin")).toBeNull();
    expect(authedFetch).not.toHaveBeenCalled();
  });

  it('says a failed sign-in in words a screen reader hears, in the red that can be read (#1968)', async () => {
    // Fails if: the message goes back to a plain paragraph, which a screen
    // reader does not announce when it appears, or to the destructive colour,
    // which on this card (drawn before the admin colours are on) is the
    // public site's red: 1.9 to 1 in the dark theme.
    currentUser = null;
    signIn.mockRejectedValue(new Error('The sign-in window was closed.'));
    renderGuard();

    fireEvent.click(await screen.findByRole('button', { name: 'Sign in with Microsoft' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The sign-in window was closed.');
    expect(alert).toHaveClass('text-bad');
    expect(alert).not.toHaveClass('text-destructive');
  });
});

describe('a sign-in this browser had and lost (owner request 2026-12-24)', () => {
  const SIGNED_IN_HERE = 'hcw.admin.signed-in-on-this-browser';
  const TRIED = 'hcw.admin.own-sign-in-tried';

  it('remembers that someone signed in, without keeping who', async () => {
    answers({ isAdmin: true, role: 'super_admin', permissions: [] });
    renderGuard();

    expect(await screen.findByText('Admin portal')).toBeTruthy();
    // The note is written in an effect, which can run after the text is on
    // the page, so wait for it instead of reading at once.
    await waitFor(() => expect({ ...window.localStorage }).toEqual({ [SIGNED_IN_HERE]: '1' }));
  });

  it('signs in again by itself, with no card to click and no account chooser', async () => {
    // Fails if: the owner is shown "Admin Access Required" after closing the
    // browser, which is what they asked not to see.
    currentUser = null;
    window.localStorage.setItem(SIGNED_IN_HERE, '1');
    // The note that this tab tried must be written before the page leaves:
    // without it the page would go to Microsoft and back for ever.
    const triedWhenStarted = [];
    signIn.mockReset();
    signIn.mockImplementation(async () => {
      triedWhenStarted.push(window.sessionStorage.getItem(TRIED));
      return null;
    });
    renderGuard();

    await waitFor(() => expect(signIn).toHaveBeenCalledTimes(1));
    expect(triedWhenStarted).toEqual(['1']);
    expect(signIn.mock.calls[0][0]).toBeUndefined();
    expect(screen.queryByText('Sign in to Admin')).toBeNull();
    expect(screen.getByText('Signing you in')).toBeTruthy();
  });

  it('tries once a tab: a sign-in that came back with nobody shows the card', async () => {
    // Fails if: the page goes to Microsoft and back for ever.
    currentUser = null;
    window.localStorage.setItem(SIGNED_IN_HERE, '1');
    window.sessionStorage.setItem(TRIED, '1');
    renderGuard();

    expect(await screen.findByText('Sign in to Admin')).toBeTruthy();
    expect(signIn).not.toHaveBeenCalled();
  });

  it('shows the card, with the reason, when the sign-in could not start', async () => {
    currentUser = null;
    window.localStorage.setItem(SIGNED_IN_HERE, '1');
    signIn.mockReset();
    signIn.mockRejectedValue(new Error('The sign-in could not start.'));
    renderGuard();

    expect(await screen.findByRole('alert')).toHaveTextContent('The sign-in could not start.');
    expect(screen.getByRole('button', { name: 'Sign in with Microsoft' })).toBeTruthy();
    expect(signIn).toHaveBeenCalledTimes(1);
  });

  it('does not sign a first-time visitor in by itself', async () => {
    currentUser = null;
    renderGuard();

    expect(await screen.findByText('Sign in to Admin')).toBeTruthy();
    expect(signIn).not.toHaveBeenCalled();
  });

  it('shows the card after a sign-out on purpose in this tab, and does not sign in again', async () => {
    // Fails if: pressing Sign out sends the page straight back to Microsoft.
    answers({ isAdmin: true, role: 'super_admin', permissions: [] });
    renderGuard();
    expect(await screen.findByText('Admin portal')).toBeTruthy();
    // The note is written in an effect, after the page is drawn. Signing out
    // before it lands would leave the note behind, and the gate would read it
    // as a sign-in that was lost.
    await waitFor(() => expect(window.localStorage.getItem(SIGNED_IN_HERE)).toBe('1'));

    // What signOutUser does, on the gate as it stands: forget the note, then
    // report nobody.
    const { forgetSignedIn } = await import('@/lib/signInMemory');
    act(() => {
      forgetSignedIn();
      tellGate(null);
    });

    expect(await screen.findByText('Sign in to Admin')).toBeTruthy();
    expect(signIn).not.toHaveBeenCalled();
  });

  it('signs this tab out when another tab signs out', async () => {
    answers({ isAdmin: true, role: 'super_admin', permissions: [] });
    signOutUser.mockResolvedValue(undefined);
    renderGuard();
    expect(await screen.findByText('Admin portal')).toBeTruthy();

    // Another tab's change to something else is not a sign-out.
    const elsewhere = (key) =>
      window.dispatchEvent(
        new StorageEvent('storage', { key, newValue: null, storageArea: window.localStorage })
      );
    elsewhere('theme');
    expect(signOutUser).not.toHaveBeenCalled();

    // The other tab removed the note before the browser told this one.
    // Said again until it is heard: the guard starts listening just after it draws.
    window.localStorage.removeItem(SIGNED_IN_HERE);
    await waitFor(() => {
      elsewhere(SIGNED_IN_HERE);
      expect(signOutUser).toHaveBeenCalledTimes(1);
    });
  });
});

describe('which account signs in', () => {
  it('signs in with the session Microsoft already has, and asks for the chooser only on request', async () => {
    currentUser = null;
    signIn.mockReset();
    signIn.mockResolvedValue(null);
    renderGuard();

    fireEvent.click(await screen.findByRole('button', { name: 'Sign in with Microsoft' }));
    await waitFor(() => expect(signIn).toHaveBeenCalledTimes(1));
    expect(signIn.mock.calls[0][0]).toBeUndefined();

    fireEvent.click(screen.getByRole('button', { name: 'Use another account' }));
    await waitFor(() => expect(signIn).toHaveBeenCalledTimes(2));
    expect(signIn).toHaveBeenLastCalledWith({ chooseAccount: true });
  });
});

describe('while the check runs (AP-F12, #936)', () => {
  it('shows a loading state with a status role and a label, not a bare ring', async () => {
    authedFetch.mockImplementation(() => new Promise(() => {}));
    renderGuard();

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('Checking your access');
    expect(screen.queryByText('Admin portal')).toBeNull();
    expect(screen.queryByText("This account can't open Admin")).toBeNull();
  });
});

describe('the look of the portal', () => {
  it('is on for the sign-in page and the portal alike, and goes when they do', async () => {
    currentUser = null;
    const { unmount } = renderGuard();
    expect(await screen.findByText('Sign in to Admin')).toBeTruthy();
    expect(document.documentElement).toHaveAttribute('data-admin');
    unmount();
    expect(document.documentElement).not.toHaveAttribute('data-admin');
  });
});
