/**
 * One lab's page: its objectives, steps and resources, and its workspace in
 * a pane on the site (#751; the structure since ADR 0033 §4). Two addresses,
 * one page:
 *
 *   /:provider/education/labs/:labId   under the provider's Learn section,
 *                                      the canonical one (the lab's first
 *                                      provider when it is listed under two)
 *   /education/labs/:labId             from the cross-provider index, kept
 *                                      for links written before ADR 0033
 *
 * The provider comes from the route; "Back to labs" returns to the list the
 * visitor came from. The page body is the catalogue row (LabSteps, LabFacts,
 * LabArticles) around the pane, plus "How labs work" (HowLabsWork) and the
 * one-word workspace state (WorkspaceStatusBadge) from the same status read
 * that decides whether the pane opens, and at the end the lab host's
 * referral line (HostReferral, #666), which renders nothing until its link is
 * set on Admin → Labs → Settings. Stop and reset are the workspace's
 * own: the page says where they are and does not pretend to hold them.
 *
 * WHY A PANE. Owner decision 2026-09-28: the lab is reached only through
 * panes on the site (ADR 0032, amendment of that date). #750 enforces it on
 * the lab host: every name under lab.hybridcloudworks.com, Coder's included,
 * answers a top-level visit with a 302 to `/education/labs`, and only the
 * site may frame it. So the one way into a workspace is a frame on a site
 * page, and this is that page. The site's `frame-src` admits Coder's origin
 * and its workspace apps' wildcard and nothing else new (csp.test.js).
 *
 * WHAT THE PANE LOADS. The lab launcher on Coder's name (`labLauncherUrl`):
 * `https://coder.lab.hybridcloudworks.com/_hcw/lab/?lab=<id>`
 * (lab-host/coder/launcher/). Coder's dashboard opens code-server in a new
 * window or tab, which #750 turns into the labs page, so from the dashboard
 * the editor never opened in the pane. The launcher reads the learner's
 * workspace with their session, shows Coder's own create or start page in a
 * frame of its own when the learner has to confirm something, and when
 * code-server is healthy replaces itself with code-server's own name. Both
 * are Coder's names, so `frame-src`, the sandbox and `allow` below are
 * unchanged by it.
 *
 * WHAT THE PANE SAYS. The launcher posts its state to this page
 * (`{ type: 'hcw-lab', state }`), the one thing a cross-origin frame can
 * tell it. The page takes a message only from the launcher's origin, only
 * from this pane's own window, and only with a type and a state it knows
 * (`paneMessageState`). A message means the frame loaded, so it stops the
 * load watchdog; the state is shown on the toolbar; and `unavailable` shows
 * the page's own unavailable section.
 *
 * SIGN-IN RUNS IN A TAB OF ITS OWN, because GitHub refuses to be framed and
 * the site's `frame-src` does not admit it either. Worked out from Coder
 * v2.37.3's source and #750's exemption, step by step:
 *
 *   1. "Sign in with GitHub" is a link that opens a new tab at
 *      `coder.lab…/api/v2/users/oauth2/github/callback?redirect=%2F`
 *      (`coderSignInUrl`), and its click records which lab it came from
 *      (labSignIn.js). Not Coder's `/login` in the tab: #750 redirects a
 *      top-level `/login` to `/education/labs` before Coder sees it. The
 *      callback path is the one path #750 lets through at the top level, on
 *      Coder's own name only (10-coder.caddy.j2), and Coder serves the START
 *      of sign-in from it too: a request with no `code` gets Coder's
 *      `oauth_state` and `oauth_redirect` cookies and a 307 to GitHub's
 *      authorize page (coderd/httpmw/oauth2.go, ExtractOAuth2). That is the
 *      URL Coder's own GitHub button links to (OAuthSignInForm.tsx).
 *   2. GitHub signs the visitor in, at the top level in that tab, and sends
 *      the tab back to the callback with `code` and `state`. The exemption
 *      lets it through. The state cookie is SameSite=Lax (Coder allows only
 *      lax or none), which a top-level GET from GitHub carries. Coder checks
 *      the organisation, sets its session cookie on its own name, and
 *      answers 307 to `redirect`, a path on Coder (SafeRedirectPath).
 *   3. That is a top-level visit to a Coder path that is not the callback,
 *      so #750 answers it with a 302 to `/education/labs`. Every sign-in
 *      ends there, whatever `redirect` said.
 *   4. `/education/labs` (useLabSignInReturn) sees a fresh record on a page
 *      entered from outside the site, removes it, records the sign-in, and
 *      replaces its URL with this lab's page. The tab is now this page, and
 *      its pane opens signed in.
 *   5. Recording the sign-in fires a `storage` event in the first tab, where
 *      this page is still open. It leaves the sign-in step and reloads the
 *      pane with a new frame, which now carries the session.
 *
 * The session reaches the pane because coder.lab.hybridcloudworks.com and
 * hybridcloudworks.com are one site (the registrable domain), so the frame's
 * requests are same-site and send Coder's Lax cookie; no third-party cookie
 * is involved. Sign-in cannot happen inside the pane: GitHub will not load
 * in a frame. The launcher, finding no session, says to use Sign in with
 * GitHub above, and tells this page, which marks that button on the toolbar.
 *
 * What this page cannot know before the pane opens: whether the visitor is
 * signed in, since the pane is another origin. It shows the sign-in step
 * until this browser has come back from a sign-in (for Coder's default
 * 24-hour session), with "I've already signed in" for a visitor who has, and
 * keeps Sign in with GitHub on the toolbar for a session that has expired;
 * once the pane is open, the launcher's `signed-out` says so. A visitor
 * GitHub signs in but Coder refuses (outside the organisation) is sent to
 * Coder's `/login`, which #750 also turns into `/education/labs`, so the
 * return looks the same and the launcher reports no session again; the step
 * says who may sign in.
 *
 * UNAVAILABLE. Before the pane opens, the page asks the status read the labs
 * page's card shows (`GET public/labs/coder-status`, at most a minute old).
 * The pane opens only when that read says configured and reachable, which
 * needs Coder's address and Coder answering and nothing else (not the status
 * token, since 2026-09-28). Anything else (not configured, unreachable, the
 * route missing, the read failing), a frame that has not loaded within
 * PANE_LOAD_TIMEOUT_MS (a frame fires no `error` event, so the wait is the
 * only failure it can signal without the launcher), and the launcher
 * reporting `unavailable` all show one sentence, never the error. The lab
 * host's own answer for a stopped Coder is the same sentence.
 *
 * A LAB THAT IS HELD BACK. A catalogue row whose `status` is `coming` is not
 * listed and has no pre-built page, but its address can still be reached (an
 * old link, a bookmark). It then shows the lab's title, "Coming soon" and the
 * row's `comingReason`, with a link to the labs list: no steps, no sign-in
 * and no workspace, and it reads nothing from the lab host.
 *
 * PRE-RENDER. One page per available catalogue row, like the Azure certification
 * pages (scripts/prerender-entry.jsx). The first render reads no storage and
 * no clock: the status read starts in an effect, and the sign-in record is
 * read through `useSyncExternalStore`, whose server snapshot is "not signed
 * in". So the built HTML is the lab's heading and the opening sentence, and
 * hydration matches it.
 */
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, Navigate, useParams } from 'react-router';
import {
  CODER_ORIGIN,
  LAB_LANDING_FRAMES,
  coderSignInUrl,
  labById,
  labLauncherUrl,
  labPanePath,
  labsPath,
  primaryProvider,
  publishedArticles,
} from '@/data/labs/catalogue';
import DefenderWslSimulator from '@/components/labs/DefenderWslSimulator';
import HostReferral from '@/components/labs/HostReferral';
import HowLabsWork from '@/components/labs/HowLabsWork';
import LabArticles from '@/components/labs/LabArticles';
import LabFacts from '@/components/labs/LabFacts';
import LabSteps from '@/components/labs/LabSteps';
import WorkspaceStatusBadge from '@/components/labs/WorkspaceStatusBadge';
import MiniLandingFrame from '@/components/shared/MiniLandingFrame';
import NoIndex from '@/components/shared/NoIndex';
import { markSignInStarted, readSignedInAt, subscribeSignedIn } from '@/components/labs/labSignIn';
import { providerName } from '@/components/labs/labsWords';
import { usePublicData } from '@/hooks/usePublicData';
import { fetchCoderStatus, stopVisitorSession } from '@/lib/publicApi';
import { routes, staticRoutes } from '@/lib/routeFactory';
import { safeUrl } from '@/lib/safeUrl';
import SignInStep from './labPane/SignInStep';
import { DEFAULT_TURNSTILE, LINK, MUTED, PRIMARY, SECONDARY } from './labPane/labPaneWords';
import { useVisitorDoor, visitorDoor } from './labPane/visitorDoor';

