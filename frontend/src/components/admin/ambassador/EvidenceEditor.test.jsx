/**
 * The evidence form's "Counts toward": a row entered by hand must be filed
 * under a requirement before it saves, with the reason said on the form; an
 * imported row saves as it always did. The programs here are made up.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

// The vault's list is another test's subject; here it does not answer.
vi.mock('@/lib/api', () => ({
  getJSON: () => new Promise(() => {}),
  postJSON: vi.fn(),
  authedFetch: vi.fn(),
}));

import EvidenceEditor, { evidenceForm, validateEvidenceForm } from './EvidenceEditor';
import { REQUIREMENT_REQUIRED, guidePrefill } from './evidenceRequirement';

const PROGRAMS = [
  {
    id: 'program-example',
    name: 'Example Program',
    requirements: [
      { id: 'talks', label: 'Talks', evidenceTypes: ['speaking'], minCount: 1 },
      { id: 'community', label: 'Community work', evidenceTypes: ['manual'], minCount: 1 },
    ],
  },
  {
    id: 'program-talks-only',
    name: 'Talks Only Program',
    requirements: [{ id: 'talks', label: 'Talks', evidenceTypes: ['speaking'], minCount: 1 }],
  },
];

const IMPORTED = {
  id: 'ev-imported',
  title: 'Example Talk',
  date: '2026-04-02',
  sourceModule: 'speaking',
  sourceId: 'talk-1',
  programIds: ['program-example'],
};
const HAND_ENTERED = {
  id: 'ev-manual',
  title: 'Example Workshop',
  date: '2026-05-04',
  sourceModule: 'manual',
  programIds: ['program-example'],
};

function draw(props = {}) {
  const onSave = vi.fn(async () => true);
  const onClose = vi.fn();
  render(
    <EvidenceEditor
      item={null}
      programs={PROGRAMS}
      onSave={onSave}
      onClose={onClose}
      saving={false}
      {...props}
    />
  );
  return { onSave, onClose };
}

const fill = (label, value) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));
const requirement = () => screen.queryByLabelText('Counts toward *');

describe('a row entered by hand', () => {
  it('cannot be added without a requirement, and the form says why', async () => {
    const { onSave } = draw();
    fill('Title *', 'Example Workshop');
    fill('Date *', '2026-05-04');
    press('Add');
    expect(await screen.findByRole('alert')).toHaveTextContent(REQUIREMENT_REQUIRED);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('is added once a requirement is picked, and the pick is sent', async () => {
    const { onSave, onClose } = draw();
    fill('Title *', 'Example Workshop');
    fill('Date *', '2026-05-04');
    fill('Counts toward *', 'community');
    press('Add');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0]).toMatchObject({
      title: 'Example Workshop',
      sourceModule: 'manual',
      requirementId: 'community',
    });
  });

  it('offers only requirements that take hand-entered evidence, of the programs ticked', () => {
    draw({ prefill: { sourceModule: 'manual', programIds: ['program-example'] } });
    expect(
      [...requirement().querySelectorAll('option')].map((option) => option.textContent)
    ).toEqual(['Pick a requirement', 'Community work (Example Program)']);
  });

  it('opens already filed under the requirement its Add button was on', () => {
    draw({
      prefill: {
        sourceModule: 'manual',
        programIds: ['program-example'],
        requirementId: 'community',
      },
    });
    expect(requirement().value).toBe('community');
  });

  it('that is stored with no requirement cannot be saved until one is picked', async () => {
    const { onSave, onClose } = draw({ item: HAND_ENTERED });
    press('Save');
    expect(await screen.findByRole('alert')).toHaveTextContent(REQUIREMENT_REQUIRED);
    expect(onSave).not.toHaveBeenCalled();

    fill('Counts toward *', 'community');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    press('Save');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0].requirementId).toBe('community');
  });

  it('that already names its requirement saves without sending it again', async () => {
    const { onSave, onClose } = draw({ item: { ...HAND_ENTERED, requirementId: 'community' } });
    press('Save');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0]).not.toHaveProperty('requirementId');
  });

  it('saves with a plain note when no requirement of its programs takes hand-entered evidence', async () => {
    const { onSave, onClose } = draw({
      item: { ...HAND_ENTERED, programIds: ['program-talks-only'] },
    });
    expect(requirement()).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Counts toward' })).toHaveTextContent(
      /No requirement of these programs takes hand-entered/
    );
    press('Save');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0]).not.toHaveProperty('requirementId');
  });

  it('is not asked for a requirement once it is given another source', async () => {
    const { onSave, onClose } = draw({ item: HAND_ENTERED });
    fill('Source', 'speaking');
    expect(requirement()).not.toBeInTheDocument();
    press('Save');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0]).not.toHaveProperty('requirementId');
  });
});

describe('a row entered by hand for a program scored in credits', () => {
  const CREDITS = {
    id: 'program-credits',
    name: 'Credits Program',
    scoring: { unit: 'credits' },
    requirements: [{ id: 'tier-one', label: 'Tier one', evidenceTypes: ['manual'], minCount: 5 }],
  };
  const programs = [...PROGRAMS, CREDITS];
  const row = (programIds) => ({ ...HAND_ENTERED, programIds, metrics: { credits: 3 } });

  it('has nothing to pick and saves with no requirement', async () => {
    const { onSave, onClose } = draw({ programs, item: row(['program-credits']) });
    expect(screen.queryByRole('combobox', { name: /Counts toward/ })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Counts toward' })).toHaveTextContent(
      /every program this counts for is scored in credits/
    );
    press('Save');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0]).not.toHaveProperty('requirementId');
  });

  it('added from the guide’s Add on that program sends no requirement', async () => {
    const { onSave, onClose } = draw({
      programs,
      prefill: guidePrefill(CREDITS, { id: 'tier-one', addSource: 'manual' }),
    });
    fill('Title *', 'Example Workshop');
    fill('Date *', '2026-05-04');
    fill('Credits', '3');
    press('Add');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0]).not.toHaveProperty('requirementId');
  });

  it('sends no requirement even when the form was opened already naming one', async () => {
    const { onSave, onClose } = draw({
      programs,
      prefill: {
        sourceModule: 'manual',
        programIds: ['program-credits'],
        requirementId: 'tier-one',
      },
    });
    fill('Title *', 'Example Workshop');
    fill('Date *', '2026-05-04');
    press('Add');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0]).not.toHaveProperty('requirementId');
  });

  it('drops a pick made before its programs were changed to the credits-scored one only', async () => {
    const { onSave, onClose } = draw({ programs });
    fill('Title *', 'Example Workshop');
    fill('Date *', '2026-05-04');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Example Program' }));
    fill('Counts toward *', 'community');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Example Program' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Credits Program' }));
    press('Add');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0]).not.toHaveProperty('requirementId');
  });

  it('sends nothing when a pick is no longer one of the choices', async () => {
    const { onSave, onClose } = draw({ programs });
    fill('Title *', 'Example Workshop');
    fill('Date *', '2026-05-04');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Example Program' }));
    fill('Counts toward *', 'community');
    // Now it counts for a program with no such requirement and for the credits-scored one.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Example Program' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Talks Only Program' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Credits Program' }));
    press('Add');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0]).not.toHaveProperty('requirementId');
  });

  it('that also counts for a program counting items may be saved without a pick, and the form says what a pick would cost', async () => {
    const { onSave, onClose } = draw({
      programs,
      item: row(['program-example', 'program-credits']),
    });
    const select = screen.getByLabelText('Counts toward');
    expect([...select.querySelectorAll('option')].map((option) => option.textContent)).toEqual([
      'No requirement',
      'Community work (Example Program)',
    ]);
    expect(screen.getByText(/Credits Program \(scored in credits\)/)).toBeVisible();
    press('Save');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0]).not.toHaveProperty('requirementId');
  });
});

describe('the pull-down and what describes it', () => {
  it('is tied to its hint, and to its error once there is one', async () => {
    draw({ item: HAND_ENTERED });
    const select = screen.getByLabelText('Counts toward *');
    expect(document.getElementById(select.getAttribute('aria-describedby'))).toHaveTextContent(
      /counts toward the one requirement picked here/
    );
    press('Save');
    const alert = await screen.findByRole('alert');
    expect(select).toHaveAttribute('aria-describedby', alert.id);
    expect(select).toHaveAttribute('aria-invalid', 'true');
  });

  it('has no label pointing at plain text when there is nothing to pick', () => {
    draw({ item: { ...HAND_ENTERED, programIds: ['program-talks-only'] } });
    const group = screen.getByRole('group', { name: 'Counts toward' });
    expect(group.querySelector('label')).toBeNull();
    expect(document.querySelector('label[for="evidence-requirement"]')).toBeNull();
  });

  it('drops a "pick a requirement" error when the row stops needing one', async () => {
    draw({ item: HAND_ENTERED });
    press('Save');
    expect(await screen.findByRole('alert')).toHaveTextContent(REQUIREMENT_REQUIRED);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Example Program' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Talks Only Program' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Counts toward' })).toBeVisible();
  });
});

describe('an imported row', () => {
  it('has no requirement to pick and saves as before, with no requirement and no source sent', async () => {
    const { onSave, onClose } = draw({ item: IMPORTED });
    expect(requirement()).not.toBeInTheDocument();
    press('Save');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const [[payload]] = onSave.mock.calls;
    expect(payload).not.toHaveProperty('requirementId');
    expect(payload).not.toHaveProperty('sourceModule');
    expect(payload.title).toBe('Example Talk');
  });

  it('that an import filed as manual is still not asked', async () => {
    const { onSave, onClose } = draw({ item: { ...IMPORTED, sourceModule: 'manual' } });
    expect(requirement()).not.toBeInTheDocument();
    press('Save');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});

describe('validateEvidenceForm', () => {
  it('checks as before when it is given nothing about requirements', () => {
    expect(validateEvidenceForm(evidenceForm({ title: 'T', date: '2026-01-01' }))).toEqual({});
  });
});

describe('the files of an evidence item', () => {
  const VAULT = {
    name: 'Example certificate.pdf',
    vault: { documentId: 'doc-1', attachmentId: '0_att-1' },
    documentType: 'certificate',
  };
  const PRIVATE = {
    name: 'photo.png',
    url: null,
    container: 'speakerevents',
    path: 'ambassador/a/photo.png',
  };
  const LINK = { name: 'Slides', url: 'https://example.com/slides' };

  it('keeps every stored file through a save, beside the links', async () => {
    const { onSave } = draw({ item: { ...IMPORTED, files: [LINK, VAULT, PRIVATE] } });
    fill('Title *', 'Example Talk, again');
    press('Save');
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0].files).toEqual([
      VAULT,
      PRIVATE,
      { ...LINK, bytes: null, uploadedAt: null },
    ]);
  });

  it('takes one off when asked', async () => {
    const { onSave } = draw({ item: { ...IMPORTED, files: [VAULT, PRIVATE] } });
    press('Remove file photo.png');
    press('Save');
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0].files).toEqual([VAULT]);
  });
});
