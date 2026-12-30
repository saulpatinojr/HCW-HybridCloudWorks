/**
 * gemini-answer.js — when a reply from Gemini may be used (router-callers.js).
 *
 * The rule every provider shares (answer-check.js): a blocked, cut-off or empty
 * answer arrives as an ordinary 200, and is never used. The router asks the
 * next provider instead (`answerUnusable`, router-transport.js).
 */
import { AiAnswerError, answerError, assertFinished, assertText } from './answer-check.js';

/** Gemini answered, but there is nothing to use: the shared error, under this module's name. */
export { AiAnswerError as GeminiAnswerError };

/**
 * The answer's text; throws when Gemini did not finish one. Which finish
 * reason is which is Gemini's row of the shared table (answer-check.js).
 *
 * @param {object} data - the response
 * @param {{ allowCutOff?: boolean }} [options] - true only for plain text whose
 *   length the caller itself capped (the Test and the Playground)
 */
export function geminiAnswer(data, { allowCutOff = false } = {}) {
  const candidate = data?.candidates?.[0];
  assertFinished('gemini', candidate?.finishReason, { allowCutOff });
  if (data?.promptFeedback?.blockReason) throw answerError('gemini', 'blocked');
  const text = (candidate?.content?.parts || [])
    .filter((part) => typeof part?.text === 'string' && !part.thought)
    .map((part) => part.text)
    .join('');
  return assertText('gemini', text);
}

/**
 * Google answers a wrong or expired key with a 400, which reads as a bad
 * request. Marked 401 here, it moves the call on to the next provider and
 * turns the key's light red, as any other provider's refused key does.
 */
export function asKeyRefusal(error) {
  if (Number(error?.status) === 400 && /API key (not valid|expired)|API_KEY_INVALID/i.test(String(error.message))) {
    error.status = 401;
  }
  return error;
}