export {
  DEFAULT_TURNSTILE,
  SIGN_IN_HEADING,
  SIGN_IN_PENDING_SENTENCE,
  VISITOR_CAPACITY_FULL_REASON,
  VISITOR_START_BUTTON,
  VISITOR_START_REREAD_MS,
} from './labPane/labPaneWords';

export const UNAVAILABLE_SENTENCE = "Lab workspaces aren't available right now.";
export const OPENING_SENTENCE = 'Opening your lab workspace…';
/** A frame that has not loaded in this long is treated as unavailable. */
export const PANE_LOAD_TIMEOUT_MS = 30_000;

/** The canonical origin, as scripts/prerender.mjs writes it. */
const SITE_ORIGIN = 'https://hybridcloudworks.com';

/** `usePublicData` key for the status read, as this page asks it. */
export const WORKSPACE_STATUS_KEY = 'labs:workspace-status';

/**
 * The states the launcher reports (STATES in
 * lab-host/coder/launcher/launcher-config.js), and the words the toolbar shows for
 * each. `unavailable` has no words here: it shows the unavailable section.
 */
export const PANE_STATE_WORDS = Object.freeze({
  checking: 'Opening your workspace…',
  'signed-out': 'Sign in to open your workspace',
  create: 'Confirm to create your workspace',
  stopped: 'Start your workspace to continue',
  // Another of the learner's workspaces is running; one runs at a time.
  limited: 'Stop your other lab to continue',
  starting: 'Starting your workspace…',
  ready: 'Workspace ready',
});
export const PANE_STATES = Object.freeze([...Object.keys(PANE_STATE_WORDS), 'unavailable']);

