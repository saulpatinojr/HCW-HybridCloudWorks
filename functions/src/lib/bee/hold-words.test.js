import { describe, it, expect } from 'vitest';
import { heldBy, validateHoldWords } from './hold-words.js';

// Made-up names only: the owner's own list never appears in this repository.
const WORDS = ['ACME', 'Northwind Traders', 'Contoso'];

describe('hold words', () => {
  it.each([
    'We met Acme today.',
    'acme’s plan for spring',
    'They said A C M E twice',
    'A.C.M.E. asked for a quote',
    'the ÁCME team',
    'Northwind   traders called',
    'northwind-traders',
    'NorthwindTraders',
    'Two Contosos in one week',
    'contoso',
  ])('holds “%s”', (text) => {
    expect(heldBy(WORDS, text)).toHaveLength(1);
  });

  it.each(['acmeist poets', 'the north wind', 'a came by', 'Traders in the wind', 'pacme', ''])('lets “%s” through', (text) => {
    expect(heldBy(WORDS, text)).toEqual([]);
  });

  it.each([
    ['Ernst & Young', 'a call with ernst and young'],
    ['Smith and Sons', 'Smith & Sons called'],
    ['AT&T', 'the at and t bill'],
    ['PayPal', 'we pay pal fees'],
    ['JPMorgan', 'JP Morgan wants a demo'],
    ['ABCD', 'the AB CD team'],
    ['Łódź Øresund', 'lodz oresund'],
    ['東京電力', '今日は東京電力さんと話した'],
  ])('knows “%s” in “%s”', (word, text) => {
    expect(heldBy([word], text)).toEqual([word]);
  });

  it('does not take two ordinary words for a short name', () => {
    expect(heldBy(['Meta', 'Heco'], 'I met a friend at the company')).toEqual([]);
  });

  it('stays quick over a long list and a long text', () => {
    const words = Array.from({ length: 200 }, (_, i) => `Example Name ${i}`);
    const started = performance.now();
    heldBy(words, 'some words that go on and on, '.repeat(4000));
    expect(performance.now() - started).toBeLessThan(5000);
  });

  it('looks in every text it is given and says which words it found', () => {
    expect(heldBy(WORDS, 'nothing', undefined, 'Contoso and Acme')).toEqual(['ACME', 'Contoso']);
  });

  it('keeps a tidy list, and never an empty one', () => {
    expect(validateHoldWords([' Acme ', 'ACME', '', 'Two   Words'])).toEqual(['Acme', 'Two Words']);
    for (const bad of [null, [], ['  '], ['a'], ['...'], ['x'.repeat(81)], Array(201).fill('word')])
      expect(() => validateHoldWords(bad)).toThrow(/hold word/i);
  });

  it('treats marks in a word as text, not as a pattern', () => {
    expect(heldBy(['C++ (Group)'], 'the c group met')).toEqual(['C++ (Group)']);
    expect(heldBy(['A.*Z'], 'a quick brown z')).toEqual([]);
  });
});
