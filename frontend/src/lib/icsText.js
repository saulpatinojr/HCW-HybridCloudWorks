/**
 * Text in a calendar file (RFC 5545, https://www.rfc-editor.org/rfc/rfc5545):
 * how a value is escaped and how a long line is folded. The owner's alerts
 * (calendarAlertsIcs.js) and a public talk (talkIcs.js) both write such a file.
 */
const encoder = new TextEncoder();

const span = (from, to) => `${String.fromCharCode(from)}-${String.fromCharCode(to)}`;
/** Control characters but the tab and the line break, and the C1 controls but NEL (next). */
const STRIPPED = new RegExp(
  `[${span(0, 8)}${span(0x0b, 0x0c)}${span(0x0e, 0x1f)}${span(0x7f, 0x84)}${span(0x86, 0x9f)}]`,
  'g'
);
/** Characters some calendar programs read as a line end: NEL, and the line and paragraph separators. */
const OTHER_LINE_ENDS = new RegExp(`[${String.fromCharCode(0x85, 0x2028, 0x2029)}]`, 'g');

/**
 * RFC 5545 §3.3.11: backslash, semicolon, comma and line breaks in a text
 * value. Control characters are dropped and the other line ends become the
 * escaped break, so no character of a title or note can start a new property.
 */
export function escapeIcsText(value) {
  return String(value ?? '')
    .replace(STRIPPED, '')
    .replace(OTHER_LINE_ENDS, '\n')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/**
 * RFC 5545 §3.1: no line longer than 75 octets; a longer one continues on the
 * next line after a single space. Cuts fall between characters, never inside
 * one, so a multi-byte letter is not broken.
 */
export function foldIcsLine(line) {
  const parts = [];
  let current = '';
  let octets = 0;
  let limit = 75;
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (octets + size > limit) {
      parts.push(current);
      current = '';
      octets = 0;
      limit = 74; // the continuation line starts with one space
    }
    current += character;
    octets += size;
  }
  parts.push(current);
  return parts.join('\r\n ');
}
