import { describe, expect, it } from 'vitest';
import { MAX_KEY_TOPICS, MAX_KEY_TOPIC_LENGTH, cleanKeyTopics } from './key-topics.js';
import { validateAndNormalizeUpdateContentItemUpdates } from './content-update-validation.js';

describe('cleanKeyTopics', () => {
  it('keeps text only, tidied, once each and in order', () => {
    expect(cleanKeyTopics(['  Azure   Arc ', 'azure arc', '', 7, null, { a: 1 }, 'FinOps'])).toEqual(['Azure Arc', 'FinOps']);
  });

  it('reads a list written as one line of text', () => {
    expect(cleanKeyTopics('Azure Arc, FinOps; Terraform modules')).toEqual(['Azure Arc', 'FinOps', 'Terraform modules']);
  });

  it.each([[undefined], [null], [7], [{ keyTopics: ['a'] }]])('gives an empty list for %j', (value) => {
    expect(cleanKeyTopics(value)).toEqual([]);
  });

  it("gives a list the owner's own save accepts, whatever the AI wrote", () => {
    const written = [...Array.from({ length: 90 }, (_, i) => `topic ${i}`), 'x'.repeat(MAX_KEY_TOPIC_LENGTH + 1), 3];
    const keyTopics = cleanKeyTopics(written);
    expect(keyTopics).toHaveLength(MAX_KEY_TOPICS);
    expect(validateAndNormalizeUpdateContentItemUpdates({ keyTopics }).keyTopics).toEqual(keyTopics);
  });

  it('stops at the number asked for', () => {
    expect(cleanKeyTopics(['a', 'b', 'c'], 2)).toEqual(['a', 'b']);
  });
});
