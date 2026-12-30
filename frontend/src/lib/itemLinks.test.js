/**
 * Where an admin item opens (#1013, #1014), and the contract with the API's
 * copy: functions/src/lib/decision-center/links.js builds the same links for
 * the Decision Center, so for every status the two must agree, and every
 * deep link it builds must name a tab and a parameter the page reads.
 */
import { describe, expect, it } from 'vitest';
import {
  CONTENT_STAGE_PATHS,
  LINK_PARAMS,
  contentItemHref,
  DEPLOY_WORKFLOW_URL,
  decisionHref,
  evidenceRowHref,
  isAdminPath,
  isAllowedOutsideLink,
} from './itemLinks';
import { CONTENT_STATUS, contentStatusInfo } from './status';
import { statusParamFor } from '@/components/admin/TypedReviewList';
import { TABS as RECORDING_TABS } from '@/components/admin/recording-hub/tabs';
import { TABS as HEALTH_TABS } from '@/pages/admin/health/tabs';
import { TABS as LISTEN_TABS } from '@/components/admin/listen-and-learn/tabs';
import {
  TABS as AMBASSADOR_TABS,
  resolveTab as resolveAmbassadorTab,
} from '@/components/admin/ambassador/tabs';
import { TABS as SOCIAL_TABS } from '@/components/admin/social/tabs';
import { TABS as FORGE_TABS } from '@/components/admin/forge-studio/tabs';
import * as api from '../../../functions/src/lib/decision-center/links.js';
import { REVIEW_DECISION_STATUSES } from '../../../functions/src/lib/cms/content-status.js';
import { DEPLOY_WORKFLOW_URL as SERVER_DEPLOY_WORKFLOW_URL } from '../../../functions/src/lib/server-deploy/attention.js';

describe('contentItemHref — one place maps a stage to its page', () => {
  it('opens each stage where it is worked', () => {
    expect(contentItemHref({ id: 'a', contentStatus: 'ingested' })).toBe(
      '/admin/review-queue/a?source=content'
    );
    expect(contentItemHref({ id: 'a', contentStatus: 'in_review' })).toBe(
      '/admin/review-queue/a?source=content'
    );
    expect(contentItemHref({ id: 'a', contentStatus: 'approved' })).toBe('/admin/editor/a');
    expect(contentItemHref({ id: 'a', contentStatus: 'needs_rework' })).toBe('/admin/editor/a');
    expect(contentItemHref({ id: 'a', contentStatus: 'drafting' })).toBe('/admin/drafts');
    expect(contentItemHref({ id: 'a', contentStatus: 'approved', Live: true })).toBe(
      '/admin/review-queue/a?source=content'
    );
    expect(contentItemHref({ id: 'a/b', contentStatus: 'editing' })).toBe('/admin/editor/a%2Fb');
  });

  it('has a page for every stage lib/status.js names', () => {
    const stages = new Set(Object.values(CONTENT_STATUS).map((row) => row.stage));
    stages.add('live');
    for (const stage of stages) expect(CONTENT_STAGE_PATHS, stage).toHaveProperty(stage);
  });

  it('agrees with the API for every status, live or not, and every legacy spelling', () => {
    const statuses = [
      ...Object.keys(CONTENT_STATUS),
      'approved_blog',
      'published_both',
      'ready_to_publish',
      'never-heard-of-it',
    ];
    for (const contentStatus of statuses) {
      for (const Live of [false, true]) {
        const item = { id: 'x1', contentStatus, Live };
        const label = `${contentStatus} Live=${Live}`;
        expect(api.contentStage(item), label).toBe(contentStatusInfo(item).stage);
        expect(api.contentHref(item), label).toBe(contentItemHref(item));
      }
    }
  });
});

describe('decisionHref', () => {
  it('builds a content item’s link from its status, whatever the API sent', () => {
    const item = {
      status: 'approved',
      href: '/admin/review-queue/c1?source=content',
      source: { collection: 'content', id: 'c1', Live: false },
    };
    expect(decisionHref(item)).toBe('/admin/editor/c1');
  });

  it('keeps another kind’s link only while it stays inside the admin', () => {
    const at = (href) => decisionHref({ href, source: { collection: 'workflow_alerts' } });
    expect(at('/admin/health?tab=alerts&alert=a1')).toBe('/admin/health?tab=alerts&alert=a1');
    expect(at('/admin')).toBe('/admin');
    expect(at('https://evil.example/admin')).toBe('/admin');
    expect(at('//evil.example/admin')).toBe('/admin');
    expect(at('javascript:alert(1)')).toBe('/admin');
    expect(at('/administrator')).toBe('/admin');
    expect(at(undefined)).toBe('/admin');
    expect(isAdminPath('/admin/review-queue\\x')).toBe(false);
  });

  it('opens the server deploy workflow on GitHub, and no other outside page (#1971)', () => {
    const at = (href) => decisionHref({ href, source: { collection: 'admin_config' } });
    expect(at(DEPLOY_WORKFLOW_URL)).toBe(DEPLOY_WORKFLOW_URL);
    expect(isAllowedOutsideLink(DEPLOY_WORKFLOW_URL)).toBe(true);
    expect(at(`${DEPLOY_WORKFLOW_URL}/x`)).toBe('/admin');
    expect(at('https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions')).toBe('/admin');
    expect(isAllowedOutsideLink('/admin')).toBe(false);
  });

  it('allows the very address the server sends for that item', () => {
    expect(DEPLOY_WORKFLOW_URL).toBe(SERVER_DEPLOY_WORKFLOW_URL);
  });
});

