/**
 * The certification editor's Study guide link (#1984). What must hold:
 *
 *   - the box has a visible label tied to it, and one line under it that
 *     says what the link is for, read with the box;
 *   - it opens on the link the certification stores, and empty for one that
 *     stores none;
 *   - a save sends the link without the spaces around it, sends `null` for
 *     an empty box (which clears a stored link), and never sends `undefined`
 *     or leaves the field out;
 *   - a link that is not a whole https:// address, or is too long, is
 *     refused beside the box in the server's own words, and nothing is sent;
 *   - what the editor sends is what the server's own check accepts.
 *
 * The link's rule itself is tested against the server's in
 * lib/studyGuideLink.test.js.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

import CertEditor, { buildPayload, initialForm } from './CertEditor';
import {
  CERTIFICATION_FIELDS,
  validateCertification,
} from '../../../../../functions/src/lib/admin-crud/certification-rules.js';
import { validateCertForm } from './certValidation';

const postJSON = vi.fn();
const sendJSON = vi.fn();
const toast = vi.fn();
vi.mock('@/lib/api', () => ({
  postJSON: (...args) => postJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));
// The pieces box under a saved certification has tests of its own.
vi.mock('./CertPipeline', () => ({ default: () => null }));

beforeEach(() => {
  postJSON.mockReset().mockResolvedValue({ id: 'new-id' });
  sendJSON.mockReset().mockResolvedValue({ success: true });
  toast.mockReset();
});

const GUIDE = 'https://example.com/study-guides/ex-100';
const STORED = {
  _docId: 'cert-1',
  name: 'Example Certification One',
  code: 'EX-100',
  issuer: 'Example Vendor',
  verifyUrl: 'https://example.com/verify/one',
  learnUrl: 'https://example.com/learn/one',
  studyGuideUrl: GUIDE,
  display: true,
  certState: true,
  featured: false,
  display_order: 2,
};
// As every certification stored before the field existed.
const { studyGuideUrl: _none, ...WITHOUT } = STORED;

const LABEL = 'Study guide link';
const box = () => screen.getByRole('textbox', { name: LABEL });
const openEditor = (cert, onSaved = vi.fn()) =>
  render(<CertEditor cert={cert} allCerts={[]} onClose={vi.fn()} onSaved={onSaved} />);
const pressSave = (name = 'Save') =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
/** The body of the one PATCH the editor sent. */
const patched = () => {
  expect(sendJSON).toHaveBeenCalledTimes(1);
  const [[route, method, body]] = sendJSON.mock.calls;
  expect([route, method]).toEqual(['cms/certifications/cert-1', 'PATCH']);
  return body;
};

describe('the Study guide link box', () => {
  it('has a visible label tied to it, and a one-line hint that is read with it', () => {
    openEditor(STORED);
    const label = screen.getByText(LABEL);
    expect(label.tagName).toBe('LABEL');
    expect(label).toHaveAttribute('for', box().id);
    expect(box()).toHaveAccessibleDescription(
      'The page that lists the exam’s weighted skill areas. A study guide run reads it.'
    );
    expect(box()).not.toHaveAttribute('aria-invalid');
  });

  it('sits with the other links, after the provider’s Learn page and before the badge image', () => {
    openEditor(STORED);
    const ids = [...document.querySelectorAll('input[id^="cert-"]')].map((input) => input.id);
    const at = (id) => ids.indexOf(id);
    expect(at('cert-verify-url')).toBeGreaterThan(-1);
    expect(at('cert-learn-url')).toBeGreaterThan(at('cert-verify-url'));
    expect(at('cert-study-guide-url')).toBe(at('cert-learn-url') + 1);
    expect(at('cert-image-url')).toBeGreaterThan(at('cert-study-guide-url'));
  });

  it('opens on the link the certification stores, and empty for one that stores none', () => {
    const first = openEditor(STORED);
    expect(box()).toHaveValue(GUIDE);
    first.unmount();
    openEditor(WITHOUT);
    expect(box()).toHaveValue('');
    expect(initialForm({}).studyGuideUrl).toBe('');
    // Anything stored that is not text is shown as an empty box, never as "null" or "undefined".
    for (const stored of [null, undefined, 42, {}]) {
      expect(initialForm({ ...STORED, studyGuideUrl: stored }).studyGuideUrl).toBe('');
    }
  });
});

