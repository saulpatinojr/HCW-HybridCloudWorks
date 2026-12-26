/**
 * The audio upload form: the file box names the line that says which files
 * it takes and how large, so a screen reader reads it with the box.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { expectDescriptionsResolve } from '@/components/admin/shared/describedByChecks';

vi.mock('@/lib/api', () => ({ postJSON: vi.fn() }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

const { AudioUploadForm } = await import('./uploadForms');

describe('AudioUploadForm', () => {
  it('reads the file kinds and the size limit out with the file box', () => {
    const { container } = render(<AudioUploadForm onQueued={vi.fn()} />);
    expect(screen.getByLabelText('Audio file')).toHaveAccessibleDescription(
      /MP3, M4A or WAV, up to 40 MB\./
    );
    expectDescriptionsResolve(container);
  });
});
