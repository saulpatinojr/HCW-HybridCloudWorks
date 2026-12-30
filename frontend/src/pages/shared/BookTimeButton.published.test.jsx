/**
 * "Book time with me", from the answer the server really gives to the button.
 * BookTimeButton.test.jsx puts a stand-in where the snapshot is read; that
 * hid a reader which dropped `meta`, so a published link drew no button.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import BookTimeButton from './BookTimeButton';

vi.mock('@/lib/functionsBase', () => ({ requireFunctionsBase: () => 'https://api.example/api' }));

const LINK = 'https://booking.example/me?anonymous';

afterEach(() => vi.unstubAllGlobals());

describe('a published booking link', () => {
  it('reaches the button through the public snapshot', async () => {
    const answer = {
      success: true,
      snapshot: {
        id: 'speakerevents',
        generatedAt: '2099-01-02T03:04:05.000Z',
        publishedAt: '2099-01-02T03:04:05.000Z',
        items: [{ id: 'example', name: 'An example talk', display: true }],
        meta: { speakerId: 'abc', bookingUrl: LINK },
      },
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (address) =>
        String(address).includes('public/snapshots/speakerevents')
          ? new Response(JSON.stringify(answer), {
              headers: { 'Content-Type': 'application/json' },
            })
          : new Response('', { status: 404 })
      )
    );
    render(<BookTimeButton />);
    expect(await screen.findByRole('link', { name: /Book time with me/ })).toHaveAttribute(
      'href',
      LINK
    );
  });
});