/** The tab and the parameters a link opens with. */
const parse = (href) => {
  const url = new URL(href, 'https://site.test');
  return { path: url.pathname, tab: url.searchParams.get('tab'), params: url.searchParams };
};
const ids = (tabs) => tabs.map((tab) => tab.id);

describe('the API’s deep links name a tab and a parameter each page reads', () => {
  it('transcript → Recording hub, Transcripts', () => {
    const { path, tab, params } = parse(api.transcriptHref('t 1'));
    expect(path).toBe('/admin/recording-hub');
    expect(ids(RECORDING_TABS)).toContain(tab);
    expect(params.get(LINK_PARAMS.transcript)).toBe('t 1');
  });

  it('alert → Health, Alerts; unresolved secrets → Overview', () => {
    const { path, tab, params } = parse(api.alertHref('a1'));
    expect(path).toBe('/admin/health');
    expect(tab).toBe('alerts');
    expect(ids(HEALTH_TABS)).toContain(tab);
    expect(params.get(LINK_PARAMS.alert)).toBe('a1');
    expect(ids(HEALTH_TABS)).toContain(parse(api.UNRESOLVED_SECRETS_HREF).tab);
  });

  it('issue → Newsletter hub, on the tab it waits on', () => {
    for (const view of ['newsletter', 'drafts']) {
      const { path, tab, params } = parse(api.newsletterIssueHref('issue-1', view));
      expect(path).toBe('/admin/newsletter-hub');
      expect(tab).toBe(view);
      expect(params.get(LINK_PARAMS.issue)).toBe('issue-1');
    }
  });

  it('reminder → Platform settings, Reminders', () => {
    const { path, tab, params } = parse(api.reminderHref('r1'));
    expect(path).toBe('/admin/platform-settings');
    expect(tab).toBe('reminders');
    expect(params.get(LINK_PARAMS.reminder)).toBe('r1');
  });

  it('chapter → Listen & Learn, Review, with its book', () => {
    const href = api.chapterHref({ provider: 'azure', examCode: 'AZ-104', id: 'storage' });
    const { path, tab, params } = parse(href);
    expect(path).toBe('/admin/listen-and-learn');
    expect(ids(LISTEN_TABS)).toContain(tab);
    expect(params.get(LINK_PARAMS.platform)).toBe('azure');
    expect(params.get(LINK_PARAMS.exam)).toBe('AZ-104');
    expect(params.get(LINK_PARAMS.chapter)).toBe('storage');
  });

  it('application → Ambassador, Applications', () => {
    const { path, tab, params } = parse(api.ambassadorHref('app1'));
    expect(path).toBe('/admin/ambassador');
    expect(ids(AMBASSADOR_TABS)).toContain(tab);
    expect(params.get(LINK_PARAMS.application)).toBe('app1');
  });

  it('program → Ambassador, Programs, with its details open (#1886)', () => {
    const { path, tab, params } = parse(api.ambassadorProgramHref('program-example'));
    expect(path).toBe('/admin/ambassador');
    expect(ids(AMBASSADOR_TABS)).toContain(tab);
    expect(params.get(LINK_PARAMS.program)).toBe('program-example');
  });

  it('social and the Forge Studio Queue open real tabs', () => {
    expect(ids(SOCIAL_TABS)).toContain(parse(api.socialComposeHref('c1')).tab);
    expect(parse(api.socialComposeHref('c1')).params.get('contentId')).toBe('c1');
    expect(ids(SOCIAL_TABS)).toContain(parse(api.SOCIAL_QUEUE_HREF).tab);
    expect(ids(FORGE_TABS)).toContain(parse(api.FORGE_QUEUE_HREF).tab);
  });
});

describe('LINK_PARAMS', () => {
  it('names each parameter once, and never the tab parameter', () => {
    const names = Object.values(LINK_PARAMS);
    expect(new Set(names).size).toBe(names.length);
    expect(names).not.toContain('tab');
  });

  it('has a parameter for a talk on Speaking and a certification on Certifications (#1886)', () => {
    expect(LINK_PARAMS.talk).toBe('talk');
    expect(LINK_PARAMS.certification).toBe('certification');
  });

  it('has a parameter for the Networking page’s picked zone (#1911)', () => {
    expect(LINK_PARAMS.zone).toBe('zone');
  });

  it('has a parameter for an event and a Session catalog entry (#2228)', () => {
    expect(LINK_PARAMS.event).toBe('event');
    expect(LINK_PARAMS.session).toBe('session');
    expect(LINK_PARAMS.tracker).toBe('tracker');
  });
});