/** The `type` the launcher puts on every message it posts. */
export const PANE_MESSAGE_TYPE = 'hcw-lab';

/**
 * The launcher's state from a `message` event, or null for anything else: a
 * message from another origin (code-server's own name included, once the
 * pane has moved there), from a window that is not this pane's frame (a
 * frame inside it, or another tab), or without the launcher's type and one
 * of its states. Nothing else in the message is read.
 */
export function paneMessageState(event, frame) {
  if (event?.origin !== CODER_ORIGIN) return null;
  if (!frame || event.source !== frame.contentWindow) return null;
  const { data } = event;
  if (data === null || typeof data !== 'object' || data.type !== PANE_MESSAGE_TYPE) return null;
  return PANE_STATES.includes(data.state) ? data.state : null;
}

/**
 * The pane's sandbox: what code-server, the launcher and Coder's own pages
 * need, and nothing more. The launcher (lab-host/coder/launcher/) changed
 * none of it: it is a page on Coder's name, the frame it shows Coder's pages
 * in is Coder's name too and inherits this sandbox, and code-server is where
 * it was before.
 *   - allow-scripts: all three are JavaScript applications.
 *   - allow-same-origin: keeps the frame its own origin (Coder's name, or
 *     the workspace app's), so it can send its session cookie, keep its
 *     storage and open its WebSockets. Without it the frame is an opaque
 *     origin and is signed out, and the launcher cannot read the learner's
 *     workspace. Paired with allow-scripts this only unlocks a frame that is
 *     SAME-origin with the page, which could then remove its own sandbox;
 *     the pane is always another origin, and cannot reach the site's page.
 *   - allow-forms: Coder's create and workspace forms submit through
 *     `onSubmit` handlers, and a sandboxed frame without this flag never
 *     fires `submit` at all.
 *   - allow-popups: code-server opens links in a new tab, for example the
 *     device sign-in page `az login --use-device-code` prints. Such a tab
 *     inherits this sandbox; there is no allow-popups-to-escape-sandbox.
 * Deliberately absent: allow-top-navigation (the pane may never navigate
 * the site away), allow-modals, allow-downloads, allow-storage-access-by-
 * user-activation (the frame is same-site, so it needs no storage access
 * grant).
 */
