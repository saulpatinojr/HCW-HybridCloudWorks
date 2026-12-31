/**
 * The captures window has words for every code the server can send
 * (functions/src/lib/brain-capture/candidate.js), so a new reason is never
 * shown to the owner as "No reason was kept."
 */
import { describe, expect, it } from 'vitest';
import {
  AUTHORSHIP,
  CANDIDATE_KINDS,
  DECISION_REASONS,
} from '../../../../../functions/src/lib/brain-capture/candidate.js';
import {
  AUTHORSHIP_WORDS,
  KIND_WORDS,
  REASON_WORDS,
  areaWords,
  authorshipWords,
  countWords,
  kindWords,
  rateSentence,
  reasonWords,
  tagWords,
} from './captureWords';

describe('the words of the captures window', () => {
  it('has words for exactly the codes the server has', () => {
    expect(Object.keys(REASON_WORDS).sort()).toEqual([...DECISION_REASONS].sort());
    expect(Object.keys(AUTHORSHIP_WORDS).sort()).toEqual([...AUTHORSHIP].sort());
    expect(Object.keys(KIND_WORDS).sort()).toEqual([...CANDIDATE_KINDS].sort());
  });

  it('says so plainly when a code is missing or new', () => {
    expect(reasonWords(null)).toBe('No reason was kept.');
    expect(authorshipWords('new-code')).toBe('It does not say whose words these are');
    expect(kindWords(undefined)).toBe('Capture');
  });

  it('names a tag with the words that led to it', () => {
    expect(tagWords('topic/devops', { 'topic/devops': ['terraform', 'github actions'] })).toBe(
      'topic/devops, from “terraform” and “github actions”'
    );
    expect(tagWords('topic/devops')).toBe('topic/devops');
  });

  it('counts stories, sites and saved links in words, one or many', () => {
    expect(countWords({ stories: 12, sites: 4, savedLinks: 0 })).toBe('12 stories from 4 sites');
    expect(countWords({ stories: 1, sites: 1, savedLinks: 1 })).toBe(
      '1 story from 1 site, and 1 link you saved'
    );
    expect(countWords({ stories: 0, sites: 0, savedLinks: 2 })).toBe('2 links you saved');
  });

  it('says which rule a new area would have met, with the server’s own numbers', () => {
    const rules = {
      savedLinks: { links: 4, sites: 2, days: 21 },
      ownIdeas: { ideaDays: 3, days: 14 },
    };
    expect(areaWords('garden', 'saved-links', rules)).toBe(
      '“garden”: at least 4 saved links from 2 or more sites within 21 days.'
    );
    expect(areaWords('garden', 'own-ideas', rules)).toBe(
      '“garden”: your own ideas on at least 3 different days within 14 days.'
    );
  });

  it('says what share became notes, beside the days before', () => {
    const recent = {
      counts: { received: 2, admitted: 3, proposed: 5, dropped: 2 },
      decided: 10,
      admissionRate: 30,
    };
    const none = { counts: {}, decided: 0, admissionRate: null };
    expect(rateSentence({ windowDays: 30, recent, before: { admissionRate: 55 } })).toBe(
      'Last 30 days: 30% became notes (3 of 10), 5 held, 2 dropped. In the 30 days before, 55% became notes.'
    );
    // The router held these; the owner made them notes, so they are not in its share.
    const pressed = { ...recent, madeByOwner: 1, admissionRate: 20 };
    expect(rateSentence({ windowDays: 30, recent: pressed, before: none })).toContain(
      '20% became notes (2 of 10), 5 held, 2 dropped, 1 held until you made it a note.'
    );
    expect(rateSentence({ windowDays: 30, recent: none, before: none })).toBe(
      'Nothing was decided in the last 30 days. Nothing was decided in the 30 days before.'
    );
  });
});
