/**
 * The study guide form's rules for a picked certification (#1984). What must
 * hold: the platform is set only when the certification's technology says
 * exactly which one it is; a pick fills the exam code and the title; a
 * certification with no exam code still fills the rest and never leaves
 * another one's code behind; the study guide link is never touched; and
 * nothing is ever filled with "undefined".
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api', () => ({ getJSON: vi.fn(), postJSON: vi.fn(), sendJSON: vi.fn() }));

const { GENERATE_PLATFORMS } = await import('@/lib/listenAndLearn');
const { CERTIFICATION_FIELDS, NOTHING_PICKED, formWithPickedCertification, platformForTechnology } =
  await import('./generateForm');

const EMPTY = { platform: 'azure', examCode: '', studyGuideUrl: '', certTitle: '' };

const CERT = {
  id: 'cert-1',
  title: 'Example Certification One',
  date: '2026-01-10',
  url: 'https://example.com/verify/one',
  technology: 'Amazon Web Services',
  examCode: 'EX-100',
};
const NO_CODE = {
  id: 'cert-2',
  title: 'Example Certification Two',
  date: null,
  url: null,
  technology: 'Example Vendor',
  examCode: '',
};
// As a server from before extra fields answers: no `examCode` on the row at all.
const OLDER_SERVER = {
  id: 'cert-3',
  title: 'Example Certification Three',
  date: null,
  url: null,
  technology: '',
};

describe('platformForTechnology', () => {
  it('answers only platforms the form offers', () => {
    expect(GENERATE_PLATFORMS).toEqual(['azure', 'aws']);
  });

  it.each([
    ['azure', 'azure'],
    ['Azure', 'azure'],
    ['aws', 'aws'],
    ['AWS', 'aws'],
    ['  aws  ', 'aws'],
    ['Microsoft', 'azure'],
    ['microsoft', 'azure'],
    ['Amazon Web Services', 'aws'],
    ['Amazon', 'aws'],
  ])('reads %j as %s', (technology, platform) => {
    expect(platformForTechnology(technology)).toBe(platform);
  });

  it.each([
    // A longer name is not matched by a part of it.
    'Microsoft Azure',
    'AWS Training',
    // An issuer the site knows, whose vendor the form does not offer.
    'Google Cloud',
    'HashiCorp',
    // An issuer the site does not know.
    'Example Vendor',
    '',
    null,
    undefined,
  ])('cannot tell a platform from %j, so it answers none', (technology) => {
    expect(platformForTechnology(technology)).toBe('');
  });
});

describe('formWithPickedCertification', () => {
  it('asks the server for the exam code and nothing else', () => {
    expect(CERTIFICATION_FIELDS).toEqual(['examCode']);
  });

  it('fills the exam code, the title and the platform, and says so', () => {
    expect(formWithPickedCertification(EMPTY, NOTHING_PICKED, CERT)).toEqual({
      form: {
        platform: 'aws',
        examCode: 'EX-100',
        studyGuideUrl: '',
        certTitle: 'Example Certification One',
      },
      wrote: { examCode: 'EX-100', certTitle: 'Example Certification One' },
      note: 'Filled from the certification: exam code, title, platform.',
    });
  });

  it('never fills the study guide link, and keeps one already typed', () => {
    const typed = { ...EMPTY, studyGuideUrl: 'https://example.com/a-study-guide' };
    const after = formWithPickedCertification(typed, NOTHING_PICKED, CERT);
    expect(after.form.studyGuideUrl).toBe('https://example.com/a-study-guide');
    // The row's own link is the page that proves the certification, not a study guide.
    expect(JSON.stringify(after)).not.toContain(CERT.url);
  });

  it('leaves the platform as the owner set it when the technology does not say which it is', () => {
    const onAws = { ...EMPTY, platform: 'aws' };
    const after = formWithPickedCertification(onAws, NOTHING_PICKED, NO_CODE);
    expect(after.form.platform).toBe('aws');
    expect(after.note).toBe('Filled from the certification: title. No exam code came with it.');
  });

  it('fills the title of a certification with no exam code, and leaves a code the owner typed', () => {
    const typed = { ...EMPTY, examCode: 'MY-001' };
    const after = formWithPickedCertification(typed, NOTHING_PICKED, NO_CODE);
    expect(after.form.examCode).toBe('MY-001');
    expect(after.form.certTitle).toBe('Example Certification Two');
  });

  it('does not leave the first certification’s code beside a second one that has none', () => {
    const first = formWithPickedCertification(EMPTY, NOTHING_PICKED, CERT);
    const second = formWithPickedCertification(first.form, first.wrote, NO_CODE);
    expect(second.form.examCode).toBe('');
    expect(second.form.certTitle).toBe('Example Certification Two');
    // The platform the first pick chose stays: nothing says it is wrong.
    expect(second.form.platform).toBe('aws');
  });

  it('fills what it can from a server that sends no exam code, and never writes "undefined"', () => {
    const typed = { ...EMPTY, examCode: 'MY-001' };
    const after = formWithPickedCertification(typed, NOTHING_PICKED, OLDER_SERVER);
    expect(after.form).toEqual({
      platform: 'azure',
      examCode: 'MY-001',
      studyGuideUrl: '',
      certTitle: 'Example Certification Three',
    });
    expect(after.wrote).toEqual({ examCode: '', certTitle: 'Example Certification Three' });
    expect(JSON.stringify(after)).not.toContain('undefined');
    for (const value of Object.values(after.form)) expect(typeof value).toBe('string');
  });

  it('does not write the server’s stand-in name for a certification with no name of its own', () => {
    const unnamed = { ...CERT, id: 'cert-9', title: 'Certification cert-9' };
    const after = formWithPickedCertification(EMPTY, NOTHING_PICKED, unnamed);
    expect(after.form.certTitle).toBe('');
    expect(after.note).toBe('Filled from the certification: exam code, platform.');
  });

  it('keeps the form to its four fields, which is what a run is started with', () => {
    const after = formWithPickedCertification(EMPTY, NOTHING_PICKED, CERT);
    expect(Object.keys(after.form)).toEqual(['platform', 'examCode', 'studyGuideUrl', 'certTitle']);
  });
});
