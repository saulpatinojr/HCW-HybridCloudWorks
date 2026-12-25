/**
 * The packet's Documents list names a Doc Vault document the way the
 * Documents section does: under the name the vault gives it today when the
 * vault's list is at hand, and under the name kept on the application when
 * it is not.
 */
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import Packet from './Packet';
import { documentRow } from '@/components/admin/shared/vault-files/vaultFiles';

const program = { id: 'program-example', name: 'Example Program' };
const application = {
  id: 'application-1',
  status: 'draft',
  files: [
    { name: 'Cover note', documentType: 'letter', vault: { documentId: 'doc-7' } },
    { name: 'old.pdf', path: 'ambassador/application-1/old.pdf' },
  ],
};
const ready = {
  status: 'ready',
  rows: [documentRow({ id: 'doc-7', title: 'Cover note, second draft' })],
};
const draw = (library) =>
  render(
    <Packet
      application={application}
      program={program}
      evidence={[]}
      library={library}
      onClose={() => {}}
    />
  );

describe('the packet’s Documents list', () => {
  it('names a vault document as the vault does today', () => {
    draw(ready);
    expect(screen.getByText('Letter or email: Cover note, second draft')).toBeInTheDocument();
    expect(screen.getByText('Other: old.pdf')).toBeInTheDocument();
  });

  it.each([
    ['is still loading', { status: 'loading', rows: [] }],
    ['was not passed', undefined],
  ])('shows the name kept when the vault’s list %s', (_label, library) => {
    draw(library);
    expect(screen.getByText('Letter or email: Cover note')).toBeInTheDocument();
  });
});