export const PANE_SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-popups';

/**
 * The pane's `allow` list: clipboard read and write, which code-server's
 * copy and paste use, and fullscreen, which its own full-screen view uses.
 *
 * WHY `*` IN THE ATTRIBUTE AND THE EXACT ALLOWLIST IN `Permissions-Policy`.
 * The frame starts at the launcher on `coder.lab.hybridcloudworks.com` and
 * navigates itself to `code-server--<workspace>--<owner>.coder.lab.hybridcloudworks.com`.
 * Chromium's HTML `<iframe allow="…">` parser (`SerializedPermissionsPolicy`)
 * does NOT accept a wildcard subdomain token (`https://*.coder.lab…`): it
 * silently drops the token, leaving `allowsFeature('clipboard-read')` false
 * as soon as the frame moves to code-server's subdomain — which makes
 * `navigator.clipboard.readText()` fail with `NotAllowedError` ("Unable to
 * read from the browser's clipboard").
 *
 * The HTTP `Permissions-Policy` response header on the site's document
 * (`staticwebapp.config.json`) DOES support RFC 8941 wildcard subdomains and
 * bounds `clipboard-read`, `clipboard-write` and `fullscreen` to `self`,
 * `CODER_ORIGIN`, `CODER_APPS_ORIGIN` and the AddOn origins, while `frame-src`
 * prevents the frame from loading any other origin. Pairing that document
 * header with `*` on the container attribute is how Chromium delegates the
 * clipboard to every workspace subdomain and nowhere else.
 */
export const PANE_ALLOW = ['clipboard-read *', 'clipboard-write *', 'fullscreen *'].join('; ');

/** What the status read says about the workspaces: 'checking', 'available' or 'unavailable'. */
export function workspaceService({ data, loading, error }) {
  if (error) return 'unavailable';
  if (loading && data === null) return 'checking';
  return data?.configured === true && data.reachable === true ? 'available' : 'unavailable';
}

const serverSignedInAt = () => 0;
const subscribeFullscreen = (onChange) => {
  document.addEventListener('fullscreenchange', onChange);
  return () => document.removeEventListener('fullscreenchange', onChange);
};
const readFullscreen = () => Boolean(document.fullscreenElement);
const readFullscreenEnabled = () => document.fullscreenEnabled === true;
const serverFalse = () => false;
const noSubscription = () => () => {};

export default function LabPanePage({ turnstile = DEFAULT_TURNSTILE } = {}) {
  const { labId, provider = null } = useParams();
  const lab = labById(labId);
  if (!lab) return <Navigate to={labsPath(provider)} replace />;
  if (lab.status !== 'available') return <ComingLab key={lab.id} lab={lab} />;
  return (
    <LabPane
      key={`${provider ?? ''}/${lab.id}`}
      lab={lab}
      provider={provider}
      turnstile={turnstile}
    />
  );
}

