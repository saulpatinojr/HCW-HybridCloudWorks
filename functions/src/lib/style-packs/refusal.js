/** refusal.js — why a style pack cannot be used, in words written here for the person who sent it. */
import { AuthoredError } from '../http/error-response.js';

/**
 * A pack, or what was asked of one, is refused. Its sentence names a file and a
 * field of the pack and says what is wrong; it never repeats a value from it.
 */
export class StylePackRefused extends AuthoredError {
  constructor(message, { status = 422, code = 'STYLE_PACK_REFUSED' } = {}) {
    super(message, { status, code });
  }
}
