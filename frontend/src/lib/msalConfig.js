import { LogLevel } from '@azure/msal-browser';
// One string, one module, imported by both sides — see authRoutes.js for why it
// cannot live here (#520).
import { AUTH_REDIRECT_PATH } from '@/lib/authRoutes';

/**
 * MSAL configuration — values only, no instance and no window access at
 * module scope (the singleton lives in entraAuth.js so importing this file
 * stays safe in tests and SSR-ish tooling).
 *
 * Env (see Required-Inputs §4.2):
 *   VITE_ENTRA_CLIENT_ID  — the SPA app registration's client id
 *   VITE_ENTRA_TENANT_ID  — directory (tenant) id
 *   VITE_ENTRA_API_SCOPE  — the API scope to request for backend calls,
 *     e.g. "api://<api-app-id>/access_as_admin". This is what makes the
 *     token's audience match ENTRA_API_AUDIENCE on the Functions side —
 *     a Graph scope like User.Read produces a token the backend rejects.
 */

/**
 * The authority when the tenant is missing — a GUID that is never a real
 * tenant, so MSAL fails loudly at authority resolution (#516).
 *
 * This used to be `common`, which was worse than it looks. `common` was never a
 * path to backend access: the API pins one tenant by issuer, so nothing from
 * another directory could ever have been authorized. What it produced was a SPA
 * that accepted a sign-in from ANY tenant or a personal Microsoft account,
 * stored that identity in localStorage, rendered signed-in UI, and then 401'd on
 * every call — a confusing partial success in place of an unambiguous failure.
 *
 * A throw here would be the obvious alternative and is the wrong shape: this
 * module is imported at module scope by `entraAuth.js` and transitively by
 * several test files that do not mock it, and it would turn a build-time
 * configuration problem into a runtime crash on a path that already has a
 * working failure mode. `initializeAuth()` does not list the resulting error in
 * RECOVERABLE_INIT_ERRORS, so it rethrows, `onAuthStateChanged` reports null,
 * and the sign-in card renders. That is the honest outcome.
 *
 * `vite.config.js` refuses to build a DEPLOY bundle that would need this, so in
 * production it is unreachable by construction.
 */
const NO_TENANT_CONFIGURED = '00000000-0000-0000-0000-000000000000';

export const msalConfig = {
  auth: {
    clientId: import.meta.env.VITE_ENTRA_CLIENT_ID || '',
    authority: `https://login.microsoftonline.com/${
      import.meta.env.VITE_ENTRA_TENANT_ID || NO_TENANT_CONFIGURED
    }`,
    // A DEDICATED CALLBACK ROUTE, NOT THE BARE ORIGIN (#520).
    //
    // This was `window.location.origin`, which sent Entra's response to the
    // PUBLIC home page — a page that had never touched MSAL, because
    // AdminAuthGuard is lazy and mounted only under /admin. Nothing consumed
    // the authorization code, so `useAuthRedirectLanding` was mounted on every
    // route in the application to watch for a fragment that appears on one.
    //
    // `/auth/callback` is a page whose only job is to consume it. MSAL's
    // `navigateToLoginRequestUrl` defaults to true and returns the user to
    // wherever sign-in started, which is the mechanism the bare origin was
    // working around.
    //
    // THE PATH MUST BE A ROUTE THE ROUTER DECLARES AND A URI THE APP
    // REGISTRATION LISTS. The first is now structural — App.jsx imports the
    // same constant from authRoutes.js. The second is not checkable from here
    // at all, and breaks sign-in in production and nowhere else.
    redirectUri:
      typeof window !== 'undefined'
        ? `${window.location.origin}${AUTH_REDIRECT_PATH}`
        : AUTH_REDIRECT_PATH,
  },
  system: {
    /**
     * Production diagnostics, at Warning (#520).
     *
     * There were none at all. The three failures this codebase's comments are
     * built around — `endpoints_resolution_error`, `interaction_in_progress`,
     * `no_token_request_cache_error` — surface at Warning, so Error alone would
     * have shown nothing new on any of the days they cost. Volume at Warning on
     * an admin-only route is negligible.
     *
     * PII is dropped rather than trusted to a log level: `containsPii` is
     * MSAL's own flag on messages carrying a username or a token, and this
     * returns before any of them reach the console.
     */
    loggerOptions: {
      logLevel: import.meta.env.DEV ? LogLevel.Verbose : LogLevel.Warning,
      piiLoggingEnabled: false,
      loggerCallback: (level, message, containsPii) => {
        if (containsPii) return;
        if (level === LogLevel.Error) console.error('[msal]', message);
        else console.warn('[msal]', message);
      },
    },
  },
  cache: {
    // localStorage, by the owner's decision of 2026-12-24: the sign-in is
    // kept in the browser, not in one tab. A new tab is signed in, and so is
    // the admin after the browser is closed, the laptop is restarted or the
    // website is redeployed.
    //
    // HOW LONG IT LASTS IS MICROSOFT'S. The library keeps the sign-in readable
    // after the browser closes only when the person answered Yes to
    // Microsoft's "Stay signed in?"; otherwise it is locked with a key that
    // goes when the browser closes, and the admin's gate then signs in again
    // by itself (signInMemory.js). The key that renews a sign-in lasts 24
    // hours for a browser application and cannot be made longer; after that
    // the page goes to Microsoft and back by itself, with no prompt while
    // Microsoft still has its own session.
    // https://learn.microsoft.com/entra/msal/javascript/browser/caching
    // https://learn.microsoft.com/entra/identity-platform/refresh-tokens#token-lifetime
    //
    // WHAT THIS GIVES UP. From #935 (AP-F11) until this decision the value was
    // sessionStorage, so that a script injected into the page, or a
    // compromised dependency, could not read a token that outlived the tab.
    // In localStorage the tokens stay readable to any script on this origin
    // for as long as they live: an access token for about an hour, the
    // renewing key for at most 24 hours. The page's content security policy
    // (staticwebapp.config.json), which allows scripts from this site and two
    // named hosts and no inline script, is what stands in front of that.
    // Going back is this one line set to 'sessionStorage'.
    cacheLocation: 'localStorage',
    storeAuthStateInCookie: false,
  },
};

/** The scope the backend audience-checks. Empty until the env var is set. */
export const API_SCOPE = import.meta.env.VITE_ENTRA_API_SCOPE || '';

/**
 * Interactive sign-in request: identity claims + the API scope.
 *
 * No `prompt`, since the owner's decision of 2026-12-18: Microsoft signs the
 * person in with the session it already has and shows nothing, and asks for
 * a sign-in when it has none. With more than one session what it does is
 * Microsoft's to decide (it may pick one or ask); `chooseAccountRequest`
 * below is the one that always shows the chooser. This is also the request
 * the admin's gate sends when it signs in by itself (signInMemory.js).
 */
export const loginRequest = {
  scopes: ['openid', 'profile', 'email', ...(API_SCOPE ? [API_SCOPE] : [])],
};

/**
 * The same request with the account chooser, for "Use another account".
 *
 * Sign-out is local (entraAuth.js signOutUser calls clearCache): this
 * application's session ends, the identity provider's does not. So a plain
 * sign-in afterwards reuses the surviving Entra session, and this request is
 * the way to change account from the portal.
 */
export const chooseAccountRequest = { ...loginRequest, prompt: 'select_account' };

/** Silent token request for backend calls — the API scope only. */
export const apiTokenRequest = {
  scopes: API_SCOPE ? [API_SCOPE] : ['openid'],
};
