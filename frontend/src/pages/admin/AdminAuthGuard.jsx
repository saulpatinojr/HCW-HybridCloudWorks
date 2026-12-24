/**
 * AdminAuthGuard — Entra ID (MSAL) edition.
 *
 * The previous auth implementation carried ~200 lines of Google-popup fallback logic and
 * a hand-rolled phone-MFA + reCAPTCHA flow. None of that has an equivalent
 * here on purpose: MSAL owns popup-vs-redirect recovery, and MFA is enforced by
 * the tenant rather than by this app.
 *
 * MFA IS SECURITY DEFAULTS, NOT CONDITIONAL ACCESS. Verified against the
 * tenant on 2026-09-12: security defaults are enabled in tenant properties, and
 * Conditional Access is unavailable because the tenant is not licensed for it
 * (Entra ID P1). This comment used to say Conditional Access, which was wrong
 * and would have sent anyone looking for a policy to an empty blade.
 *
 * The difference matters in one direction: security defaults cannot be scoped
 * or excepted, and Entra DISABLES them automatically the moment any Conditional
 * Access policy is created. So the day this tenant is licensed and someone
 * writes their first policy, MFA silently stops being enforced everywhere it
 * was — unless that policy covers it. Either way the SPA never sees a second
 * factor; it is enforced inside the Microsoft sign-in.
 *
 * THREE OUTCOMES, THREE SCREENS (#503). `useAdminAuth` reports `authorized`,
 * `unauthorized` or `unknown`, and only the middle one is a refusal. An
 * expired token, a rejected token or an unreachable API is `unknown` — a check
 * that could not run — and rendering that as "Access Denied … not authorized"
 * told the owner, whose `admins` record was fine, that he had lost access and
 * offered to re-provision him. Keep the three apart.
 *
 * The bootstrap path is unchanged in spirit but no longer guessed at: the
 * server's three-way gate (allowlist / super_admin / locked) is reported as
 * `canBootstrap` on the status answer, so the button appears only when
 * pressing it could succeed, and never for an account that already has a row
 * in `admins`.
 */
import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { ShieldAlert, ShieldQuestion, LogIn, RefreshCw } from 'lucide-react';
import { useAdminAuth, ACCESS_STATE, UNKNOWN_REASON } from '@/hooks/useAdminAuth';
import { AdminRoleProvider } from '@/hooks/useAdminRole';
import { BrainAccessProvider } from '@/hooks/useBrainAccess';
import { postJSON } from '@/lib/api';
import { signIn, signOutUser, reauthenticateForApi } from '@/lib/entraAuth';
import {
  isSignedInHere,
  noteOwnSignInTried,
  onSignedOutInAnotherTab,
  ownSignInWasTried,
  rememberSignedIn,
  watchSignedInHere,
} from '@/lib/signInMemory';
import { LogoMark } from '@/components/admin/shared/OrganisationLogo';

