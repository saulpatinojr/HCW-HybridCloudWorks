/**
 * gemini-answer.js — when a reply from Gemini may be used (router-callers.js).
 *
 * The same rule as Claude's (claude-messages.js): a blocked, cut-off or empty
 * answer arrives as an ordinary 200, and is never used. The router asks the
 * next provider instead (`answerUnusable`, router-transport.js).
 */
import { AuthoredError } from '../http/error-response.js';

/** Gemini answered, but there is nothing to use. */
export class GeminiAnswerError extends AuthoredError {
  /**
   * @param {string} message - the authored sentence
   * @param {string} code
   */
  constructor(message, code) {
    super(message, { code, status: 502 });
    this.answerUnusable = true;
  }
}

/**
 * The answer's text; throws when Gemini did not finish one.
 *
 * @param {object} data - the response
 * @param {{ allowCutOff?: boolean }} [options] - true only for plain text whose
 *   length the caller itself capped (the Test and the Playground)
 */
export function geminiAnswer(data, { allowCutOff = false } = {}) {
  const candidate = data?.candidates?.[0];
  const reason = candidate?.finishReason;
  const cutOff = reason === 'MAX_TOKENS';
  if (cutOff && !allowCutOff) {
    throw new GeminiAnswerError('Gemini ran out of room before it finished its answer, so the answer was not used.', 'AI_ANSWER_CUT_OFF');
  }
  if (data?.promptFeedback?.blockReason || (reason && reason !== 'STOP' && !cutOff)) {
    throw new GeminiAnswerError('Gemini stopped without a finished answer, so it was not used.', 'AI_ANSWER_REFUSED');
  }
  const text = (candidate?.content?.parts || [])
    .filter((part) => typeof part?.text === 'string' && !part.thought)
    .map((part) => part.text)
    .join('');
  if (!text.trim()) throw new GeminiAnswerError('Gemini returned no answer.', 'AI_ANSWER_EMPTY');
  return text;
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
