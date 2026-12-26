/**
 * The sample panel of the Images tab (SamplePanel in ImagesTab.jsx): the
 * Generate button names the line that says what a sample is and that each
 * one is billed, so a screen reader reads it with the button.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { expectEveryHintNamed } from '@/components/admin/shared/describedByChecks';
import { SamplePanel } from './ImagesTab';

describe('SamplePanel', () => {
  it('Generate names the line that says what it makes and that it is billed', () => {
    const { container } = render(
      <SamplePanel
        set={{ name: 'Made-up set' }}
        prompts={[]}
        busy={false}
        state={{
          sample: { promptName: '', slot: 'hero', title: '', summary: '', provider: '' },
          sampling: false,
          sampleError: '',
          sampleResult: null,
        }}
        actions={{ setSampleField: vi.fn(), runSample: vi.fn() }}
      />
    );
    expect(screen.getByRole('button', { name: 'Generate' })).toHaveAccessibleDescription(
      /^One hero through the same path .* Each sample is billed by the image provider\.$/
    );
    expectEveryHintNamed(container);
  });
});
