/**
 * What the captures window says in words (#2476): the router's reasons, whose
 * words a capture is, and the sentence about how much became notes. The server
 * sends short codes; captureWords.test.js fails when it has one that has no
 * words here.
 */

export const REASON_WORDS = Object.freeze({
  'fits-existing-tag': 'Its words fit a tag you already have.',
  'duplicate-appended': 'You have a note from the same source, so it was added to that note.',
  'new-area': 'No tag you have fits it, so it may be a new area.',
  'middle-confidence': 'Only one word points at a tag. That is not enough to make a note.',
  'not-useful': 'It has fewer than three words.',
  rescued: 'You rescued it after it was dropped.',
  'held-for-owner': 'It fits a tag, but its note is archived, full or could not take it.',
  'made-by-owner': 'You made it a note.',
});

export const AUTHORSHIP_WORDS = Object.freeze({
  'owner-words': 'Your own words',
  'lightly-cleaned': 'Your words, lightly cleaned',
  'ai-written': 'Written by AI, not your words',
});

export const KIND_WORDS = Object.freeze({ idea: 'Idea', 'saved-url': 'Saved link', note: 'Note' });

export const reasonWords = (reason) => REASON_WORDS[reason] || 'No reason was kept.';
export const authorshipWords = (authorship) =>
  AUTHORSHIP_WORDS[authorship] || 'It does not say whose words these are';
export const kindWords = (kind) => KIND_WORDS[kind] || 'Capture';

/** One tag and the words that led to it: "topic/devops, from “terraform”". */
export const tagWords = (tag, why = {}) => {
  const words = why[tag] || [];
  return words.length ? `${tag}, from ${words.map((word) => `“${word}”`).join(' and ')}` : tag;
};

/** What share became notes in the days before, so a change shows. */
const earlierSentence = (windowDays, { admissionRate }) =>
  admissionRate === null
    ? `Nothing was decided in the ${windowDays} days before.`
    : `In the ${windowDays} days before, ${admissionRate}% became notes.`;

/** How much was decided lately and what became of it, beside the days before. */
export function rateSentence({ windowDays, recent, before }) {
  // Held until the owner pressed the button; an older server does not count these.
  const { counts, decided, admissionRate, madeByOwner = 0 } = recent;
  const earlier = earlierSentence(windowDays, before);
  if (!decided) return `Nothing was decided in the last ${windowDays} days. ${earlier}`;
  const yours = madeByOwner ? `, ${madeByOwner} held until you made it a note` : '';
  return `Last ${windowDays} days: ${admissionRate}% became notes (${counts.admitted - madeByOwner} of ${decided}), ${counts.proposed} held, ${counts.dropped} dropped${yours}. ${earlier}`;
}

const many = (n, one, more) => `${n} ${n === 1 ? one : more}`;

/** One tag's counts: "12 stories from 4 sites, and 2 links you saved". */
export function countWords({ stories, sites, savedLinks }) {
  const news = `${many(stories, 'story', 'stories')} from ${many(sites, 'site', 'sites')}`;
  const saved = many(savedLinks, 'link you saved', 'links you saved');
  if (!savedLinks) return news;
  return stories ? `${news}, and ${saved}` : saved;
}

/** Which of the owner's rules a new area would have met; the numbers are the server's. */
export function areaWords(topic, rule, { savedLinks, ownIdeas }) {
  return rule === 'saved-links'
    ? `“${topic}”: at least ${savedLinks.links} saved links from ${savedLinks.sites} or more sites within ${savedLinks.days} days.`
    : `“${topic}”: your own ideas on at least ${ownIdeas.ideaDays} different days within ${ownIdeas.days} days.`;
}