/** A lab that is held back: its title and the reason, and nothing to open. */
function ComingLab({ lab }) {
  return (
    <>
      <Helmet>
        <title>{`${lab.title} — Browser labs | Hybrid Cloud Works`}</title>
        <meta name="description" content={`${lab.title}: coming soon. ${lab.comingReason}`} />
      </Helmet>
      <NoIndex />
      <div className="page-shell relative z-10 flex flex-col gap-8">
        <header className="flex flex-col gap-3">
          <p className="flex flex-wrap gap-x-2 text-xs text-ink-2">
            <Link to={staticRoutes.education} className="underline-offset-4 hover:underline">
              Learn any cloud
            </Link>
            <span aria-hidden="true">/</span>
            <Link to={staticRoutes.labs} className="underline-offset-4 hover:underline">
              Labs
            </Link>
            <span aria-hidden="true">/</span>
            <span>{lab.title}</span>
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <h1 id="lab-coming-heading" className="type-page-title text-ink">
              {lab.title}
            </h1>
            <span
              data-testid="lab-status"
              className="rounded-full border border-border px-3 py-0.5 text-xs font-semibold text-ink-2"
            >
              Coming soon
            </span>
          </div>
        </header>
        <section
          aria-labelledby="lab-coming-heading"
          data-testid="lab-coming"
          className="glass rounded-xl p-6 flex flex-col gap-3 page-text"
        >
          <p className="font-semibold text-ink">{lab.comingReason}</p>
          <Link to={staticRoutes.labs} className={`${SECONDARY} self-start`}>
            Back to labs
          </Link>
        </section>
      </div>
    </>
  );
}

function LabPane({ lab, provider, turnstile = DEFAULT_TURNSTILE }) {
  const status = usePublicData(() => fetchCoderStatus(), WORKSPACE_STATUS_KEY);
  const signedInAt = useSyncExternalStore(subscribeSignedIn, readSignedInAt, serverSignedInAt);
  const [pending, setPending] = useState(false);
  const [visitorSession, setVisitorSession] = useState(null);

  const signInHref = safeUrl(coderSignInUrl());
  const startSignIn = () => {
    markSignInStarted(lab.id);
    setPending(true);
  };
  // Where "Back to labs" goes: the list this page was reached from.
  const backTo = labsPath(provider);
  const canonical = `${SITE_ORIGIN}${labPanePath(primaryProvider(lab), lab.id)}`;
  const badge = {
    status: status.loading && status.data === null ? undefined : status.data,
    loading: status.loading,
    error: status.error,
  };

  return (
    <>
      <Helmet>
        <title>{`${lab.title} — Browser labs | Hybrid Cloud Works`}</title>
        <meta name="description" content={lab.summary} />
        <link rel="canonical" href={canonical} />
      </Helmet>

      <div className="page-shell relative z-10 flex flex-col gap-8">
        <header className="flex flex-col gap-3">
          <p className="flex flex-wrap gap-x-2 text-xs text-ink-2">
            <Link to={staticRoutes.education} className="underline-offset-4 hover:underline">
              Learn any cloud
            </Link>
            {provider ? (
              <>
                <span aria-hidden="true">/</span>
                <Link
                  to={routes.education(provider)}
                  className="underline-offset-4 hover:underline"
                >
                  {providerName(provider)} Learn
                </Link>
              </>
            ) : null}
            <span aria-hidden="true">/</span>
            <Link to={backTo} className="underline-offset-4 hover:underline">
              Labs
            </Link>
            <span aria-hidden="true">/</span>
            <span>{lab.title}</span>
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="type-page-title text-ink">{lab.title}</h1>
            <WorkspaceStatusBadge {...badge} />
          </div>
          <p className={`${MUTED} page-text`}>{lab.summary}</p>
          <LabFacts lab={lab} showTools />
        </header>
        {LAB_LANDING_FRAMES[lab.id] ? (
          <MiniLandingFrame
            title={null}
            promise={LAB_LANDING_FRAMES[lab.id].promise}
            topology={LAB_LANDING_FRAMES[lab.id].topology}
            howItWorks={LAB_LANDING_FRAMES[lab.id].howItWorks}
            keyServices={LAB_LANDING_FRAMES[lab.id].keyServices}
            practices={LAB_LANDING_FRAMES[lab.id].practices}
            outcome={LAB_LANDING_FRAMES[lab.id].outcome}
          />
        ) : null}
        <PaneBody
          service={workspaceService(status)}
          signedInAt={signedInAt}
          visitorSession={visitorSession}
          lab={lab}
          backTo={backTo}
          pending={pending}
          signInHref={signInHref}
          onStartSignIn={startSignIn}
          onVisitorSessionStarted={setVisitorSession}
          onStopVisitorSession={() => setVisitorSession(null)}
          turnstile={turnstile}
        />
        {lab.id === 'defender-wsl-plugin-walkthrough' ? <DefenderWslSimulator /> : null}
        <LabDetails lab={lab} />
        {/* Where the lab host runs, with the referral link; nothing at all
            until the link is set (#666). */}
        <HostReferral />
      </div>
    </>
  );
}

