/** The page's copy of the draft writer's rules says what the server's does. */
import { expect, it } from 'vitest';
import * as server from '../../../../../functions/src/lib/content/draft-writer/model.js';
import * as page from './writerModel';

it.each([
  'WRITE_DRAFT_JOB_TYPE',
  'STORY_QUESTIONS',
  'MAX_ANSWER_CHARS',
  'MAX_NOTES',
  'MAX_LINKS',
  'MAX_URL_CHARS',
])('%s is the same on the page and the server', (name) => {
  expect(server[name]).toBeDefined();
  expect(page[name]).toEqual(server[name]);
});
