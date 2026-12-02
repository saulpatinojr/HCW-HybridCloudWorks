/**
 * The study guide form's rules for a picked certification (#1984). What must
 * hold: the platform is told only when the certification's technology says
 * exactly which one it is; a pick fills the exam code, the study guide link,
 * the title and the platform where the owner has not typed or chosen their
 * own, and never replaces what the owner did; the line it answers says what
 * was filled, what was left and what did not come with the pick; the study
 * guide link is the certification's own study guide link and never its
 * verify link, and only a whole https:// address is written; a certification
 * with no exam code or no link still fills the rest and never leaves another
 * one's code or link behind; and nothing is ever filled with "undefined".
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api', () => ({ getJSON: vi.fn(), postJSON: vi.fn(), sendJSON: vi.fn() }));

const { GENERATE_PLATFORMS } = await import('@/lib/listenAndLearn');
const {
  CERTIFICATION_FIELDS,
  EMPTY_GENERATE_FORM,
  LINK_REMOVED_WORDS,
  NOTHING_PICKED,
  formWithPickedCertification,
  platformForTechnology,
  wroteAfterOwnChange,
} = await import('./generateForm');

const EMPTY = EMPTY_GENERATE_FORM;

const GUIDE = 'https://example.com/study-guides/ex-100';
const SECOND_GUIDE = 'https://example.com/study-guides/ex-400';

const CERT = {
  id: 'cert-1',
  title: 'Example Certification One',
  date: '2026-01-10',
  url: 'https://example.com/verify/one',
  technology: 'Amazon Web Services',
  examCode: 'EX-100',
  studyGuideUrl: GUIDE,
};
const SECOND_CERT = {
  id: 'cert-4',
  title: 'Example Certification Four',
  date: '2026-03-01',
  url: null,
  technology: 'Microsoft',
  examCode: 'EX-400',
  studyGuideUrl: SECOND_GUIDE,
};
// A code and a verify link, and no study guide link stored.
const NO_GUIDE = {
  id: 'cert-5',
  title: 'Example Certification Five',
  date: '2026-04-01',
  url: 'https://example.com/verify/five',
  technology: 'Microsoft',
  examCode: 'EX-500',
  studyGuideUrl: '',
};
const NO_CODE = {
  id: 'cert-2',
  title: 'Example Certification Two',
  date: null,
  url: null,
  technology: 'Example Vendor',
  examCode: '',
  studyGuideUrl: '',
};
// As a server from before extra fields answers: no `examCode` and no `studyGuideUrl` on the row at all.
const OLDER_SERVER = {
  id: 'cert-3',
  title: 'Example Certification Three',
  date: null,
  url: 'https://example.com/verify/three',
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
  it('asks the server for the exam code and the study guide link, and nothing else', () => {
    expect(CERTIFICATION_FIELDS).toEqual(['examCode', 'studyGuideUrl']);
  });

  it('opens on azure, with empty boxes', () => {
    expect(EMPTY).toEqual({ platform: 'azure', examCode: '', studyGuideUrl: '', certTitle: '' });
  });

  it('fills the exam code, the study guide link, the title and the platform, and says so', () => {
    expect(formWithPickedCertification(EMPTY, NOTHING_PICKED, CERT)).toEqual({
      form: {
        platform: 'aws',
        examCode: 'EX-100',
        studyGuideUrl: GUIDE,
        certTitle: 'Example Certification One',
      },
      wrote: {
        examCode: 'EX-100',
        studyGuideUrl: GUIDE,
        certTitle: 'Example Certification One',
        platform: 'aws',
      },
      note: 'Filled from the certification: exam code, study guide link, title, platform.',
    });
  });

  it('leaves the platform out of the pick when the technology does not say which it is', () => {
    const after = formWithPickedCertification(EMPTY, NOTHING_PICKED, NO_CODE);
    expect(after.form.platform).toBe('azure');
    expect(after.wrote.platform).toBe(NOTHING_PICKED.platform);
    expect(after.note).toBe(
      'Filled from the certification: title. No exam code or study guide link came with it.'
    );
  });

  it('does not write the server’s stand-in name for a certification with no name of its own', () => {
    const unnamed = { ...CERT, id: 'cert-9', title: 'Certification cert-9' };
    const after = formWithPickedCertification(EMPTY, NOTHING_PICKED, unnamed);
    expect(after.form.certTitle).toBe('');
    expect(after.note).toBe(
      'Filled from the certification: exam code, study guide link, platform.'
    );
  });

  it('keeps the form to its four fields, which is what a run is started with', () => {
    const after = formWithPickedCertification(EMPTY, NOTHING_PICKED, CERT);
    expect(Object.keys(after.form)).toEqual(['platform', 'examCode', 'studyGuideUrl', 'certTitle']);
  });
});

describe('formWithPickedCertification: the study guide link', () => {
  it('is the certification’s own study guide link, never its verify link', () => {
    const after = formWithPickedCertification(EMPTY, NOTHING_PICKED, CERT);
    expect(after.form.studyGuideUrl).toBe(GUIDE);
    // The row's `url` is the page that proves the certification is held; a run started on it would fail.
    expect(JSON.stringify(after)).not.toContain(CERT.url);
  });

  it('is left empty, and said to be missing, for a certification that stores none', () => {
    const after = formWithPickedCertification(EMPTY, NOTHING_PICKED, NO_GUIDE);
    expect(after.form).toEqual({
      platform: 'azure',
      examCode: 'EX-500',
      studyGuideUrl: '',
      certTitle: 'Example Certification Five',
    });
    expect(after.note).toBe(
      'Filled from the certification: exam code, title, platform. No study guide link came with it.'
    );
    // Its verify link is not used in the study guide link's place.
    expect(JSON.stringify(after)).not.toContain(NO_GUIDE.url);
  });

  it('is not replaced when the owner typed one, and the line says it was left', () => {
    const typed = { ...EMPTY, studyGuideUrl: 'https://example.com/my-own-guide' };
    const wrote = wroteAfterOwnChange(NOTHING_PICKED, 'studyGuideUrl');
    const after = formWithPickedCertification(typed, wrote, CERT);
    expect(after.form.studyGuideUrl).toBe('https://example.com/my-own-guide');
    expect(after.wrote.studyGuideUrl).toBe('');
    expect(after.note).toBe(
      'Filled from the certification: exam code, title, platform. Left as you had it: study guide link.'
    );
  });

  it('keeps a typed link when the picked certification stores none, without saying none came', () => {
    const typed = { ...EMPTY, studyGuideUrl: 'https://example.com/my-own-guide' };
    const wrote = wroteAfterOwnChange(NOTHING_PICKED, 'studyGuideUrl');
    const after = formWithPickedCertification(typed, wrote, NO_GUIDE);
    expect(after.form.studyGuideUrl).toBe('https://example.com/my-own-guide');
    expect(after.note).toBe(
      'Filled from the certification: exam code, title, platform. Left as you had it: study guide link.'
    );
  });

  it('is replaced by the next certification’s when the first pick wrote it', () => {
    const first = formWithPickedCertification(EMPTY, NOTHING_PICKED, CERT);
    const second = formWithPickedCertification(first.form, first.wrote, SECOND_CERT);
    expect(second.form.studyGuideUrl).toBe(SECOND_GUIDE);
  });

  it('does not leave the first certification’s link beside a second one that stores none', () => {
    const first = formWithPickedCertification(EMPTY, NOTHING_PICKED, CERT);
    const second = formWithPickedCertification(first.form, first.wrote, NO_GUIDE);
    // Otherwise a run for EX-500 would read the study guide of EX-100.
    expect(second.form.studyGuideUrl).toBe('');
    expect(second.form.examCode).toBe('EX-500');
    // The line says the earlier link was taken out, not only that none came.
    expect(second.note).toBe(
      'Filled from the certification: exam code, title, platform. No study guide link came with it. The earlier link was removed.'
    );
    expect(LINK_REMOVED_WORDS).toBe('The earlier link was removed.');
  });

  it('says a link was removed only when the box held an earlier pick’s link', () => {
    // An empty box: nothing was there to remove.
    expect(formWithPickedCertification(EMPTY, NOTHING_PICKED, NO_GUIDE).note).not.toContain(
      LINK_REMOVED_WORDS
    );
    // The owner's own link: it is kept, so nothing was removed.
    const typed = { ...EMPTY, studyGuideUrl: 'https://example.com/my-own-guide' };
    const own = wroteAfterOwnChange(NOTHING_PICKED, 'studyGuideUrl');
    expect(formWithPickedCertification(typed, own, NO_GUIDE).note).not.toContain(
      LINK_REMOVED_WORDS
    );
    // An earlier pick's link replaced by the next certification's own: replaced, not removed.
    const first = formWithPickedCertification(EMPTY, NOTHING_PICKED, CERT);
    expect(formWithPickedCertification(first.form, first.wrote, SECOND_CERT).note).toBe(
      'Filled from the certification: exam code, study guide link, title, platform.'
    );
  });

  it.each([
    ['an http:// address', 'http://example.com/study-guides/ex-100'],
    ['an address with capitals in its start', 'HTTPS://example.com/study-guides/ex-100'],
    ['text that is not an address', 'the study guide'],
    ['a site path', '/study-guides/ex-100'],
    ['something that is not text', 42],
    ['an address that is too long', `https://example.com/${'a'.repeat(2048)}`],
  ])('is not written when the row carries %s, which a run would refuse', (_, studyGuideUrl) => {
    const after = formWithPickedCertification(EMPTY, NOTHING_PICKED, { ...CERT, studyGuideUrl });
    expect(after.form.studyGuideUrl).toBe('');
    expect(after.note).toBe(
      'Filled from the certification: exam code, title, platform. No study guide link came with it.'
    );
  });

  it('is written without the spaces around it', () => {
    const spaced = { ...CERT, studyGuideUrl: `  ${GUIDE}  ` };
    expect(formWithPickedCertification(EMPTY, NOTHING_PICKED, spaced).form.studyGuideUrl).toBe(
      GUIDE
    );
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
      'Filled from the certification: study guide link, platform. Left as you had it: exam code, title.'
    );
    expect(after.wrote).toEqual({
      examCode: '',
      studyGuideUrl: GUIDE,
      certTitle: '',
      platform: 'aws',
    });
  });

  it('leaves a platform the owner chose, even back to the one the form opened on', () => {
    const chosen = ownChange(ownChange(untouched, 'platform', 'aws'), 'platform', 'azure');
    const after = pick(chosen, CERT);
    expect(after.form.platform).toBe('azure');
    expect(after.note).toBe(
      'Filled from the certification: exam code, study guide link, title. Left as you had it: platform.'
    );
  });

  it('replaces what a first pick wrote, the link and the platform too, when a second is picked', () => {
    const second = pick(pick(untouched, CERT), SECOND_CERT);
    expect(second.form).toEqual({
      platform: 'azure',
      examCode: 'EX-400',
      studyGuideUrl: SECOND_GUIDE,
      certTitle: 'Example Certification Four',
    });
  });

  it('keeps a box the owner changed after a first pick when a second is picked', () => {
    let edited = ownChange(pick(untouched, CERT), 'examCode', 'EX-100-B');
    edited = ownChange(edited, 'studyGuideUrl', `${GUIDE}?view=skills`);
    const second = pick(edited, SECOND_CERT);
    expect(second.form.examCode).toBe('EX-100-B');
    expect(second.form.studyGuideUrl).toBe(`${GUIDE}?view=skills`);
    expect(second.form.certTitle).toBe('Example Certification Four');
  });

  it('treats a box as the owner’s once they type in it, even the very words a pick wrote', () => {
    let retyped = ownChange(pick(untouched, CERT), 'examCode', 'EX-100');
    retyped = ownChange(retyped, 'studyGuideUrl', GUIDE);
    const second = pick(retyped, SECOND_CERT);
    expect(second.form.examCode).toBe('EX-100');
    expect(second.form.studyGuideUrl).toBe(GUIDE);
  });
});

describe('formWithPickedCertification: a certification with no exam code', () => {
  it('fills the title, and leaves a code the owner typed', () => {
    const typed = { ...EMPTY, examCode: 'MY-001' };
    const wrote = wroteAfterOwnChange(NOTHING_PICKED, 'examCode');
    const after = formWithPickedCertification(typed, wrote, NO_CODE);
    expect(after.form.examCode).toBe('MY-001');
    expect(after.form.certTitle).toBe('Example Certification Two');
    expect(after.note).toBe(
      'Filled from the certification: title. Left as you had it: exam code. No study guide link came with it.'
    );
  });

  it('does not leave the first certification’s code beside a second one that has none', () => {
    const first = formWithPickedCertification(EMPTY, NOTHING_PICKED, CERT);
    const second = formWithPickedCertification(first.form, first.wrote, NO_CODE);
    expect(second.form.examCode).toBe('');
    expect(second.form.studyGuideUrl).toBe('');
    expect(second.form.certTitle).toBe('Example Certification Two');
    // The platform the first pick chose stays: nothing says it is wrong.
    expect(second.form.platform).toBe('aws');
    expect(second.note).toBe(
      'Filled from the certification: title. No exam code or study guide link came with it. The earlier link was removed.'
    );
  });

  it('fills what it can from a server that sends neither field, and never writes "undefined"', () => {
    const after = formWithPickedCertification(EMPTY, NOTHING_PICKED, OLDER_SERVER);
    expect(after.form).toEqual({
      platform: 'azure',
      examCode: '',
      studyGuideUrl: '',
      certTitle: 'Example Certification Three',
    });
    expect(after.wrote).toEqual({
      examCode: '',
      studyGuideUrl: '',
      certTitle: 'Example Certification Three',
      platform: 'azure',
    });
    expect(after.note).toBe(
      'Filled from the certification: title. No exam code or study guide link came with it.'
    );
    expect(JSON.stringify(after)).not.toContain('undefined');
    // Nor is the verify link, the only link such a row has, used in its place.
    expect(JSON.stringify(after)).not.toContain(OLDER_SERVER.url);
    for (const value of Object.values(after.form)) expect(typeof value).toBe('string');
  });

  it('fills the exam code from a server that knows it and not yet the study guide link', () => {
    const between = { ...OLDER_SERVER, examCode: 'EX-300' };
    const after = formWithPickedCertification(EMPTY, NOTHING_PICKED, between);
    expect(after.form.examCode).toBe('EX-300');
    expect(after.form.studyGuideUrl).toBe('');
    expect(after.note).toBe(
      'Filled from the certification: exam code, title. No study guide link came with it.'
    );
  });
});
