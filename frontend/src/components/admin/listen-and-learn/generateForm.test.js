/**
 * The study guide form's rules for a picked certification (#1984). What must
 * hold: the platform is told only when the certification's technology says
 * exactly which one it is; a pick fills the exam code, the title and the
 * platform where the owner has not typed or chosen their own, and never
 * replaces what the owner did; the line it answers says what was filled and
 * what was left; a certification with no exam code still fills the rest and
 * never leaves another one's code behind; the study guide link is never
 * touched; and nothing is ever filled with "undefined".
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api', () => ({ getJSON: vi.fn(), postJSON: vi.fn(), sendJSON: vi.fn() }));

const { GENERATE_PLATFORMS } = await import('@/lib/listenAndLearn');
const {
  CERTIFICATION_FIELDS,
  EMPTY_GENERATE_FORM,
  NOTHING_PICKED,
  formWithPickedCertification,
  platformForTechnology,
  wroteAfterOwnChange,
} = await import('./generateForm');

const EMPTY = EMPTY_GENERATE_FORM;

const CERT = {
  id: 'cert-1',
  title: 'Example Certification One',
  date: '2026-01-10',
  url: 'https://example.com/verify/one',
  technology: 'Amazon Web Services',
  examCode: 'EX-100',
};
const SECOND_CERT = {
  id: 'cert-4',
  title: 'Example Certification Four',
  date: '2026-03-01',
  url: null,
  technology: 'Microsoft',
  examCode: 'EX-400',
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

describe('formWithPickedCertification: a pick into an untouched form', () => {
  it('asks the server for the exam code and nothing else', () => {
    expect(CERTIFICATION_FIELDS).toEqual(['examCode']);
  });

  it('opens on azure, with empty boxes', () => {
    expect(EMPTY).toEqual({ platform: 'azure', examCode: '', studyGuideUrl: '', certTitle: '' });
  });

  it('fills the exam code, the title and the platform, and says so', () => {
    expect(formWithPickedCertification(EMPTY, NOTHING_PICKED, CERT)).toEqual({
      form: {
        platform: 'aws',
        examCode: 'EX-100',
        studyGuideUrl: '',
        certTitle: 'Example Certification One',
      },
      wrote: { examCode: 'EX-100', certTitle: 'Example Certification One', platform: 'aws' },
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

  it('leaves the platform out of the pick when the technology does not say which it is', () => {
    const after = formWithPickedCertification(EMPTY, NOTHING_PICKED, NO_CODE);
    expect(after.form.platform).toBe('azure');
    expect(after.wrote.platform).toBe(NOTHING_PICKED.platform);
    expect(after.note).toBe('Filled from the certification: title. No exam code came with it.');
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

describe('formWithPickedCertification: a pick never replaces what the owner typed or chose', () => {
  /** The form and the note after the owner changes one box by hand. */
  const ownChange = (state, name, value) => ({
    form: { ...state.form, [name]: value },
    wrote: wroteAfterOwnChange(state.wrote, name),
  });
  const untouched = { form: EMPTY, wrote: NOTHING_PICKED };
  const pick = (state, row) => formWithPickedCertification(state.form, state.wrote, row);

  it('leaves a typed exam code and a typed title as they are, and says so', () => {
    let state = ownChange(untouched, 'examCode', 'MY-001');
    state = ownChange(state, 'certTitle', 'My own title');
    const after = pick(state, CERT);
    expect(after.form).toMatchObject({ examCode: 'MY-001', certTitle: 'My own title' });
    expect(after.form.platform).toBe('aws');
    expect(after.note).toBe(
      'Filled from the certification: platform. Left as you had it: exam code, title.'
    );
    expect(after.wrote).toEqual({ examCode: '', certTitle: '', platform: 'aws' });
  });

  it('leaves a platform the owner chose, even back to the one the form opened on', () => {
    const chosen = ownChange(ownChange(untouched, 'platform', 'aws'), 'platform', 'azure');
    const after = pick(chosen, CERT);
    expect(after.form.platform).toBe('azure');
    expect(after.note).toBe(
      'Filled from the certification: exam code, title. Left as you had it: platform.'
    );
  });

  it('replaces what a first pick wrote, the platform too, when a second is picked', () => {
    const second = pick(pick(untouched, CERT), SECOND_CERT);
    expect(second.form).toEqual({
      platform: 'azure',
      examCode: 'EX-400',
      studyGuideUrl: '',
      certTitle: 'Example Certification Four',
    });
  });

  it('keeps a box the owner changed after a first pick when a second is picked', () => {
    const edited = ownChange(pick(untouched, CERT), 'examCode', 'EX-100-B');
    const second = pick(edited, SECOND_CERT);
    expect(second.form.examCode).toBe('EX-100-B');
    expect(second.form.certTitle).toBe('Example Certification Four');
  });

  it('treats a box as the owner’s once they type in it, even the very words a pick wrote', () => {
    const retyped = ownChange(pick(untouched, CERT), 'examCode', 'EX-100');
    expect(pick(retyped, SECOND_CERT).form.examCode).toBe('EX-100');
  });
});

describe('formWithPickedCertification: a certification with no exam code', () => {
  it('fills the title, and leaves a code the owner typed', () => {
    const typed = { ...EMPTY, examCode: 'MY-001' };
    const wrote = wroteAfterOwnChange(NOTHING_PICKED, 'examCode');
    const after = formWithPickedCertification(typed, wrote, NO_CODE);
    expect(after.form.examCode).toBe('MY-001');
    expect(after.form.certTitle).toBe('Example Certification Two');
    expect(after.note).toBe('Filled from the certification: title. Left as you had it: exam code.');
  });

  it('does not leave the first certification’s code beside a second one that has none', () => {
    const first = formWithPickedCertification(EMPTY, NOTHING_PICKED, CERT);
    const second = formWithPickedCertification(first.form, first.wrote, NO_CODE);
    expect(second.form.examCode).toBe('');
    expect(second.form.certTitle).toBe('Example Certification Two');
    // The platform the first pick chose stays: nothing says it is wrong.
    expect(second.form.platform).toBe('aws');
    expect(second.note).toBe('Filled from the certification: title. No exam code came with it.');
  });

  it('fills what it can from a server that sends no exam code, and never writes "undefined"', () => {
    const after = formWithPickedCertification(EMPTY, NOTHING_PICKED, OLDER_SERVER);
    expect(after.form).toEqual({
      platform: 'azure',
      examCode: '',
      studyGuideUrl: '',
      certTitle: 'Example Certification Three',
    });
    expect(after.wrote).toEqual({
      examCode: '',
      certTitle: 'Example Certification Three',
      platform: 'azure',
    });
    expect(JSON.stringify(after)).not.toContain('undefined');
    for (const value of Object.values(after.form)) expect(typeof value).toBe('string');
  });
});