describe('saving the Study guide link', () => {
  it('sends the stored link back unchanged when the box was not touched', async () => {
    openEditor(STORED);
    await pressSave();
    expect(patched().studyGuideUrl).toBe(GUIDE);
  });

  it('sends a typed link without the spaces around it, and hands the saved row back with it', async () => {
    const onSaved = vi.fn();
    openEditor(WITHOUT, onSaved);
    fireEvent.change(box(), { target: { value: `  ${GUIDE}  ` } });
    await pressSave();
    expect(patched().studyGuideUrl).toBe(GUIDE);
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ studyGuideUrl: GUIDE }));
  });

  it('sends null for an emptied box, which clears the stored link', async () => {
    openEditor(STORED);
    fireEvent.change(box(), { target: { value: '   ' } });
    await pressSave();
    const body = patched();
    expect(body.studyGuideUrl).toBeNull();
    expect(validateCertification(body).error).toBeUndefined();
  });

  it('names the field with null, never undefined and never left out, for a certification that has none', async () => {
    openEditor(WITHOUT);
    await pressSave();
    const body = patched();
    expect(Object.hasOwn(body, 'studyGuideUrl')).toBe(true);
    expect(body.studyGuideUrl).toBeNull();
    // What goes over the wire: the field is there, as null.
    expect(JSON.parse(JSON.stringify(body))).toHaveProperty('studyGuideUrl', null);
    for (const value of Object.values(body)) expect(value).not.toBeUndefined();
  });

  it('sends it on a new certification too', async () => {
    openEditor({});
    fireEvent.change(screen.getByLabelText('Name *'), {
      target: { value: 'Example Certification Two' },
    });
    fireEvent.change(box(), { target: { value: GUIDE } });
    await pressSave('Add');
    expect(postJSON).toHaveBeenCalledWith(
      'cms/certifications',
      expect.objectContaining({ name: 'Example Certification Two', studyGuideUrl: GUIDE })
    );
  });

  it('sends only a field the server accepts, with a value its own check passes', () => {
    const payload = buildPayload({ ...initialForm(STORED), studyGuideUrl: ` ${GUIDE} ` });
    expect(CERTIFICATION_FIELDS).toContain('studyGuideUrl');
    expect(Object.keys(payload).filter((key) => !CERTIFICATION_FIELDS.includes(key))).toEqual([]);
    const checked = validateCertification(payload);
    expect(checked.error).toBeUndefined();
    expect(checked.value.studyGuideUrl).toBe(GUIDE);
  });
});

describe('a Study guide link the server would refuse', () => {
  it.each([
    ['an http:// address', 'http://example.com/study-guides/ex-100', 'Must be an https:// URL.'],
    ['text that is not an address', 'the study guide', 'Must be an https:// URL.'],
    ['an address with a space in it', 'https://example.com/a guide', 'Must be an https:// URL.'],
    [
      'an address that is too long',
      `https://example.com/${'a'.repeat(2048)}`,
      'Must be 2048 characters or fewer.',
    ],
  ])('is refused beside the box and nothing is sent: %s', async (_, typed, message) => {
    openEditor(STORED);
    fireEvent.change(box(), { target: { value: typed } });
    await pressSave();
    expect(sendJSON).not.toHaveBeenCalled();
    expect(box()).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    // The reason and the hint are both read with the box.
    expect(box()).toHaveAccessibleDescription(new RegExp(`^${message.replace(/[.]/g, '\\.')}`));
    expect(box()).toHaveAccessibleDescription(/weighted skill areas/);
    // The server would have said the same, with the field's name in front.
    const refused = validateCertification({ name: 'Example', studyGuideUrl: typed }).error;
    expect(refused).toBe(`studyGuideUrl m${message.slice(1, -1)}`);
  });

  it('clears the reason as soon as the box is typed in again, and then saves', async () => {
    openEditor(STORED);
    fireEvent.change(box(), { target: { value: 'http://example.com/guide' } });
    await pressSave();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    fireEvent.change(box(), { target: { value: GUIDE } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await pressSave();
    expect(patched().studyGuideUrl).toBe(GUIDE);
  });

  it('is the only field with a problem when everything else is in order', () => {
    const form = { ...initialForm(STORED), studyGuideUrl: 'http://example.com/guide' };
    expect(validateCertForm(form)).toEqual({ studyGuideUrl: 'Must be an https:// URL.' });
    expect(validateCertForm({ ...form, studyGuideUrl: GUIDE })).toEqual({});
    expect(validateCertForm({ ...form, studyGuideUrl: '' })).toEqual({});
  });
});