/**
 * The lab itself, below the pane (ADR 0033 §4): objectives, prerequisites,
 * the steps in order with the runner's check on the one it can check, the
 * resources and articles, how labs work, and where stop and reset live.
 * Static from the catalogue, so it is in the pre-rendered HTML whatever the
 * pane is doing.
 */
function LabDetails({ lab }) {
  // Only the articles the site has a page for (#1616): one written into the
  // row before it is published would otherwise be a link to a 404.
  const articles = publishedArticles(lab.articleSlugs);
  return (
    <div
      className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_22rem] gap-8"
      data-testid="lab-details"
    >
      <section aria-labelledby="lab-steps-heading" className="flex flex-col gap-4 min-w-0">
        <h2 id="lab-steps-heading" className="type-section-title text-ink flex items-center gap-2">
          Steps
        </h2>
        <LabSteps steps={lab.steps} />
      </section>
      <aside className="flex flex-col gap-6 min-w-0" aria-label="About this lab">
        <DetailList id="lab-objectives" title="What you will learn" items={lab.objectives} />
        <DetailList id="lab-prerequisites" title="Before you start" items={lab.prerequisites} />
        <section
          aria-labelledby="lab-workspace-heading"
          className="glass rounded-xl p-6 flex flex-col gap-2"
        >
          <h2 id="lab-workspace-heading" className="type-card-title text-ink">
            Your workspace
          </h2>
          <p className={`text-sm ${MUTED}`}>
            Opening this page starts your workspace, or resumes it where you left off. Stop and
            reset are in the workspace&apos;s own menu, top left inside the pane under the workspace
            name: Stop keeps your files for next time, and deleting the workspace resets the lab to
            its starting folder. Workspaces also stop by themselves after an hour of inactivity.
          </p>
          <p className={`text-sm ${MUTED}`}>
            Only one of your workspaces runs at a time: opening a lab while another is running asks
            you to stop that one first. A cloud sign-in made in a workspace lasts until the
            workspace stops, so sign in again after it starts.
          </p>
          <p className={`text-xs ${MUTED}`}>
            Prefer your own machine? The{' '}
            <Link to={labsPath(primaryProvider(lab))} className={LINK}>
              lab list
            </Link>{' '}
            has the Run it locally line for this lab&apos;s container image.
          </p>
        </section>
        {lab.resources.length > 0 ? (
          <section
            aria-labelledby="lab-resources-heading"
            className="glass rounded-xl p-6 flex flex-col gap-2"
          >
            <h2 id="lab-resources-heading" className="type-card-title text-ink">
              Resources
            </h2>
            <ul className="flex flex-col gap-2 list-none p-0 m-0" data-testid="lab-resources">
              {lab.resources.map((entry) => (
                <li key={entry.url} className="text-sm">
                  {entry.url.startsWith('/') ? (
                    <Link to={entry.url} className={LINK}>
                      {entry.label}
                    </Link>
                  ) : (
                    <a href={entry.url} target="_blank" rel="noopener noreferrer" className={LINK}>
                      {entry.label}
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {articles.length > 0 ? (
          <section
            aria-labelledby="lab-articles-heading"
            className="glass rounded-xl p-6 flex flex-col gap-2"
          >
            <h2 id="lab-articles-heading" className="type-card-title text-ink">
              Articles for this lab
            </h2>
            <LabArticles articles={articles} />
          </section>
        ) : null}
        <HowLabsWork headingLevel="h2" id="lab-how-labs-work" />
      </aside>
    </div>
  );
}

function DetailList({ id, title, items }) {
  return (
    <section aria-labelledby={`${id}-heading`} className="glass rounded-xl p-6 flex flex-col gap-2">
      <h2 id={`${id}-heading`} className="type-card-title text-ink">
        {title}
      </h2>
      <ul className="flex flex-col gap-2 list-disc pl-6 m-0 text-sm text-ink-2" data-testid={id}>
        {items.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  );
}

/** Exactly one of: opening, unavailable, active visitor session, the sign-in step, or the member pane. */
function PaneBody({
  service,
  signedInAt,
  visitorSession,
  lab,
  backTo,
  pending,
  signInHref,
  onStartSignIn,
  onVisitorSessionStarted,
  onStopVisitorSession,
  turnstile,
}) {
  if (service === 'checking') {
    return (
      <p role="status" className={`text-sm ${MUTED}`} data-testid="lab-opening">
        {OPENING_SENTENCE}
      </p>
    );
  }
  if (service === 'unavailable') return <Unavailable backTo={backTo} />;
  if (visitorSession) {
    return (
      <VisitorPane
        lab={lab}
        session={visitorSession}
        backTo={backTo}
        onStopSession={onStopVisitorSession}
      />
    );
  }
  if (!signedInAt) {
    return (
      <SignInStep
        lab={lab}
        signInHref={signInHref}
        backTo={backTo}
        pending={pending}
        onStart={onStartSignIn}
        onVisitorSessionStarted={onVisitorSessionStarted}
        turnstile={turnstile}
      />
    );
  }
  return (
    <Pane
      key={signedInAt}
      lab={lab}
      backTo={backTo}
      signInHref={signInHref}
      onStartSignIn={onStartSignIn}
    />
  );
}

function Unavailable({ backTo }) {
  return (
    <section
      data-testid="lab-unavailable"
      className="glass rounded-xl p-6 flex flex-col gap-3 page-text"
    >
      <p role="status" className="font-semibold text-ink">
        {UNAVAILABLE_SENTENCE}
      </p>
      <p className={`text-sm ${MUTED}`}>
        You can still follow the steps below and run this lab on your own machine: the labs page has
        the two lines for it, under Run it locally.
      </p>
      <Link to={backTo} className={`${SECONDARY} self-start`}>
        Back to labs
      </Link>
    </section>
  );
}

function VisitorPane({ lab, session, backTo, onStopSession }) {
  const paneRef = useRef(null);
  const [stopping, setStopping] = useState(false);
  const [stopError, setStopError] = useState(null);

  const handleStop = async () => {
    setStopping(true);
    setStopError(null);
    try {
      await stopVisitorSession(session.id);
      onStopSession?.();
    } catch (err) {
      setStopError(err?.message || 'Failed to stop session');
      setStopping(false);
    }
  };

  // The lab host's page that lets this browser in, or the workspace itself with an older server (ADR 0065).
  const frameRef = useRef(null);
  const { src, origin } = visitorDoor(session);
  useVisitorDoor(frameRef, origin, session.takeKey);

  return (
    <div className="flex flex-col gap-2">
      <section
        ref={paneRef}
        aria-label={`Visitor lab workspace: ${lab.title}`}
        data-testid="visitor-lab-pane"
        className="flex flex-col rounded-xl overflow-hidden border border-border bg-card h-[calc(100dvh-14rem)] min-h-128"
      >
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-border">
          <span className="text-sm font-semibold text-ink">{lab.title} (Visitor Session)</span>
          <span className={`mr-auto text-xs ${MUTED}`}>
            Ephemeral workspace, 60m duration limit
          </span>
          <button
            type="button"
            onClick={handleStop}
            disabled={stopping}
            data-testid="stop-visitor-session"
            className={SECONDARY}
          >
            {stopping ? 'Stopping…' : 'End session'}
          </button>
          <Link to={backTo} className={SECONDARY}>
            Back to labs
          </Link>
        </div>
        {src ? (
          <iframe
            ref={frameRef}
            src={src}
            title={`Visitor lab workspace: ${lab.title}`}
            sandbox={PANE_SANDBOX}
            allow={PANE_ALLOW}
            className="block w-full flex-1 border-0"
          />
        ) : null}
      </section>
      {stopError ? <p className="text-xs text-bad">{stopError}</p> : null}
      <p className={`text-xs ${MUTED}`}>
        Visitor sessions are ephemeral and stop automatically when time expires.
      </p>
    </div>
  );
}

/**
 * The launcher's latest state, from the messages the pane's frame posts
 * (`paneMessageState` decides which count); null until it says anything.
 */
function useLauncherState(frameRef) {
  const [state, setState] = useState(null);
  useEffect(() => {
    const onMessage = (event) => {
      const next = paneMessageState(event, frameRef.current);
      if (next !== null) setState(next);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [frameRef]);
  return state;
}

/**
 * The toolbar and the frame. Keyed by the sign-in time above it, so a new
 * sign-in in another tab mounts a new one: that is the reload.
 */
function Pane({ lab, backTo, signInHref, onStartSignIn }) {
  const paneRef = useRef(null);
  const frameRef = useRef(null);
  const [loaded, setLoaded] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const paneState = useLauncherState(frameRef);
  const fullscreenEnabled = useSyncExternalStore(
    noSubscription,
    readFullscreenEnabled,
    serverFalse
  );
  const fullscreen = useSyncExternalStore(subscribeFullscreen, readFullscreen, serverFalse);

  // A frame that never loads says nothing; the watchdog says it for it. Any
  // state the launcher sends means the frame loaded.
  const heard = paneState !== null;
  useEffect(() => {
    if (loaded || heard || timedOut) return undefined;
    const timer = window.setTimeout(() => setTimedOut(true), PANE_LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [loaded, heard, timedOut]);

  // Full screen is the pane, this page's own element: never Coder's page on
  // its own, which #750 would redirect.
  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    } else {
      paneRef.current?.requestFullscreen?.().catch(() => {});
    }
  };

  if (timedOut || paneState === 'unavailable') return <Unavailable backTo={backTo} />;

  const src = safeUrl(labLauncherUrl(lab));
  const signedOut = paneState === 'signed-out';
  return (
    <div className="flex flex-col gap-2">
      <section
        ref={paneRef}
        aria-label={`Lab workspace: ${lab.title}`}
        data-testid="lab-pane"
        className="flex flex-col rounded-xl overflow-hidden border border-border bg-card h-[calc(100dvh-14rem)] min-h-128"
      >
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-border">
          <span className="text-sm font-semibold text-ink">{lab.title}</span>
          {/* Not a live region: the launcher's own status line in the pane is
              announced, and this would say the same thing a second time. */}
          <span data-testid="lab-pane-state" className={`mr-auto text-xs ${MUTED}`}>
            {paneState ? PANE_STATE_WORDS[paneState] : ''}
          </span>
          {fullscreenEnabled ? (
            <button type="button" onClick={toggleFullscreen} className={SECONDARY}>
              {fullscreen ? 'Exit full screen' : 'Open full screen'}
            </button>
          ) : null}
          {signInHref ? (
            <a
              href={signInHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onStartSignIn}
              data-testid="lab-pane-sign-in"
              className={signedOut ? PRIMARY : SECONDARY}
            >
              Sign in with GitHub <span className="sr-only">(opens in a new tab)</span>
            </a>
          ) : null}
          <Link to={backTo} className={SECONDARY}>
            Back to labs
          </Link>
        </div>
        {src ? (
          <iframe
            ref={frameRef}
            src={src}
            title={`Lab workspace: ${lab.title}`}
            sandbox={PANE_SANDBOX}
            allow={PANE_ALLOW}
            onLoad={() => setLoaded(true)}
            className="block w-full flex-1 border-0"
          />
        ) : null}
      </section>
      <p className={`text-xs ${MUTED}`}>
        If your workspace says you&apos;re not signed in, use Sign in with GitHub above: it opens in
        a new tab and brings you back here.
      </p>
    </div>
  );
}
