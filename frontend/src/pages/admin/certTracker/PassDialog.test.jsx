/**
 * **Mark as passed** and **Record a fail** (#2436, T4c): one request at a time,
 * the steps that can be unticked, the entry to pick when several match, the
 * links shown only when the record has them, and what an older server or a
 * record changed elsewhere looks like. Every value is made up.
 */
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import FailDialog from './FailDialog';
import PassDialog from './PassDialog';
import { CONFIDENTIALITY_LINE } from './resultModel';

const postJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: vi.fn(),
  postJSON: (...args) => postJSON(...args),
  sendJSON: vi.fn(),
}));

const TODAY = '2026-03-10';
const ITEM = {
  id: 'cert_tracker_1',
  etag: '"e1"',
  name: 'Example Cloud Associate',
  examCode: 'EX-100',
  status: 'scheduled',
  dates: { examDate: '2026-03-09' },
  vouchers: [{ id: 'v_1', label: 'Example voucher', status: 'live' }],
  study: {
    domains: [],
    resources: [],
    sparks: [{ id: 's_1', day: '2026-03-01', text: 'SPARK-SENTINEL' }],
  },
  notionUrl: '',
  ambassadorProgramId: null,
  certificationId: null,
};
const passed = (over = {}) => ({
  ...ITEM,
  status: 'passed',
  certificationId: 'cert-example',
  transition: { certificationAction: 'created', renewalId: null },
  ...over,
});

const refusal = (status, code, message, more = {}) =>
  Object.assign(new Error(message), { status, code, ...more });

function show(Dialog, props = {}) {
  const spies = { onSend: vi.fn(), onClose: vi.fn(), onReload: vi.fn(), ...props };
  render(
    <MemoryRouter>
      <Dialog item={ITEM} today={TODAY} {...spies} />
    </MemoryRouter>
  );
  return spies;
}

const passButton = () => screen.getByRole('button', { name: /Mark as passed|Saving/ });
const press = () => fireEvent.click(passButton());

beforeEach(() => postJSON.mockReset());

