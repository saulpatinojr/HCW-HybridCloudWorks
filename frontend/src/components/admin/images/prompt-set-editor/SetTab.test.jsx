/**
 * The Set tab (SetTab.jsx): a box with a help line under it names that line,
 * so a screen reader reads the help with the box; a box with no help line
 * names nothing.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { expectEveryHintNamed } from '@/components/admin/shared/describedByChecks';
import SetTab from './SetTab';
import { SET_FIELD_ROWS, setFieldsFrom } from './promptSetEditorModel';

const fields = SET_FIELD_ROWS.flat();
const draw = () =>
  render(
    <SetTab
      set={null}
      isNew
      busy={false}
      state={{ newName: '', fields: setFieldsFrom(null), showHistory: false }}
      canSaveSet={false}
      actions={{
        setNewName: vi.fn(),
        setField: vi.fn(),
        saveSet: vi.fn(),
        toggleHistory: vi.fn(),
      }}
    />
  );

describe('SetTab', () => {
  it('every box with a help line names it', () => {
    const { container } = draw();
    const withHelp = fields.filter((field) => field.help);
    expect(withHelp.length).toBeGreaterThan(0);
    for (const field of withHelp) {
      expect(document.getElementById(field.id)).toHaveAccessibleDescription(field.help);
    }
    expectEveryHintNamed(container, { atLeast: withHelp.length });
  });

  it('a box with no help line names nothing', () => {
    draw();
    const without = fields.filter((field) => !field.help);
    expect(without.length).toBeGreaterThan(0);
    for (const field of without) {
      expect(document.getElementById(field.id)).not.toHaveAttribute('aria-describedby');
    }
    expect(screen.getByLabelText(/^Set name/)).not.toHaveAttribute('aria-describedby');
  });
});
