/**
 * The study guide link's rule in this build, held to the server's (#1984).
 * What must hold: the browser accepts exactly the links the server stores
 * and offers (`studyGuideLink` in functions/src/lib/admin-crud/cert-values.js)
 * and refuses exactly the ones the save route refuses, with the same
 * sentence less the field's name (certification-rules.js); the limit is the
 * server's; and an empty box is not a problem.
 *
 * Both server files are on the frontend row's list in
 * .github/workflows/ci.yml.
 */
import { describe, expect, it } from 'vitest';
import {
  STUDY_GUIDE_URL_MAX_CHARS as SERVER_MAX_CHARS,
  studyGuideLink as serverStudyGuideLink,
} from '../../../functions/src/lib/admin-crud/cert-values.js';
import { validateCertification } from '../../../functions/src/lib/admin-crud/certification-rules.js';
import {
  NOT_HTTPS_MESSAGE,
  STUDY_GUIDE_URL_MAX_CHARS,
  TOO_LONG_MESSAGE,
  studyGuideLink,
  studyGuideLinkProblem,
} from './studyGuideLink';

/** A link of exactly `length` characters. */
const linkOf = (length) =>
  `https://example.com/${'a'.repeat(length - 'https://example.com/'.length)}`;

/** Links and things that are not links, each as the owner could type or a server could send it. */
const CASES = [
  'https://example.com/study-guide',
  '  https://example.com/study-guide  ',
  'https://example.com/study-guides/ex-100?view=skills#areas',
  'http://example.com/study-guide',
  'HTTPS://example.com/study-guide',
  'Https://example.com/study-guide',
  'https://example.com/a study guide',
  'https://',
  'example.com/study-guide',
  '/study-guides/ex-100',
  'ftp://example.com/study-guide',
  'javascript:alert(1)',
  'a study guide',
  linkOf(STUDY_GUIDE_URL_MAX_CHARS),
  linkOf(STUDY_GUIDE_URL_MAX_CHARS + 1),
  `  ${linkOf(STUDY_GUIDE_URL_MAX_CHARS)}  `,
];

/** What the server's save route says about a certification with this link. */
const serverSays = (studyGuideUrl) =>
  validateCertification({ name: 'Example Certification', studyGuideUrl }).error || '';

describe('the study guide link rule', () => {
  it('has the server’s limit', () => {
    expect(STUDY_GUIDE_URL_MAX_CHARS).toBe(SERVER_MAX_CHARS);
    expect(STUDY_GUIDE_URL_MAX_CHARS).toBe(2048);
  });

  it.each(CASES)('answers what the server answers for %j', (value) => {
    expect(studyGuideLink(value)).toBe(serverStudyGuideLink(value));
  });

  it.each(CASES)('refuses what the save route refuses, in the same words, for %j', (value) => {
    const problem = studyGuideLinkProblem(value);
    // The server names the field; the form shows the sentence beside it.
    const expected = problem
      ? `studyGuideUrl ${problem[0].toLowerCase()}${problem.slice(1, -1)}`
      : '';
    expect(serverSays(value)).toBe(expected);
  });

  it('says which of the two things is wrong', () => {
    expect(studyGuideLinkProblem('http://example.com/study-guide')).toBe(NOT_HTTPS_MESSAGE);
    expect(studyGuideLinkProblem('HTTPS://example.com/study-guide')).toBe(NOT_HTTPS_MESSAGE);
    expect(studyGuideLinkProblem(linkOf(STUDY_GUIDE_URL_MAX_CHARS + 1))).toBe(TOO_LONG_MESSAGE);
    expect(NOT_HTTPS_MESSAGE).toBe('Must be an https:// URL.');
    expect(TOO_LONG_MESSAGE).toBe('Must be 2048 characters or fewer.');
  });

  it('has nothing to say about an empty box, and the server stores none for it', () => {
    for (const value of ['', null, undefined]) {
      expect(studyGuideLinkProblem(value), JSON.stringify(value)).toBe('');
      expect(serverSays(value), JSON.stringify(value)).toBe('');
      expect(studyGuideLink(value)).toBe('');
    }
  });

  it('counts a box of spaces as empty, because the editor saves it as no link', () => {
    // The server would refuse the spaces themselves; the editor never sends
    // them (it trims, and sends null for nothing: CertEditor.test.jsx).
    expect(studyGuideLinkProblem('   ')).toBe('');
    expect(studyGuideLink('   ')).toBe('');
    expect(serverStudyGuideLink('   ')).toBe('');
  });

  it('answers no link for anything that is not text', () => {
    for (const value of [42, true, {}, ['https://example.com/study-guide']]) {
      expect(studyGuideLink(value), JSON.stringify(value)).toBe('');
      expect(serverStudyGuideLink(value)).toBe('');
    }
  });
});
