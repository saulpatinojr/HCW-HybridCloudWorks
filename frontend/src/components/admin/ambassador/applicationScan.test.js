/**
 * An application's written answers filled from a document's reading
 * (applicationScan.js). The program and its questions are made up.
 */
import { describe, expect, it } from 'vitest';
import { fillResponses, questionsToAsk } from './applicationScan';

const PROGRAM = {
  id: 'program-example',
  name: 'Example Program',
  applicationQuestions: [
    {
      id: 'why',
      prompt: 'Why do you want to join?',
      kind: 'text',
      maxChars: 50,
      hint: 'Be brief.',
    },
    { id: 'work', prompt: 'Describe your work.' },
    { id: 'country', prompt: 'Country', kind: 'choice', options: ['A', 'B'] },
    { id: 'name', prompt: 'Full name', kind: 'profile' },
  ],
};

describe('questionsToAsk', () => {
  it('asks only the free-text questions of an official list, with the limit as help', () => {
    expect(questionsToAsk(PROGRAM, [])).toEqual([
      { id: 'why', label: 'Why do you want to join?', help: 'Be brief. At most 50 characters.' },
      { id: 'work', label: 'Describe your work.', help: '' },
    ]);
  });

  it('asks each row of a free list that has a question, by its place', () => {
    const rows = [
      { questionId: 'What do you build?', text: '' },
      { questionId: '', text: '' },
    ];
    expect(questionsToAsk({ id: 'p' }, rows)).toEqual([
      { id: 'row-0', label: 'What do you build?', help: '' },
    ]);
    expect(questionsToAsk(null, [])).toEqual([]);
  });
});

describe('fillResponses with an official list', () => {
  it('adds an answer for an unanswered question and says how many', () => {
    const answers = [{ questionId: 'work', text: 'I build things.' }];
    const { responses, words } = fillResponses(
      PROGRAM,
      [],
      {},
      { answers, from: 'doc-1' }
    );
    expect(responses).toEqual([{ questionId: 'work', text: 'I build things.' }]);
    expect(words).toBe('Filled from this document: 1 answer.');
  });

  it('keeps an answer already typed', () => {
    const held = [{ questionId: 'work', text: 'Mine.' }];
    const answers = [{ questionId: 'work', text: 'Theirs.' }];
    const { responses, words } = fillResponses(
      PROGRAM,
      held,
      {},
      { answers, from: 'doc-1' }
    );
    expect(responses).toEqual(held);
    expect(words).toBe(
      'Nothing new was filled from this document. Already answered, left as it was: 1.'
    );
  });

  it('does not use an answer longer than its question takes, and never cuts it', () => {
    const answers = [{ questionId: 'why', text: 'x'.repeat(51) }];
    const { responses, words } = fillResponses(
      PROGRAM,
      [],
      {},
      { answers, from: 'doc-1' }
    );
    expect(responses).toEqual([]);
    expect(words).toMatch(/Too long for its question, not used: 1\.$/);
  });

  it('ignores an answer to a question that was not asked', () => {
    const answers = [
      { questionId: 'country', text: 'A' },
      { questionId: 'made-up', text: 'x' },
      { questionId: 'work' },
    ];
    expect(fillResponses(PROGRAM, [], {}, { answers, from: 'doc-1' }).responses).toEqual(
      []
    );
    expect(
      fillResponses(PROGRAM, [], {}, { answers: 'not a list', from: 'doc-1' }).responses
    ).toEqual([]);
  });
});

describe('fillResponses with a free list', () => {
  const ROWS = [
    { questionId: 'What do you build?', text: '' },
    { questionId: 'Where?', text: 'Here.' },
  ];
  const ASKED = questionsToAsk({ id: 'p' }, ROWS);

  it('fills the row the answer names and leaves the others', () => {
    const answers = [
      { questionId: 'row-0', text: 'Tools.' },
      { questionId: 'row-1', text: 'There.' },
      { questionId: 'row-9', text: 'No such row.' },
    ];
    const { responses } = fillResponses(
      { id: 'p' },
      ROWS,
      {},
      { answers, from: 'doc-1', asked: ASKED }
    );
    expect(responses).toEqual([
      { questionId: 'What do you build?', text: 'Tools.' },
      { questionId: 'Where?', text: 'Here.' },
    ]);
  });

  it('follows the question, not the place, when a row was removed while the answer was awaited', () => {
    const asked = questionsToAsk({ id: 'p' }, [
      { questionId: 'First question', text: '' },
      { questionId: 'Second question', text: '' },
    ]);
    // The first row was removed meanwhile: the second question is now in place 0.
    const now = [{ questionId: 'Second question', text: '' }];
    const answers = [
      { questionId: 'row-0', text: 'For the first.' },
      { questionId: 'row-1', text: 'For the second.' },
    ];
    expect(
      fillResponses({ id: 'p' }, now, {}, { answers, from: 'doc-1', asked })
        .responses
    ).toEqual([{ questionId: 'Second question', text: 'For the second.' }]);
  });

  it('does not use an answer whose question was retyped, or that two rows share', () => {
    const asked = [{ id: 'row-0', label: 'Old wording', help: '' }];
    const retyped = [{ questionId: 'New wording', text: '' }];
    const answers = [{ questionId: 'row-0', text: 'An answer.' }];
    expect(
      fillResponses({ id: 'p' }, retyped, {}, { answers, from: 'doc-1', asked })
        .responses
    ).toEqual(retyped);
    const twice = [
      { questionId: 'Old wording', text: '' },
      { questionId: 'Old wording', text: '' },
    ];
    expect(
      fillResponses({ id: 'p' }, twice, {}, { answers, from: 'doc-1', asked })
        .responses
    ).toEqual(twice);
  });

  it('does not use an answer longer than a row takes', () => {
    const answers = [{ questionId: 'row-0', text: 'x'.repeat(4001) }];
    const { responses, words } = fillResponses(
      { id: 'p' },
      ROWS,
      {},
      { answers, from: 'doc-1', asked: ASKED }
    );
    expect(responses).toEqual(ROWS);
    expect(words).toMatch(/Too long for its question, not used: 1\.$/);
  });
});
