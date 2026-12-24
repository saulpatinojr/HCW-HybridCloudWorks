/**
 * An application's written answers filled from a document that was added to
 * it (2026-12-24): the document is read with the free-text questions, the
 * answers go into the questions that are still empty as unsaved text, the
 * rest are marked "Still needed", and nothing is saved by the reading. The
 * program and its questions are made up.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

const api = { getJSON: vi.fn(), postJSON: vi.fn(), sendJSON: vi.fn(), authedFetch: vi.fn() };
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => api.getJSON(...args),
  postJSON: (...args) => api.postJSON(...args),
  sendJSON: (...args) => api.sendJSON(...args),
  authedFetch: (...args) => api.authedFetch(...args),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('./useReadiness', () => ({
  default: () => ({ loading: false, loaded: false, data: null }),
}));
// The upload hook is another test's subject; here it only hands over what the window asks to be told.
let added;
vi.mock('./useApplicationUpload', async (importOriginal) => ({
  ...(await importOriginal()),
  default: (_application, _hub, { onAdded }) => {
    added = onAdded;
    return { uploading: false, waiting: [], library: { status: 'idle', rows: [] } };
  },
}));

const { default: ApplicationWorkspace } = await import('./ApplicationWorkspace');

const PROGRAM = {
  id: 'program-example',
  name: 'Example Program',
  requirements: [],
  applicationQuestions: [
    { id: 'why', prompt: 'Why do you want to join?', kind: 'text' },
    { id: 'work', prompt: 'Describe your work.', kind: 'text' },
    { id: 'agree', prompt: 'Do you agree?', kind: 'yesno' },
  ],
};
const APPLICATION = {
  id: 'application-1',
  programId: 'program-example',
  title: 'Example application',
  status: 'preparing',
  createdAt: '2026-10-01T00:00:00.000Z',
  evidenceIds: [],
  links: [],
  responses: [{ questionId: 'why', text: 'Because.' }],
  files: [],
  history: [],
  notes: '',
};
const ENTRY = { name: 'Example letter', vault: { documentId: 'doc-letter' } };

let patch;
function draw(application = APPLICATION) {
  patch = vi.fn(async () => application);
  const hub = { busyIds: new Set(), isBusy: () => false, writes: { patchApplication: patch } };
  render(
    <ApplicationWorkspace
      application={application}
      program={PROGRAM}
      evidence={[]}
      hub={hub}
      onClose={() => {}}
    />
  );
}
const openQuestions = () =>
  fireEvent.mouseDown(screen.getByRole('tab', { name: /^Questions|^Responses/ }));

beforeEach(() => {
  added = null;
  api.postJSON.mockReset();
});

describe('a document added to an application', () => {
  it('is read with the free-text questions only, fills the empty one, and saves nothing', async () => {
    api.postJSON.mockResolvedValue({
      ok: true,
      target: 'application',
      answers: [
        { questionId: 'why', text: 'A different reason.' },
        { questionId: 'work', text: 'I build example things.' },
      ],
    });
    draw();
    await act(async () => added([ENTRY]));

    expect(api.postJSON).toHaveBeenCalledWith('cms/doc-vault/doc-letter/scan', {
      target: 'application',
      questions: [
        { id: 'why', label: 'Why do you want to join?', help: '' },
        { id: 'work', label: 'Describe your work.', help: '' },
      ],
    });
    openQuestions();
    await waitFor(() =>
      expect(screen.getByLabelText('Describe your work.')).toHaveValue('I build example things.')
    );
    // What was typed before stays; what the reading filled is unsaved text.
    expect(screen.getByLabelText('Why do you want to join?')).toHaveValue('Because.');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    expect(patch).not.toHaveBeenCalled();
    // The one question still without an answer is marked.
    expect(screen.getAllByText('Still needed')).toHaveLength(1);
  });

  it('never fills another application with an answer that comes back late', async () => {
    let answer;
    api.postJSON.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const free = { id: 'program-free', name: 'Second Example Program', requirements: [] };
    const first = {
      ...APPLICATION,
      programId: 'program-free',
      responses: [{ questionId: 'A question of the first', text: '' }],
    };
    const second = {
      ...first,
      id: 'application-2',
      title: 'Second example application',
      responses: [{ questionId: 'A question of the second', text: '' }],
    };
    const hub = { busyIds: new Set(), isBusy: () => false, writes: { patchApplication: vi.fn() } };
    const window = (application) => (
      <ApplicationWorkspace
        application={application}
        program={free}
        evidence={[]}
        hub={hub}
        onClose={() => {}}
      />
    );
    const { rerender } = render(window(first));
    await act(async () => added([ENTRY]));
    expect(api.postJSON).toHaveBeenCalledTimes(1);
    // Another application is shown in the same window, then the answer for the first arrives.
    rerender(window(second));
    await act(async () =>
      answer({ ok: true, answers: [{ questionId: 'row-0', text: 'Meant for the first.' }] })
    );
    openQuestions();
    expect(await screen.findByDisplayValue('A question of the second')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('Meant for the first.')).toBeNull();
    expect(screen.queryByText('Still needed')).toBeNull();
    expect(screen.queryByText('Unsaved changes')).toBeNull();
  });

  it('is not read once the application is submitted', async () => {
    draw({ ...APPLICATION, status: 'submitted', lifecycle: { frozen: true } });
    await act(async () => added([ENTRY]));
    expect(api.postJSON).not.toHaveBeenCalled();
  });
});
