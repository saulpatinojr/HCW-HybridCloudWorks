/**
 * One row of the zone settings (SettingRow in CloudflareSettings.jsx): the
 * row's control names each line drawn about it, so a screen reader reads the
 * warning, the owner-only reason and what is wrong with a typed value
 * together with the control. The page's own behaviour is tested from
 * pages/admin/CloudflarePage.test.jsx.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { expectDescriptionsResolve } from '@/components/admin/shared/describedByChecks';

vi.mock('@/lib/cloudflare', () => ({
  readCloudflareSettings: vi.fn(),
  saveCloudflareSetting: vi.fn(),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

const { SettingRow } = await import('./CloudflareSettings.jsx');

const STATUS = {
  protected: { ownerOnlySettings: [{ setting: 'ssl', reason: 'A made-up reason.' }] },
};

function drawRow(setting, status = null) {
  return render(
    <ul>
      <SettingRow setting={setting} status={status} busy={false} canWrite onSave={vi.fn()} />
    </ul>
  );
}

describe('SettingRow', () => {
  it('a setting with a warning and an owner-only reason reads both with its control', () => {
    const { container } = drawRow({ id: 'ssl', value: 'full' }, STATUS);
    const control = container.querySelector('[aria-label]:not(button)');
    expect(control).toHaveAccessibleDescription(
      'How Cloudflare connects to the site. The wrong mode breaks HTTPS for every visitor. Owner only. A made-up reason.'
    );
    expect(expectDescriptionsResolve(container)).toBeGreaterThan(0);
  });

  it('a setting with no note names nothing', () => {
    const { container } = drawRow({ id: 'made_up_setting', value: 'on' });
    expect(screen.getByRole('switch')).not.toHaveAttribute('aria-describedby');
    expect(container.querySelector('[aria-describedby]')).toBeNull();
  });

  it('names what is wrong with a typed value while that line is drawn, and not after', () => {
    const { container } = drawRow({ id: 'made_up_number', value: 30 });
    const box = screen.getByRole('textbox');
    expect(box).not.toHaveAttribute('aria-describedby');
    fireEvent.change(box, { target: { value: 'thirty' } });
    expect(box).toHaveAccessibleDescription('Enter a number.');
    fireEvent.change(box, { target: { value: '45' } });
    expect(box).not.toHaveAttribute('aria-describedby');
    expectDescriptionsResolve(container);
  });
});