/** The gate in front of every /admin page: the portal renders only for an admin the registry verified, that admin's role goes down with it, and each other outcome shows as its own. */
// Signed in, but the check could not run. NOT a denial, and deliberately
// says nothing about whether this account is an admin — because nobody
// knows. The hook has already spent its one automatic re-authentication by
// the time this renders, so the recovery here is a button. Its own component
// so the guard above stays readable (qlty complexity finding, #1527).
function AccessUnknownCard({ unknownReason, onReauthenticate, onRecheck, onSignOut, message }) {
  const isSession = unknownReason === UNKNOWN_REASON.SESSION;
  // A configuration problem is the one `unknown` that a retry cannot help:
  // the token verified and was refused for what it lacks, so re-acquiring it
  // returns the same token and the same refusal (#517). Offering a button
  // that cannot work is worse than offering none.
  const isConfiguration = unknownReason === UNKNOWN_REASON.CONFIGURATION;

  // The three texts and the one button, chosen once here instead of in a
  // nested ternary inside the markup (qlty complexity finding, #1527).
  const title = isConfiguration ? 'Admin access is misconfigured' : 'Could not verify your access';
  let description =
    'The admin service did not answer, so your access could not be checked. This is not a refusal.';
  if (isConfiguration) {
    description =
      'Your sign-in worked. The API refused the token for what it is missing, so signing in again would produce the same result — this needs a configuration change, not another attempt.';
  } else if (isSession) {
    description = 'Your sign-in needs renewing before we can check your admin access.';
  }

  // A configuration problem gets no button at all (see above). No busy
  // state on the retry button: the spinner branch above catches
  // `adminStatusLoading` first, so this whole card is replaced by the
  // spinner for the duration of the retry. A "Checking..." label here
  // would never render.
  let actionButton = null;
  if (isSession) {
    actionButton = (
      <Button onClick={onReauthenticate} className="gap-2">
        <LogIn className="h-4 w-4" />
        Sign in again
      </Button>
    );
  } else if (!isConfiguration) {
    actionButton = (
      <Button onClick={onRecheck} className="gap-2">
        <RefreshCw className="h-4 w-4" />
        Try again
      </Button>
    );
  }
  return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <ShieldQuestion className="h-12 w-12 mx-auto text-muted-foreground mb-2" />
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="flex items-center justify-center">
          <div className="flex flex-col items-center gap-3">
            {actionButton}
            <Button variant="outline" onClick={onSignOut}>
              Sign out
            </Button>
            {message && <p className="text-xs text-muted-foreground">{message}</p>}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

/** The card a signed-out visitor sees, or the spinner while the gate signs in by itself. */
function SignedOutView({ signingInByItself, error, onSignIn, onChooseAccount }) {
  if (signingInByItself) {
    return <Spinner size="lg" label="Signing you in" className="min-h-[60vh]" />;
  }
  return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <ShieldAlert className="h-12 w-12 mx-auto text-muted-foreground mb-2" />
          <CardTitle>Admin Access Required</CardTitle>
          <CardDescription>Sign in with your Microsoft account to access the CMS.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col items-center gap-4">
          <Button onClick={onSignIn} className="gap-2">
            <LogoMark name="microsoft" className="h-4 w-4" />
            Sign in with Microsoft
          </Button>
          {/* Sign-in reuses the Microsoft session the browser already has,
              so this is the way to sign in as someone else. */}
          <Button variant="link" size="sm" onClick={onChooseAccount}>
            Use another account
          </Button>
          {/* The bad status colour, not the destructive one: this card is drawn
              before the admin shell turns the admin palette on, so destructive
              is still the public site's dark red, 1.9 to 1 on the dark card
              (#1968). The bad colour is set for the whole page in both themes.
              An alert, so a screen reader says the message when it appears:
              the colour is not the only thing that tells a failed sign-in. */}
          {error && (
            <p role="alert" className="text-sm text-bad">
              {error}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * The sign-in the browser keeps (owner request 2026-12-24; signInMemory.js).
 * Answers whether the gate is signing in by itself right now.
 */
function useOwnSignIn({ authReady, signedIn, setError }) {
  // A sign-in this browser had and lost (it was closed, or its storage was
  // cleared) is started again without a click, once a tab (owner request
  // 2026-12-24; signInMemory.js). A sign-out on purpose, here or in another
  // tab, forgets the note, so the card is shown. A sign-in that could not
  // start shows the card too, and leaves the note as it is. Whether this tab already tried is read once, when the gate is
  // first drawn, so the spinner stays up while the page leaves.
  const signedInHere = useSyncExternalStore(watchSignedInHere, isSignedInHere, () => false);
  const [triedBefore] = useState(ownSignInWasTried);
  const [ownSignInFailed, setOwnSignInFailed] = useState(false);
  const signedOut = authReady && !signedIn;
  const mayTry = signedInHere && !triedBefore && !ownSignInFailed;
  const signingInByItself = signedOut && mayTry;
  useEffect(() => {
    if (authReady && signedIn) rememberSignedIn();
  }, [authReady, signedIn]);
  useEffect(() => {
    // Asked again here, not only when the gate was drawn: the effect can run
    // twice for one page, and the sign-in must start once.
    if (!signingInByItself || ownSignInWasTried()) return;
    noteOwnSignInTried();
    // The page leaves for Microsoft. If it could not, the card is shown with
    // the reason, and its button still works.
    signIn().catch((err) => {
      setError(err?.message || 'Unable to sign in.');
      setOwnSignInFailed(true);
    });
  }, [signingInByItself, setError]);

  // A sign-out in another tab signs this one out too: the tabs share one
  // sign-in, so they share its end.
  useEffect(() => {
    if (!signedIn) return undefined;
    return onSignedOutInAnotherTab(() => {
      signOutUser().catch((err) => console.error('Sign out failed:', err));
    });
  }, [signedIn]);

  return signingInByItself;
}

export default function AdminAuthGuard({ children }) {
  const {
    authReady,
    isAdmin,
    isLoading: adminStatusLoading,
    user,
    adminStatus,
    accessState,
    unknownReason,
    error: accessError,
    recheck,
  } = useAdminAuth();
  const [error, setError] = useState(null);
  const [bootstrapLoading, setBootstrapLoading] = useState(false);
  const [bootstrapMessage, setBootstrapMessage] = useState('');
  // Once the server rejects a bootstrap attempt (admins already exist / not
  // on the allowlist), hide the button — it cannot succeed for this user.
  const [bootstrapDenied, setBootstrapDenied] = useState(false);

  // The page navigates to Microsoft and back. `chooseAccount` asks for the
  // account chooser; without it Microsoft uses the session it already has.
  const startSignIn = async (options) => {
    try {
      setError(null);
      await signIn(options);
    } catch (err) {
      setError(err?.message || 'Unable to sign in.');
    }
  };
  const handleSignIn = () => startSignIn();

  const signingInByItself = useOwnSignIn({ authReady, signedIn: Boolean(user), setError });

  const handleChooseAccount = () => startSignIn({ chooseAccount: true });

  const handleReauthenticate = async () => {
    try {
      setError(null);
      await reauthenticateForApi(); // redirect; the page navigates away
    } catch (err) {
      setError(err?.message || 'Unable to renew your session.');
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutUser();
    } catch (err) {
      console.error('Sign out failed:', err);
    }
  };

  const handleBootstrapSelf = async () => {
    setBootstrapLoading(true);
    setError(null);
    setBootstrapMessage('');
    try {
      const result = await postJSON('bootstrapCurrentUserAdmin', { role: 'super_admin' });
      setBootstrapMessage(
        result?.initialBootstrap
          ? 'Initial admin bootstrap completed. Refreshing session...'
          : 'Role updated successfully. Refreshing session...'
      );
      // The backend cleared its role cache; a reload re-runs the status check.
      setTimeout(() => {
        window.location.reload();
      }, 600);
    } catch (err) {
      setBootstrapDenied(true);
      setBootstrapMessage(err.message || 'Unable to bootstrap admin access.');
    } finally {
      setBootstrapLoading(false);
    }
  };

  // A status role and a label (AP-F12, #936): the bare ring this was left a
  // screen reader on an empty page with nothing to announce.
  if (!authReady || (user && adminStatusLoading)) {
    return <Spinner size="lg" label="Checking your access" className="min-h-[60vh]" />;
  }

  // Not signed in
  if (!user) {
    return (
      <SignedOutView
        signingInByItself={signingInByItself}
        error={error}
        onSignIn={handleSignIn}
        onChooseAccount={handleChooseAccount}
      />
    );
  }

  if (accessState === ACCESS_STATE.UNKNOWN) {
    return (
      <AccessUnknownCard
        unknownReason={unknownReason}
        onReauthenticate={handleReauthenticate}
        onRecheck={recheck}
        onSignOut={handleSignOut}
        message={error || accessError}
      />
    );
  }

  // Signed in, checked, and genuinely not an admin.
  if (!isAdmin) {
    // Only the server knows whether bootstrapping would work, and it says so
    // on the status answer. Guessing "offer it and let the POST decide" is
    // what put the button in front of an owner who already held the record.
    const canBootstrap = adminStatus?.canBootstrap === true && !bootstrapDenied;
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Card className="w-full max-w-md">
          <CardHeader className="text-center">
            <ShieldAlert className="h-12 w-12 mx-auto text-bad mb-2" />
            <CardTitle>Access Denied</CardTitle>
            <CardDescription>
              {user.email} is not authorized. Contact the site admin.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex items-center justify-center">
            <div className="flex flex-col items-center gap-3">
              {canBootstrap && (
                <Button
                  variant="secondary"
                  onClick={handleBootstrapSelf}
                  disabled={bootstrapLoading}
                >
                  {bootstrapLoading ? 'Provisioning admin access...' : 'Bootstrap My Admin Access'}
                </Button>
              )}
              <Button variant="outline" onClick={handleSignOut}>
                Sign out
              </Button>
              {/* A refused attempt is the bad colour and an alert; a granted one
                  is the ok colour and a status line, so a screen reader says
                  either when it appears (#2029). Both colours are set for the
                  whole page, so they read before the admin palette is on. */}
              {bootstrapMessage &&
                (bootstrapDenied ? (
                  <p role="alert" className="text-xs text-bad">
                    {bootstrapMessage}
                  </p>
                ) : (
                  <p role="status" className="text-xs text-ok">
                    {bootstrapMessage}
                  </p>
                ))}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Authorized admin. The role the registry answered with goes down with the
  // portal (AP-F4, #928): the menu, the Explore card and every RoleGate read
  // this one verified value rather than mounting their own status check.
  // `adminStatus` is set here by construction: `isAdmin` is its own field.
  return (
    <AdminRoleProvider value={adminStatus.role}>
      <BrainAccessProvider key={user.uid} accountLabel={user.email}>
        {children}
      </BrainAccessProvider>
    </AdminRoleProvider>
  );
}
