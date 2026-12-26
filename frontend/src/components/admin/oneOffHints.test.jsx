/**
 * Places under /admin where one box has a hint line of its own, outside any
 * shared field helper. Each box names its hint as its description
 * (`aria-describedby`), so a screen reader reads the hint with the box, and
 * names nothing when the hint is not drawn. These are a few of about forty
 * such places, one of each shape: a fixed id, an id built by the form, an id
 * made by React, and a hint that is only sometimes there.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

import { expectDescriptionsResolve } from '@/components/admin/shared/describedByChecks';
import AlertForm from './calendar-alerts/AlertForm';
import ZonePicker from './cloudflare/ZonePicker';
import { MANAGED_ZONE_NAMES } from './cloudflare/cloudflareLocks';
import { SecretRow } from './integrations/SecretRow';
import { McpServerCard } from './ai-engine/McpTab';

const noop = () => {};
// Held in a constant: written as a literal on `role`, lint reads it as an ARIA role.
const ZONE_ROLE = "The site's own zone.";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('a box with a hint line of its own', () => {
  it('describes the zone pull-down by the line saying what the zone is for, only when it is drawn', () => {
    const { rerender, container } = render(
      <ZonePicker zone={MANAGED_ZONE_NAMES[0]} role={ZONE_ROLE} onPick={noop} />
    );
    expect(screen.getByLabelText('Zone')).toHaveAccessibleDescription(ZONE_ROLE);
    expectDescriptionsResolve(container);
    rerender(<ZonePicker zone={MANAGED_ZONE_NAMES[0]} onPick={noop} />);
    expect(screen.getByLabelText('Zone')).not.toHaveAttribute('aria-describedby');
  });

  it('describes the alert form’s Time box by its hint', () => {
    const { container } = render(<AlertForm today="2027-01-04" onSubmit={noop} onCancel={noop} />);
    expect(screen.getByLabelText('Time (optional, UTC)')).toHaveAccessibleDescription(
      'Leave empty for an all-day alert.'
    );
    expectDescriptionsResolve(container);
  });

  it('describes the box for a key’s new value by the line saying what the key is for', () => {
    const item = (label, help) => ({
      secret: `example-${label}`,
      label,
      help,
      state: 'never',
      usedBy: [],
    });
    const { container } = render(
      <>
        <SecretRow item={item('First', 'What the first key does.')} onSubmit={noop} busy={false} />
        <SecretRow
          item={item('Second', 'What the second key does.')}
          onSubmit={noop}
          busy={false}
        />
      </>
    );
    // Each row names its own line, not one shared line.
    expect(screen.getByLabelText('New value for First')).toHaveAccessibleDescription(
      'What the first key does.'
    );
    expect(screen.getByLabelText('New value for Second')).toHaveAccessibleDescription(
      'What the second key does.'
    );
    expectDescriptionsResolve(container);
  });

  it('describes a tool server’s switch by the server’s description, only when it has one', () => {
    vi.stubGlobal('fetch', vi.fn());
    const server = (extra) => ({
      id: 'example',
      name: 'Example Server',
      url: 'https://example.com/mcp',
      enabled: true,
      tools: [],
      ...extra,
    });
    const draw = (extra) =>
      render(
        <MemoryRouter>
          <McpServerCard server={server(extra)} onToggle={noop} onSync={noop} onRemove={noop} />
        </MemoryRouter>
      );
    const first = draw({ description: 'Reads the example records.' });
    expect(
      screen.getByRole('switch', { name: 'Enable Example Server' })
    ).toHaveAccessibleDescription('Reads the example records.');
    expectDescriptionsResolve(first.container);
    first.unmount();
    draw({});
    expect(screen.getByRole('switch', { name: 'Enable Example Server' })).not.toHaveAttribute(
      'aria-describedby'
    );
  });
});
