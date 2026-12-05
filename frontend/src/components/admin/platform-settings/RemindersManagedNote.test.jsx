/**
 * The note on a kept row says who keeps it. A keeper inside the admin opens in
 * place; the server deploy check's page is on GitHub (#1971), so it opens in a
 * new tab and says so to a screen reader.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ManagedNote, keeperOf } from './RemindersTab';

describe('ManagedNote', () => {
  it('opens the server deploy check on GitHub in a new tab', () => {
    render(<ManagedNote keeper={keeperOf({ id: 'server-deploy-main' })} />);
    const link = screen.getByRole('link', { name: /the server deploy check/ });
    expect(link).toHaveAttribute(
      'href',
      'https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/deploy-functions.yml'
    );
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveAccessibleName(/opens GitHub in a new tab/);
  });

  it('opens a keeper inside the admin in place', () => {
    render(<ManagedNote keeper={keeperOf({ id: 'ambassador-0123456789ab' })} />);
    const link = screen.getByRole('link', { name: 'Ambassador' });
    expect(link).toHaveAttribute('href', '/admin/ambassador');
    expect(link).not.toHaveAttribute('target');
    expect(link).not.toHaveAttribute('rel');
  });
});
