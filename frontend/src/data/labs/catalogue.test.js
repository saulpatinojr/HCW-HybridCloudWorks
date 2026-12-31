/**
 * The lab catalogue is data the pages trust without checking, so this is
 * where it is checked (#681, ADR 0033 §4): every row has every field with the
 * right shape, ids are unique and usable as a Coder parameter, providers,
 * difficulties, tools and validation job types come from the fixed lists,
 * steps are ordered prose with at most one runner check each, and the pane's
 * address carries the row's own id under its provider. The workspace names
 * are checked against the lab launcher's own map, which is lab-host's to
 * change, the way #758 checks the sign-in path against its Caddy route.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { VALID_PROVIDERS } from '@/context/ProviderContext';
import { FALLBACK_JOB_TYPES } from '@/components/admin/labs/labsView';
import { emitFiles } from '@/lib/landingZone/hcl/index';
import { DEFAULT_STATE } from '@/lib/landingZone/state';
import { ZIP_NAME } from '@/pages/tools/landingZone/LzFiles';
import { TERRAFORM_REQUIRED_VERSION } from '@/lib/landingZone/index';
import {
  CODER_APPS_ORIGIN,
  CODER_GITHUB_SIGN_IN_PATH,
  CODER_ORIGIN,
  DIFFICULTY_LABELS,
  LAB_ACCESS_RULE,
  LAB_DIFFICULTIES,
  LAB_FIELDS,
  LAB_LAUNCHER_PATH,
  LAB_PROVIDERS,
  LAB_SIGN_IN_PERMISSIONS,
  LAB_STATUSES,
  LAB_TEMPLATE,
  LAB_TOOLS,
  LAB_VALIDATION_JOB_TYPES,
  RUN_LOCALLY_COMMANDS,
  allLabArticles,
  articlePath,
  availableLabs,
  coderSignInUrl,
  labById,
  labDurationLabel,
  labLauncherUrl,
  labPanePath,
  labs,
  labsByProvider,
  labsForProvider,
  labsPath,
  primaryProvider,
  providersWithLabs,
  publishedArticles,
} from './catalogue';
import { PUBLISHED_ROUTES } from '@/data/publishedRoutes';
import manifest from '../../../data/content-manifest.json';
import labList from './labList.generated.json';

/** A lab-host file, as text: those files are lab-host's to change, and these tests say what the site relies on. */
const labHostFile = (path) => readFileSync(join(process.cwd(), '..', 'lab-host', path), 'utf8');

/** The launcher's LAB_WORKSPACES, read from its source as `{ id: name }`. */
function launcherWorkspaces() {
  const source = labHostFile('coder/launcher/launcher-config.js');
  const block = source.match(/export const LAB_WORKSPACES = Object\.freeze\(\{([^}]*)\}\);/);
  if (!block)
    throw new Error('lab-host/coder/launcher/launcher-config.js no longer declares LAB_WORKSPACES');
  return Object.fromEntries(
    [...block[1].matchAll(/'([a-z0-9-]+)':\s*'([a-z0-9-]+)'/g)].map(([, id, name]) => [id, name])
  );
}

/** The ids the workspace template accepts, from its parameter's regex. */
function templateLabIds() {
  const template = labHostFile('coder/templates/hcw-lab/main.tf');
  const regex = template.match(/regex = "\^\(([^)]+)\)\$"/);
  if (!regex) throw new Error('hcw-lab/main.tf no longer validates the lab parameter with a regex');
  return regex[1].split('|');
}

const isNonEmptyString = (value) => typeof value === 'string' && value.trim().length > 0;

