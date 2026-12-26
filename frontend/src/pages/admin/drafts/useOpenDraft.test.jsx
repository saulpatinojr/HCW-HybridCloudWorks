/** The editor is drawn anew for another draft, and not when a save gives this one its id. */
import { expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

vi.mock('@/lib/api', () => ({ getJSON: vi.fn(async () => ({ draft: { id: 'd2', fields: {} } })) }));
const { useOpenDraft } = await import('./useOpenDraft');

it('changes the sitting with each draft opened, and not on a save', async () => {
  const { result } = renderHook(() => useOpenDraft(vi.fn()));
  act(() => result.current.startNew());
  const first = result.current.sitting;
  act(() => result.current.show({ id: 'd1', fields: {} }));
  expect(result.current.sitting).toBe(first);
  act(() => result.current.startNew());
  const second = result.current.sitting;
  expect(second).not.toBe(first);
  act(() => result.current.startNew());
  const third = result.current.sitting;
  expect(third).not.toBe(second);
  await act(() => result.current.open('d2'));
  expect(result.current.current.id).toBe('d2');
  expect(result.current.sitting).not.toBe(third);
});
