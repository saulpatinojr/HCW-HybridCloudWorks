/**
 * The request a Pick button sends, read where it leaves the browser (#1984).
 *
 * The other tests beside this file replace `loadRecords` and look at what it
 * was handed. This one keeps the real `loadRecords` and replaces only the
 * call to the server, so what is checked is the address itself.
 *
 * What must hold: a button used the way every form used it before extra
 * fields existed (the talk form, the certification editor, the Link Hub)
 * sends the address it always sent, with no `fields` in it; and a button
 * that names fields sends them, and nothing else is different.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: (...args) => getJSON(...args) }));

const { default: PickRecordButton } = await import('./PickRecordButton');

const LABEL = 'Pick a live piece';

/** Render the button, press it, and answer every address the server was asked for. */
async function addressesAsked(props) {
  render(<PickRecordButton label={LABEL} onPick={vi.fn()} {...props} />);
  fireEvent.click(screen.getByRole('button', { name: LABEL }));
  await screen.findByRole('dialog', { name: LABEL });
  await waitFor(() => expect(getJSON).toHaveBeenCalled());
  return getJSON.mock.calls.map(([address]) => address);
}

beforeEach(() => {
  getJSON.mockReset().mockResolvedValue({ rows: [], total: 0, technologies: [] });
});

describe('the address a Pick button asks the server for', () => {
  it('is unchanged for a link field, the way the talk form and the Link Hub use the button', async () => {
    expect(await addressesAsked({ source: 'content', needsLink: true })).toEqual([
      'cms/records/content?limit=50',
    ]);
  });

  it('is unchanged for a button that offers several sources', async () => {
    expect(await addressesAsked({ sources: ['speaking', 'content'], needsLink: true })).toEqual([
      'cms/records/speaking?limit=50',
    ]);
  });

  it('carries the extra fields a form names, and is otherwise the same', async () => {
    expect(await addressesAsked({ source: 'content', fields: ['summary'] })).toEqual([
      'cms/records/content?limit=50&fields=summary',
    ]);
  });

  it('carries the field a form shows on each row', async () => {
    expect(await addressesAsked({ source: 'certifications', detailField: 'examCode' })).toEqual([
      'cms/records/certifications?limit=50&fields=examCode',
    ]);
  });
});