describe('lab catalogue', () => {
  // The checked-in list (labList.generated.json) is the record of which labs
  // there are and in what order. It is written by one command, so adding,
  // removing, renaming or moving a row fails here until that command is run,
  // and the change to the list is then part of the pull request. It also
  // proves the script read each row's fields as the page gets them.
  it('has exactly the labs of the generated list, in its order: run `node scripts/generate-lab-list.mjs` after changing a row', () => {
    const asListed = ({ id, workspaceName, workspaceTitle, workspaceSource, status }) => ({
      id,
      workspaceName,
      workspaceTitle,
      workspaceSource,
      status,
    });
    expect(labs.map(asListed)).toEqual(labList.labs.map(asListed));
    expect(labList.labs.length).toBeGreaterThanOrEqual(9);
  });

  it.each(labs.map((lab) => [lab.id, lab]))('%s carries every field', (id, lab) => {
    for (const field of LAB_FIELDS) {
      expect(lab, `${id} is missing ${field}`).toHaveProperty(field);
    }
    const extras = lab.status === 'coming' ? ['comingSince', 'comingReason'] : [];
    expect(Object.keys(lab).sort()).toEqual([...LAB_FIELDS, ...extras].sort());

    expect(lab.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    // Coder's rule for a name, and short enough that code-server's address,
    // code-server--<workspace>--<owner>, fits one DNS label (63) with a
    // 32-character Coder username.
    expect(lab.workspaceName).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(lab.workspaceName.length).toBeLessThanOrEqual(16);
    expect(`code-server--${lab.workspaceName}--${'u'.repeat(32)}`.length).toBeLessThanOrEqual(63);
    // Written into the workspace template as they are, so plain text only.
    expect(lab.workspaceTitle).toMatch(/^[A-Za-z0-9][A-Za-z0-9 .,()&+-]*$/);
    expect(lab.workspaceSource).toMatch(/^([a-z0-9_-]+(\/[a-z0-9_-]+)*)?$/);
    expect(lab.title.trim().length).toBeGreaterThan(0);
    expect(lab.summary.trim().length).toBeGreaterThan(40);
    expect(lab.tools.length).toBeGreaterThan(0);
    for (const tool of lab.tools) {
      expect(LAB_TOOLS, `${id} names a tool the image does not ship: ${tool}`).toContain(tool);
    }
    expect(lab.template).toBe(LAB_TEMPLATE);
    expect(lab.params).toEqual({ lab: id });
    expect(Number.isInteger(lab.estimatedMinutes)).toBe(true);
    expect(lab.estimatedMinutes).toBeGreaterThan(0);
  });

  it.each(labs.map((lab) => [lab.id, lab]))(
    '%s is placed under known providers, a difficulty and a status',
    (id, lab) => {
      expect(lab.providers.length).toBeGreaterThan(0);
      expect(new Set(lab.providers).size).toBe(lab.providers.length);
      for (const provider of lab.providers) {
        expect(LAB_PROVIDERS, `${id} names an unknown provider: ${provider}`).toContain(provider);
      }
      expect(lab.technology.length).toBeGreaterThan(0);
      for (const tech of lab.technology) expect(tech).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(LAB_DIFFICULTIES).toContain(lab.difficulty);
      expect(LAB_STATUSES).toContain(lab.status);
      if (lab.status === 'coming') {
        // Nothing is promised without a date and a reason (ADR 0033).
        expect(lab.comingSince).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(isNonEmptyString(lab.comingReason)).toBe(true);
      }
    }
  );

  it.each(labs.map((lab) => [lab.id, lab]))('%s teaches something, in steps', (id, lab) => {
    expect(lab.objectives.length).toBeGreaterThanOrEqual(3);
    expect(lab.prerequisites.length).toBeGreaterThanOrEqual(1);
    for (const line of [...lab.objectives, ...lab.prerequisites]) {
      expect(isNonEmptyString(line)).toBe(true);
    }
    expect(lab.steps.length).toBeGreaterThanOrEqual(3);
    const checks = lab.steps.filter((entry) => entry.validation);
    for (const entry of lab.steps) {
      expect(isNonEmptyString(entry.title)).toBe(true);
      expect(isNonEmptyString(entry.body)).toBe(true);
      // A fenced block that opens must close, or the page renders the rest
      // of the step as code.
      expect((entry.body.match(/```/g) || []).length % 2).toBe(0);
      if (entry.validation) {
        expect(LAB_VALIDATION_JOB_TYPES).toContain(entry.validation.jobType);
        expect(isNonEmptyString(entry.validation.hint)).toBe(true);
      }
    }
    // The step a runner can check names the lab's own validation job type.
    expect(checks.length).toBeLessThanOrEqual(1);
    if (lab.validation) {
      expect(checks).toHaveLength(1);
      expect(checks[0].validation.jobType).toBe(lab.validation.jobType);
    }
    expect(lab.resources.length).toBeGreaterThanOrEqual(1);
    for (const entry of lab.resources) {
      expect(isNonEmptyString(entry.label)).toBe(true);
      expect(entry.url).toMatch(/^(\/|https:\/\/)/);
    }
  });

  it.each(labs.map((lab) => [lab.id, lab]))(
    '%s names a validation the runner can perform, with a sample that fits',
    (id, lab) => {
      if (!lab.validation) return;
      expect(LAB_VALIDATION_JOB_TYPES).toContain(lab.validation.jobType);
      const type = FALLBACK_JOB_TYPES.find((entry) => entry.type === lab.validation.jobType);
      expect(type, `${id} names a job type the runner does not offer`).toBeDefined();
      expect(type.payloadEncodings).toContain(lab.validation.payloadEncoding);
      expect(isNonEmptyString(lab.validation.samplePayload)).toBe(true);
      // The smallest payload cap any checking job type has (labs.js).
      expect(Buffer.byteLength(lab.validation.samplePayload, 'utf8')).toBeLessThanOrEqual(4 * 1024);
    }
  );

  it('keeps its fixed lists honest', () => {
    for (const provider of LAB_PROVIDERS) expect(VALID_PROVIDERS).toContain(provider);
    expect(Object.keys(DIFFICULTY_LABELS).sort()).toEqual([...LAB_DIFFICULTIES].sort());
    const runnerTypes = FALLBACK_JOB_TYPES.map((entry) => entry.type);
    for (const type of LAB_VALIDATION_JOB_TYPES) expect(runnerTypes).toContain(type);
    expect(LAB_VALIDATION_JOB_TYPES).not.toContain('shell-echo');
  });

  it('gives no two labs the same id, or the same workspace', () => {
    const ids = labs.map((lab) => lab.id);
    expect(new Set(ids).size).toBe(ids.length);
    const names = labs.map((lab) => lab.workspaceName);
    expect(new Set(names).size).toBe(names.length);
  });

  it('names each workspace exactly as the lab launcher does', () => {
    expect(launcherWorkspaces()).toEqual(
      Object.fromEntries(labs.map((lab) => [lab.id, lab.workspaceName]))
    );
  });

  it('offers exactly the labs the workspace template accepts', () => {
    expect([...templateLabIds()].sort()).toEqual(labs.map((lab) => lab.id).sort());
  });

  it('is frozen, rows included', () => {
    expect(Object.isFrozen(labs)).toBe(true);
    for (const lab of labs) {
      expect(Object.isFrozen(lab), `${lab.id} is mutable`).toBe(true);
      for (const key of [
        'providers',
        'technology',
        'tools',
        'objectives',
        'prerequisites',
        'steps',
        'resources',
        'params',
        'articleSlugs',
      ]) {
        expect(Object.isFrozen(lab[key]), `${lab.id}.${key} is mutable`).toBe(true);
      }
    }
  });

  it('names every tool and nothing the pane page may not say', () => {
    // LabPanePage.test.jsx holds the rendered page to this; the rows are
    // where the words come from, so the rule is checked at the source too.
    const behindTheSite = /\bcoder\b|oauth|code-server|\bvps\b|callback|caddy|hostinger|\bapi\b/i;
    for (const lab of labs) {
      const words = JSON.stringify(lab);
      expect(words, `${lab.id} names something behind the site`).not.toMatch(behindTheSite);
    }
  });
});

describe('the lists the pages derive', () => {
  it('lists only available labs publicly', () => {
    expect(availableLabs.every((lab) => lab.status === 'available')).toBe(true);
    expect(availableLabs.map((lab) => lab.id)).toEqual([
      'landing-zone-builder-output',
      'terraform-validate-walkthrough',
      'ansible-syntax-check-walkthrough',
    ]);
  });

  it('holds back the six labs whose steps the workspace cannot follow, with a date and a reason', () => {
    // Checked against lab-image/ and the workspace template on 2026-12-30:
    // each named files, folders or commands the workspace does not have.
    // The Kubernetes lab is new and has its own test below.
    const held = labs.filter(
      (lab) => lab.status === 'coming' && lab.id !== 'kubernetes-manifest-check-walkthrough'
    );
    expect(held.map((lab) => lab.id)).toEqual([
      'wsl-containers-walkthrough',
      'defender-wsl-plugin-walkthrough',
      'aws-transit-gateway-walkthrough',
      'gcp-shared-vpc-walkthrough',
      'vmware-hcx-migration-walkthrough',
      'docker-sandbox-agent-walkthrough',
    ]);
    for (const lab of held) {
      expect(lab.comingSince).toBe('2026-12-30');
      // One sentence a visitor reads on the lab's own address.
      expect(lab.comingReason).toMatch(/^[A-Z][^.]*\.$/);
    }
  });

  it('keeps the new Kubernetes lab out of the lists until it has been run in a workspace', () => {
    const lab = labById('kubernetes-manifest-check-walkthrough');
    expect(lab.status).toBe('coming');
    expect(lab.comingReason).toMatch(/^[A-Z][^.]*\.$/);
    expect(availableLabs).not.toContain(lab);
  });

  it('gives a listed lab no command its workspace lacks', () => {
    // The lab image carries no unzip, and a lab folder is copied in without
    // its git history (lab-image/Dockerfile and lab-image/bootloaders), so a
    // step that runs either cannot be followed.
    for (const lab of availableLabs) {
      const text = lab.steps.map((entry) => entry.body).join('\n');
      expect(text, `${lab.id} runs unzip`).not.toMatch(/\bunzip\b/);
      expect(text, `${lab.id} runs git checkout`).not.toMatch(/git checkout/);
    }
  });

  it('states one access rule, the same line on every lab', () => {
    const lines = labs.map((lab) => lab.prerequisites.filter((line) => /GitHub/.test(line)));
    for (const found of lines) expect(found).toHaveLength(1);
    expect(new Set(lines.flat()).size).toBe(1);
    expect(lines[0][0]).toMatch(/invited/);
    expect(LAB_ACCESS_RULE).toMatch(/invited/);
    // About signing in with GitHub only, so it holds when guest sessions are on.
    expect(LAB_ACCESS_RULE).toMatch(/^Signing in with GitHub /);
    expect(lines[0][0]).toMatch(/^To sign in with GitHub /);
    expect(`${LAB_ACCESS_RULE} ${lines[0][0]}`).not.toMatch(/\bonly\b/);
    // Neither sentence names the organisation or the team behind the invitation.
    expect(`${LAB_ACCESS_RULE} ${lines[0][0]}`).not.toMatch(/HybridCloudWorks|lab-learners/);
  });

  it('says all three things the sign-in asks GitHub for, and promises no more', () => {
    // The profile, the membership and the email address, in a visitor's words.
    expect(LAB_SIGN_IN_PERMISSIONS).toMatch(/your profile/);
    expect(LAB_SIGN_IN_PERMISSIONS).toMatch(/your email address/);
    expect(LAB_SIGN_IN_PERMISSIONS).toMatch(/organization and team membership/);
    expect(LAB_SIGN_IN_PERMISSIONS).toMatch(/never asks for access to your repositories/);
    expect(LAB_SIGN_IN_PERMISSIONS).not.toMatch(/\bscope\b|\bonly\b/);
  });

  it('points the landing-zone lab at the folder init really fills', () => {
    // The lab image sets TF_DATA_DIR, so nothing lands in the lab folder's own .terraform.
    const dockerfile = readFileSync(join(process.cwd(), '..', 'lab-image', 'Dockerfile'), 'utf8');
    expect(dockerfile).toContain('TF_DATA_DIR=/tmp/run/.terraform');
    const text = labById('landing-zone-builder-output')
      .steps.map((entry) => entry.body)
      .join('\n');
    expect(text).toContain('`/tmp/run/.terraform`');
    expect(text).not.toContain('`.terraform/`');
  });

  it('works the labs’ length out from the rows it lists', () => {
    const minutes = availableLabs.map((lab) => lab.estimatedMinutes);
    expect(labDurationLabel()).toBe(
      `${Math.min(...minutes)} to ${Math.max(...minutes)} minutes each`
    );
    expect(labDurationLabel([{ estimatedMinutes: 20 }, { estimatedMinutes: 20 }])).toBe(
      '20 minutes each'
    );
    expect(labDurationLabel([])).toBeNull();
  });

  it('filters by provider, and groups the index by it', () => {
    expect(labsForProvider('terraform').map((lab) => lab.id)).toEqual([
      'landing-zone-builder-output',
      'terraform-validate-walkthrough',
    ]);
    expect(labsForProvider('azure').map((lab) => lab.id)).toEqual(['landing-zone-builder-output']);
    expect(labsForProvider('ansible').map((lab) => lab.id)).toEqual([
      'ansible-syntax-check-walkthrough',
    ]);
    // A provider whose only lab is held back lists none.
    for (const provider of ['aws', 'gcp', 'vmware', 'docker']) {
      expect(labsForProvider(provider)).toEqual([]);
    }
    // The index prints each lab once, under its home provider.
    expect(
      labsByProvider().map((group) => [group.provider, group.labs.map((lab) => lab.id)])
    ).toEqual([
      ['azure', ['landing-zone-builder-output']],
      ['terraform', ['terraform-validate-walkthrough']],
      ['ansible', ['ansible-syntax-check-walkthrough']],
    ]);
    expect(providersWithLabs()).toEqual(['azure', 'terraform', 'ansible']);
  });

  it('names only the files the Landing Zone Builder really downloads (#1590)', () => {
    // The lab walks a learner through the builder's own zip, so a file it
    // names that the builder does not write is a step that cannot be followed.
    const text = labById('landing-zone-builder-output')
      .steps.map((s) => s.body)
      .join('\n');
    // python3's zipfile, because the lab image carries no unzip.
    expect(text).toContain(`python3 -m zipfile -e ${ZIP_NAME} `);
    const emitted = emitFiles(DEFAULT_STATE).map((f) => f.path);
    const named = [...text.matchAll(/`([\w.-]+\.(?:tf|tfvars\.example|md))`/g)].map(([, n]) => n);
    expect(named.length).toBeGreaterThan(0);
    for (const name of named) expect(emitted).toContain(name);
  });

  it('knows each lab’s home provider', () => {
    expect(primaryProvider(labById('landing-zone-builder-output'))).toBe('azure');
    expect(primaryProvider(labById('terraform-validate-walkthrough'))).toBe('terraform');
  });

  it('points at its articles once each, once they are published', () => {
    // A set naming all three, as the manifest will once the owner publishes them.
    const all = new Set(labs.flatMap((lab) => lab.articleSlugs).map(articlePath));
    const articles = allLabArticles(all);
    expect(articles.map(articlePath)).toEqual([
      '/azure/blog/build-a-landing-zone-you-can-read',
      '/terraform/blog/follow-along-in-one-container',
      '/terraform/blog/let-an-agent-explain-it',
    ]);
    for (const entry of labs.flatMap((lab) => lab.articleSlugs)) {
      expect(VALID_PROVIDERS).toContain(entry.provider);
      expect(entry.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(isNonEmptyString(entry.title)).toBe(true);
    }
  });
});

describe('publishedArticles (#1616)', () => {
  const entries = labs.flatMap((lab) => lab.articleSlugs);

  it('reads the published pages from the content manifest the build uses', () => {
    expect([...PUBLISHED_ROUTES]).toEqual(manifest.routes);
  });

  it('keeps only the articles whose page the site builds', () => {
    // Since #1613 an address with no page answers 404, so an unpublished
    // article is left off rather than linked.
    const one = new Set(['/terraform/blog/let-an-agent-explain-it']);
    expect(publishedArticles(entries, one).map(articlePath)).toEqual(
      entries.map(articlePath).filter((path) => path === '/terraform/blog/let-an-agent-explain-it')
    );
    expect(publishedArticles(entries, new Set())).toEqual([]);
  });

  it('lists exactly the ones the manifest has, by default', () => {
    // Worked out from the manifest rather than written down, so the daily
    // manifest pull request does not fail this test the day an article is
    // published. On 2026-11-09 the manifest had none of the three.
    const expected = entries.filter((entry) => manifest.routes.includes(articlePath(entry)));
    expect(publishedArticles(entries)).toEqual(expected);
  });
});

describe('labLauncherUrl', () => {
  it('opens the lab launcher on Coder’s name, told which lab', () => {
    for (const lab of labs) {
      expect(labLauncherUrl(lab)).toBe(
        `https://coder.lab.hybridcloudworks.com/_hcw/lab/?lab=${lab.id}`
      );
    }
  });

  it('encodes an id that is not a plain query value', () => {
    expect(labLauncherUrl({ id: 'x&y=z' })).toBe(`${CODER_ORIGIN}/_hcw/lab/?lab=x%26y%3Dz`);
  });

  it('keeps the launcher’s path in step with the Caddy route that serves it', () => {
    // The route is lab-host's to change; if it moves, every pane would load
    // a Coder page that does not exist instead of the launcher.
    expect(labHostFile('ansible/roles/coder/templates/10-coder.caddy.j2')).toContain(
      `  path ${LAB_LAUNCHER_PATH}*\n`
    );
  });
});

describe('the pane page and its sign-in (#751, ADR 0033 routes)', () => {
  it('gives every lab a pane page under each of its providers, and one under the index', () => {
    for (const lab of labs) {
      for (const provider of lab.providers) {
        expect(labPanePath(provider, lab.id)).toBe(`/${provider}/education/labs/${lab.id}`);
      }
      expect(labPanePath(null, lab.id)).toBe(`/education/labs/${lab.id}`);
    }
    expect(labPanePath('azure', 'a/b?c')).toBe('/azure/education/labs/a%2Fb%3Fc');
    expect(labPanePath(null, 'a/b?c')).toBe('/education/labs/a%2Fb%3Fc');
  });

  it('gives every provider a list, and the index its own', () => {
    expect(labsPath('terraform')).toBe('/terraform/education/labs');
    expect(labsPath()).toBe('/education/labs');
    expect(labsPath(null)).toBe('/education/labs');
  });

  it('finds a lab by id, and nothing for an id the catalogue does not have', () => {
    for (const lab of labs) expect(labById(lab.id)).toBe(lab);
    expect(labById('no-such-lab')).toBeNull();
    expect(labById(undefined)).toBeNull();
  });

  it('starts GitHub sign-in at the one path #750 lets through at the top level', () => {
    expect(CODER_GITHUB_SIGN_IN_PATH).toBe('/api/v2/users/oauth2/github/callback');
    expect(coderSignInUrl()).toBe(
      'https://coder.lab.hybridcloudworks.com/api/v2/users/oauth2/github/callback?redirect=%2F'
    );
  });

  it('keeps the sign-in path in step with the Caddy exemption it relies on', () => {
    // #750's exemption is lab-host's to change; if it moves, this page's
    // sign-in tab would be redirected before GitHub is ever reached.
    const caddy = labHostFile('ansible/roles/coder/templates/10-coder.caddy.j2');
    expect(caddy).toContain(`path ${CODER_GITHUB_SIGN_IN_PATH}\n`);
  });

  it('names the apps origin one label below Coder, and nothing broader', () => {
    expect(CODER_APPS_ORIGIN).toBe(CODER_ORIGIN.replace('https://', 'https://*.'));
  });
});

describe('RUN_LOCALLY_COMMANDS', () => {
  it('is PowerShell then bash, with the exact lines the page prints', () => {
    expect(RUN_LOCALLY_COMMANDS.map((entry) => entry.shell)).toEqual(['PowerShell', 'bash']);
    expect(RUN_LOCALLY_COMMANDS[0].command).toBe(
      'docker run --rm -it -v ${PWD}:/workspace hybridcloudworks/hcw-lab:latest'
    );
    expect(RUN_LOCALLY_COMMANDS[1].command).toBe(
      'docker run --rm -it -v "$PWD":/workspace hybridcloudworks/hcw-lab:latest'
    );
  });

  it('carries no comment inside a command', () => {
    for (const { command } of RUN_LOCALLY_COMMANDS) {
      expect(command).not.toMatch(/#/);
      expect(command).not.toMatch(/\n/);
    }
  });
});

// The runner checks each Terraform sample with the lab image's Terraform, the
// same one the Landing Zone packs are held to, so a sample states the packs'
// rule. They said ">= 1.9" with nothing saying why until #1864.
describe('the Terraform samples’ version rule (#1864)', () => {
  const terraformSamples = labs
    .filter((lab) => lab.validation?.jobType === 'terraform-validate')
    .map((lab) => [lab.id, lab.validation.samplePayload]);

  it('finds the samples it checks', () => {
    expect(terraformSamples.length).toBeGreaterThanOrEqual(6);
  });

  it.each(terraformSamples)('%s states the packs’ rule', (_name, payload) => {
    expect(payload.match(/required_version\s*=\s*"[^"]*"/g)).toEqual([
      `required_version = "${TERRAFORM_REQUIRED_VERSION}"`,
    ]);
  });
});