describe('the review set agrees everywhere it is listed', () => {
  it('Frameworks and Coder Corner ask for the statuses the queue and the counters use', () => {
    expect(statusParamFor('needs_review')).toBe(REVIEW_DECISION_STATUSES.join(','));
    for (const status of REVIEW_DECISION_STATUSES) {
      expect(CONTENT_STATUS[status].stage, status).toBe('review');
    }
  });
});

describe('the link to one evidence row', () => {
  it('opens the Ambassador Hub’s Evidence tab with the row named by the parameter its cards read', () => {
    const href = evidenceRowHref('ev 1');
    expect(isAdminPath(href)).toBe(true);
    const url = new URL(href, 'https://example.com');
    expect(url.pathname).toBe('/admin/ambassador');
    expect(resolveAmbassadorTab(url.searchParams.get('tab'))).toBe('evidence');
    expect(url.searchParams.get(LINK_PARAMS.evidence)).toBe('ev 1');
    expect(LINK_PARAMS.evidence).toBe('evidence');
  });
});

describe('links to Ambassador records', () => {
  it('builds the same addresses as the server does for the Dashboard and reminders', async () => {
    const server = await import('../../../functions/src/lib/decision-center/links.js');
    const links = await import('./itemLinks');
    expect(links.applicationHref('application 1')).toBe(server.ambassadorHref('application 1'));
    expect(links.programHref('program-example')).toBe(
      server.ambassadorProgramHref('program-example')
    );
  });

  it('opens the record an evidence row was recorded from, and nothing for a row that names none', async () => {
    const { evidenceSourceHref } = await import('./itemLinks');
    expect(evidenceSourceHref({ sourceModule: 'speaking', sourceId: 'talk 1' })).toBe(
      '/admin/speaking?talk=talk%201'
    );
    expect(evidenceSourceHref({ sourceModule: 'certifications', sourceId: 'cert-1' })).toBe(
      '/admin/certifications?certification=cert-1'
    );
    expect(evidenceSourceHref({ sourceModule: 'content', sourceId: 'piece-1' })).toBe(
      '/admin/review-queue/piece-1?source=content'
    );
    // Entered by hand, or made from a pasted file: the id names no record.
    expect(evidenceSourceHref({ sourceModule: 'manual', sourceId: 'class:1' })).toBeNull();
    expect(evidenceSourceHref({ sourceModule: 'speaking', sourceId: null })).toBeNull();
    expect(evidenceSourceHref({ sourceModule: 'labs', sourceId: 'lab-1' })).toBeNull();
  });
});

describe('links to a piece, a certification and an image set', () => {
  it('builds addresses the target pages read', async () => {
    const { editorHref, certificationHref, imageSetHref, LINK_PARAMS } =
      await import('./itemLinks');
    expect(editorHref('piece 1')).toBe('/admin/editor/piece%201');
    expect(certificationHref('cert 1')).toBe(
      `/admin/certifications?${LINK_PARAMS.certification}=cert%201`
    );
    // With the tab it was clicked on, so closing the editor returns there.
    expect(certificationHref('cert 1', { tab: 'publishing' })).toBe(
      '/admin/certifications?tab=publishing&certification=cert%201'
    );
    expect(imageSetHref('Example Set')).toBe('/admin/image-prompts?set=Example%20Set');
  });
});

describe('a link to one service card on Integrations', () => {
  it("names the Services tab, the card's group and the card", async () => {
    const { serviceCardHref, LINK_PARAMS } = await import('./itemLinks');
    expect(serviceCardHref({ id: 'example-service', group: 'example group' })).toBe(
      `/admin/integrations?tab=services&group=example%20group&${LINK_PARAMS.service}=example-service`
    );
  });
});

describe('trackerHref (#2436)', () => {
  it('opens one Cert tracker record, on a tab when given, and the Page alone without an id', async () => {
    const { trackerHref } = await import('./itemLinks');
    expect(trackerHref('cert_tracker_1')).toBe('/admin/cert-tracker?tracker=cert_tracker_1');
    expect(trackerHref('a b', { tab: 'vouchers' })).toBe(
      '/admin/cert-tracker?tab=vouchers&tracker=a%20b'
    );
    expect(trackerHref(null, { tab: 'portal-checks' })).toBe(
      '/admin/cert-tracker?tab=portal-checks'
    );
    expect(trackerHref(null)).toBe('/admin/cert-tracker');
  });
});
