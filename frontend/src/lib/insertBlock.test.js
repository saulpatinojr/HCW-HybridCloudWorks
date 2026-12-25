import { describe, expect, it } from 'vitest';
import { insertBlockAt } from './insertBlock';

const fact = { type: 'fact', align: 'left', content: 'A fact.' };
const TAG = '<module type="fact" align="left">A fact.</module>';
const at = (text, needle) => text.indexOf(needle) + 1;

describe('insertBlockAt', () => {
  it('puts the block after the paragraph the cursor is in', () => {
    const text = 'First line\nsame paragraph.\n\nSecond.';
    expect(insertBlockAt(text, at(text, 'irst'), fact).text).toBe(
      `First line\nsame paragraph.\n\n${TAG}\n\nSecond.`
    );
  });

  it('stays on an empty line, and works at the start, the end and in an empty body', () => {
    expect(insertBlockAt('A.\n\n\n\nB.', 4, fact).text).toBe(`A.\n\n${TAG}\n\nB.`);
    expect(insertBlockAt('A.', 99, fact).text).toBe(`A.\n\n${TAG}\n\n`);
    expect(insertBlockAt('', 0, fact).text).toBe(`${TAG}\n\n`);
    expect(insertBlockAt('\n\nB.', 0, fact).text).toBe(`${TAG}\n\nB.`);
  });

  it('never lands inside another block', () => {
    const other = '<module type="text" align="left">One.\n\nTwo.</module>';
    const text = `A.\n\n${other}\n\nB.`;
    expect(insertBlockAt(text, at(text, 'One.'), fact).text).toBe(`A.\n\n${other}\n\n${TAG}\n\nB.`);
  });

  it.each(['```', '~~~'])('never lands inside a code sample fenced with %s', (mark) => {
    const code = `${mark}bash\naz login\n\naz account show\n${mark}`;
    const text = `A.\n\n${code}\n\nB.`;
    expect(insertBlockAt(text, at(text, 'az login'), fact).text).toBe(
      `A.\n\n${code}\n\n${TAG}\n\nB.`
    );
  });

  it('goes after a code sample that was never closed', () => {
    const text = 'A.\n\n```bash\naz login\n\naz account show';
    expect(insertBlockAt(text, at(text, 'az login'), fact).text).toBe(`${text}\n\n${TAG}\n\n`);
  });

  it('never lands inside a code sample indented under a numbered step', () => {
    const code = '1. Step\n\n    ```bash\n    az a\n\n    az b\n    ```';
    const text = `${code}\n\nB.`;
    expect(insertBlockAt(text, at(text, 'az a'), fact).text).toBe(`${code}\n\n${TAG}\n\nB.`);
  });

  it('keeps the indent of what follows, which is part of its meaning', () => {
    expect(insertBlockAt('A.\n\n    line1\n    line2', 1, fact).text).toBe(
      `A.\n\n${TAG}\n\n    line1\n    line2`
    );
  });

  it('finds the paragraph in text with Windows line endings', () => {
    expect(insertBlockAt('One.\r\n\r\nTwo.', 1, fact).text).toBe(`One.\n\n${TAG}\n\nTwo.`);
  });

  it('says where the cursor goes: just after the block', () => {
    const { text, cursor } = insertBlockAt('A.\n\nB.', 1, fact);
    expect(text.slice(0, cursor).endsWith('</module>')).toBe(true);
  });
});