describe('PassDialog', () => {
  it('sends one request, with the button and Cancel off while it is out', async () => {
    let answer;
    const onSend = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    const { onClose } = show(PassDialog, { onSend });
    press();
    await waitFor(() => expect(passButton()).toBeDisabled());
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    press();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledWith(
      expect.objectContaining({
        etag: '"e1"',
        examDate: '2026-03-09',
        voucherId: 'v_1',
        saveCertification: true,
        startRenewal: true,
      })
    );
    await act(async () => answer({ ok: true, item: passed() }));
    expect(screen.getByRole('dialog', { name: 'Passed: Example Cloud Associate' })).toBeVisible();
  });

  it('lets each optional step be unticked', async () => {
    const onSend = vi.fn().mockResolvedValue({ ok: true, item: passed() });
    show(PassDialog, { onSend });
    fireEvent.click(screen.getByRole('checkbox', { name: /Save it on Certifications/ }));
    // No entry there, so no days to give it and no renewal to start from it.
    expect(screen.queryByLabelText('Renewal due')).toBeNull();
    expect(screen.getByRole('checkbox', { name: /Start a record for the renewal/ })).toBeDisabled();
    press();
    await waitFor(() =>
      expect(onSend).toHaveBeenCalledWith(
        expect.objectContaining({ saveCertification: false, startRenewal: false })
      )
    );
  });

  it('asks which entry when several match, and sends the one picked', async () => {
    const certifications = [
      { id: 'cert-1', name: 'Example one', issueDate: '2024-01-01', display: true },
      { id: 'cert-2', name: 'Example two', issueDate: null, display: false },
    ];
    const onSend = vi
      .fn()
      .mockRejectedValueOnce(
        refusal(409, 'CHOOSE_CERTIFICATION', 'More than one entry fits.', { certifications })
      )
      .mockResolvedValueOnce({ ok: true, item: passed() });
    show(PassDialog, { onSend });
    press();
    const choice = await screen.findByLabelText('Which entry on Certifications');
    expect(screen.getByRole('alert')).toHaveTextContent('More than one entry fits.');
    expect(screen.queryByRole('button', { name: 'Reload the record' })).toBeNull();
    fireEvent.change(choice, { target: { value: 'cert-2' } });
    press();
    await waitFor(() =>
      expect(onSend).toHaveBeenLastCalledWith(
        expect.objectContaining({ certificationId: 'cert-2' })
      )
    );
  });

  it('shows the Notion, Ambassador and renewal links only when the record has them', async () => {
    const finish = async (item) => {
      const view = render(
        <MemoryRouter>
          <PassDialog
            item={ITEM}
            today={TODAY}
            onSend={vi.fn().mockResolvedValue({ ok: true, item })}
            onClose={vi.fn()}
            onReload={vi.fn()}
          />
        </MemoryRouter>
      );
      press();
      await screen.findByRole('dialog', { name: /^Passed/ });
      return view;
    };
    const bare = await finish(passed());
    expect(screen.queryByText(/In Notion/)).toBeNull();
    expect(screen.queryByRole('link', { name: /Ambassador/ })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Open the renewal record' })).toBeNull();
    bare.unmount();

    await finish(
      passed({
        notionUrl: 'https://www.notion.so/example',
        ambassadorProgramId: 'program-example',
        transition: { certificationAction: 'created', renewalId: 'cert_tracker_2' },
      })
    );
    expect(screen.getByText(/In Notion, move this row to Done/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /open the Notion page/ })).toHaveAttribute(
      'href',
      'https://www.notion.so/example'
    );
    expect(screen.getByRole('link', { name: /Ambassador/ })).toHaveAttribute(
      'href',
      '/admin/ambassador?tab=programs&program=program-example'
    );
    expect(screen.getByRole('link', { name: 'Open the renewal record' })).toHaveAttribute(
      'href',
      '/admin/cert-tracker?tracker=cert_tracker_2'
    );
  });

  it('starts the "how I passed" draft from the outline, with no spark text', async () => {
    postJSON.mockResolvedValue({ ok: true, draft: { id: 'draft-1' } });
    show(PassDialog, { onSend: vi.fn().mockResolvedValue({ ok: true, item: passed() }) });
    press();
    fireEvent.click(await screen.findByRole('button', { name: /How I passed/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Create draft' }));
    await waitFor(() => expect(postJSON).toHaveBeenCalled());
    const [route, sent] = postJSON.mock.calls[0];
    expect(route).toBe('cms/drafts');
    expect(sent.originRef).toEqual({ page: 'cert-tracker', id: 'cert_tracker_1' });
    expect(sent.fields.title).toBe('How I passed Example Cloud Associate');
    expect(sent.fields.body.startsWith(CONFIDENTIALITY_LINE)).toBe(true);
    expect(sent.fields.body).not.toContain('SENTINEL');
  });

  it('says plainly when the server is older, and offers a reload when the record is behind', async () => {
    const onSend = vi
      .fn()
      .mockRejectedValueOnce(refusal(404, undefined, 'Not Found'))
      .mockRejectedValueOnce(refusal(409, 'CONFLICT', 'This record was changed somewhere else.'));
    const { onReload } = show(PassDialog, { onSend });
    press();
    expect(await screen.findByText(/works after the next server deploy/)).toBeInTheDocument();
    press();
    expect(await screen.findByText('This record was changed somewhere else.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reload the record' }));
    expect(onReload).toHaveBeenCalled();
  });
});

describe('FailDialog', () => {
  it('sends the day, the voucher and the first retake day, and closes', async () => {
    const onSend = vi.fn().mockResolvedValue({ ok: true, item: { ...ITEM, status: 'failed' } });
    const { onClose } = show(FailDialog, { onSend });
    fireEvent.change(screen.getByLabelText('Retake allowed from'), {
      target: { value: '2026-03-24' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Record a fail' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSend).toHaveBeenCalledWith({
      etag: '"e1"',
      examDate: '2026-03-09',
      voucherId: 'v_1',
      retakeFrom: '2026-03-24',
    });
  });

  it('stays open with the server’s sentence when it is refused', async () => {
    const onSend = vi.fn().mockRejectedValue(refusal(400, 'INVALID', 'Exam day is required.'));
    const { onClose } = show(FailDialog, { onSend });
    fireEvent.click(screen.getByRole('button', { name: 'Record a fail' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Exam day is required.');
    expect(onClose).not.toHaveBeenCalled();
  });
});
