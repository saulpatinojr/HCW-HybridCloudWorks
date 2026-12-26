/**
 * The diagram source panel: the upload button names the line that says what
 * uploading is for, so a screen reader reads it with the button, and names
 * nothing once a file is stored and the line is gone.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { expectDescriptionsResolve } from '@/components/admin/shared/describedByChecks';
import DiagramSourcePanel from './DiagramSourcePanel';

const draw = (diagramXml) =>
  render(
    <DiagramSourcePanel
      diagramXml={diagramXml}
      hotspots={[]}
      onDiagramXmlChange={vi.fn()}
      onAddHotspot={vi.fn()}
    />
  );

describe('DiagramSourcePanel', () => {
  it('reads what uploading is for out with the upload button', () => {
    const { container } = draw('');
    expect(screen.getByRole('button', { name: 'Upload .drawio' })).toHaveAccessibleDescription(
      /Upload the diagram's source file to pin hotspots to shapes/
    );
    expectDescriptionsResolve(container);
  });

  it('names no line once a file is stored', () => {
    const { container } = draw('<mxfile />');
    expect(screen.getByRole('button', { name: 'Replace file' })).not.toHaveAttribute(
      'aria-describedby'
    );
    expectDescriptionsResolve(container);
  });
});
