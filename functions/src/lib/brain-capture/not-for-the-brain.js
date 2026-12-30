/**
 * brain-capture/not-for-the-brain.js — do the words of a capture say it must
 * stay out of the Second Brain (#2476)? Nothing here does I/O.
 *
 * The `notForBrain` flag is the reliable way to say so. The words are a
 * safety net for a caller that passes them on and forgets the flag, so the
 * reading leans towards NOT storing: a capture kept out by mistake can be
 * sent again in other words, while one stored by mistake cannot yet be
 * removed in the portal. It is a list of phrases, not an understanding of
 * the sentence, and it reads English only.
 */

/** "the brain", "my second brain", "our own brain", "brain". */
const BRAIN = '(?:(?:the|my|this|that|our|your) ?)?(?:(?:own|private) ?)?(?:(?:second|2nd) ?)?brains?';
/** Up to six words between the verb and the brain ("save this idea about dinner to"). */
const WORDS = '(?:[^ |]+ ){0,6}';
/** Refusing words, with their apostrophes already taken out ("don't" reads "dont"). */
const REFUSAL =
  '(?:(?:do|does|should|must|can|is|are|will|may) ?not|cannot|dont|doesnt|shouldnt|mustnt|cant|isnt|arent|wont|never|not to)';
const PUTTING =
  '(?:put|save|store|add|send|keep|file|log|record|capture|include|write|place|enter|upload|sync|go|going|belong|be|get|end up)';

const PHRASES = [
  // "not for the brain", "isn't really for my second brain", "#NotForTheBrain"
  `(?:not|isnt|arent|never) ?(?:(?:really|meant|intended|one|something) ?)?for ?${BRAIN}`,
  // "don't put this in the brain", "should not go into my second brain"
  `${REFUSAL} ${PUTTING} ${WORDS}(?:in|into|inside|to|on) ${BRAIN}`,
  // "keep this out of the brain", "leave it off my second brain"
  `(?:keep|leave) ${WORDS}(?:out of|off|away from) ${BRAIN}`,
].map((phrase) => new RegExp(`(?:^| )${phrase}(?: |$)`));

/**
 * The words alone: one kind of letter, lower case, apostrophes, markup,
 * quotes, invisible characters and every kind of hyphen and space gone, one
 * space between words. The end of a sentence stays, as `|`, so "Why not? For
 * the brain: …" is not read as one phrase.
 */
function plainWords(text) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\p{Cf}/gu, '')
    .replace(/['’‘ʼ`´]/g, '')
    .replace(/<[^<>]{0,200}>|&#?[a-z0-9]{1,10};/g, ' ')
    .replace(/[.?!](?=\s|$)/g, ' | ')
    .replace(/[^\p{L}\p{N}|]+/gu, ' ')
    .trim();
}

/** True when the text says, in any of the phrases above, that it is not for the brain. */
export function saysNotForTheBrain(text) {
  const words = plainWords(text);
  return PHRASES.some((phrase) => phrase.test(words));
}
