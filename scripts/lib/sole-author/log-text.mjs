// Part of scripts/check-sole-author.mjs, whose header explains the check.
// Untrusted text on its way to a log: one line, no control characters, and
// nothing GitHub Actions would read as a command.
export const clean = (text) => {
  const line = String(text ?? '').replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replaceAll('##[', '# [').trim();
  return line.length > 120 ? `${line.slice(0, 117)}...` : line;
};
// A private address is not repeated in a public log: "…@example.com".
const hideAddresses = (text) =>
  String(text ?? '').slice(0, 300).replace(/[^\s<>@]+(@[^\s<>@]+)/g, (whole, host) =>
    /@(?:users\.noreply\.github\.com|anthropic\.com)$/i.test(whole) ? whole : `…${host}`);
export const show = (text) => clean(hideAddresses(text));
