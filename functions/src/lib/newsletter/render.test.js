/**
 * The built-in design must not change when render.js is split into parts for
 * templates (#557). The digests below are of renderIssue's output BEFORE that
 * split, taken from the previous render.js with these same fixtures; any byte
 * of difference in the HTML or the plain text fails here.
 */
import { createHash } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { hasPostalAddress, renderIssue, renderIssueParts } from './render.js';
import { FIXTURE_ADDRESS, FIXTURE_ISSUE, MINIMAL_ISSUE } from './render-fixtures.test-helper.js';

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

const PINNED = [
  {
    name: 'full issue',
    issue: FIXTURE_ISSUE,
    testSend: false,
    html: '46e551bfcab275c91987f8a03627949f711e1c63279074bcbd6d1432ccac50cc',
    text: 'df88c975df05c546ec8c92f754b5e4dec83842b668eac8e1fdaab6a7a7554265',
  },
  {
    name: 'full issue, test send',
    issue: FIXTURE_ISSUE,
    testSend: true,
    html: '9bc447e04bcdd6a4c258623899e8755578f093c2e8965f9c45bc44b616b2dc49',
    text: '2e7e3ff5fa1141905800b387f9f6336eb4edbb744121e27e33468e493a594997',
  },
  {
    name: 'minimal issue',
    issue: MINIMAL_ISSUE,
    testSend: false,
    html: '4695e016b68aef5fa76434db14acd5d6bcf007d6daca46145a57a9b7ca0b72dd',
    text: 'b6c4e806fc00a9542cdffd01ab2514be274c1853cb6dfb1d2968ff7ff96d4edf',
  },
  {
    name: 'minimal issue, test send',
    issue: MINIMAL_ISSUE,
    testSend: true,
    html: '8141b25c863eb4953e6f50eae3c9d0bcffbe09c0d5d27e9834d23ba25e564b5e',
    text: '781dc7c047098f40d97368c471179b7172f90d7ed4b4fd0ac6a051fadc5aa357',
  },
];

describe('renderIssue: the built-in design', () => {
  for (const pinned of PINNED) {
    it(`is byte-identical to the design before templates: ${pinned.name}`, () => {
      const { subject, html, text } = renderIssue(pinned.issue, {
        postalAddress: FIXTURE_ADDRESS,
        testSend: pinned.testSend,
      });
      expect(subject).toBe(pinned.issue.subject);
      expect(sha256(html)).toBe(pinned.html);
      expect(sha256(text)).toBe(pinned.text);
    });
  }

  it('is assembled from the same body, footer and preheader a template receives', () => {
    const settings = { postalAddress: FIXTURE_ADDRESS };
    const parts = renderIssueParts(FIXTURE_ISSUE, settings);
    const { html } = renderIssue(FIXTURE_ISSUE, settings);
    expect(html).toContain(parts.bodyHtml);
    expect(html).toContain(parts.footerHtml);
    expect(html).toContain(parts.preheaderHtml);
    // The body alone carries no document, header or footer.
    expect(parts.bodyHtml).not.toMatch(/<html|<body|<h1|Unsubscribe/);
    expect(parts.bodyHtml).toContain('A &quot;quoted&quot; &lt;title&gt;');
  });
});

/**
 * The postal address is optional (#2034). Two things are held here:
 *
 *  - an address that IS entered renders exactly as it did before the address
 *    became optional. The strings and digests under "before #2034" were taken
 *    from the renderer as it stood on main before that change, with the
 *    made-up address below, so any byte of difference fails;
 *  - with no address the foot has no address line and nothing left behind
 *    where one would be: no extra `<br>`, no blank line, no placeholder.
 */
const EXAMPLE_ADDRESS = '1 Example Street, Example Town';
const EXAMPLE_ADDRESS_TWO_LINES = '1 Example Street\nExample Town';
const SUBSCRIBED_LINE =
  'You are receiving this because you subscribed at <a href="https://hybridcloudworks.com" style="color:#4b5563">hybridcloudworks.com</a>.<br>\n';
const UNSUBSCRIBE_LINE = '<a href="{{{RESEND_UNSUBSCRIBE_URL}}}" style="color:#4b5563">Unsubscribe</a>';
const TEST_UNSUBSCRIBE_LINE =
  '<a href="#" style="color:#4b5563">Unsubscribe</a><br>This is a test send to the reply-to address. The unsubscribe link is inactive here; subscribers get a working one.';
const TEXT_SUBSCRIBED_LINE = 'You are receiving this because you subscribed at https://hybridcloudworks.com.';

/** What "no address" can look like: left out, null, empty, or only spaces and line breaks. */
const NO_ADDRESS = [
  ['left out', undefined],
  ['null', null],
  ['an empty string', ''],
  ['only spaces and line breaks', '  \n '],
];

const footerOf = (settings) => renderIssueParts(MINIMAL_ISSUE, settings).footerHtml;
/** The plain text from its `--` separator to the end: the foot. */
const textFootOf = (settings) => {
  const { text } = renderIssue(MINIMAL_ISSUE, settings);
  return text.slice(text.indexOf('--'));
};

describe('renderIssue: an address that is entered renders as it did before #2034', () => {
  const BEFORE_2034 = [
    {
      name: 'one line',
      settings: { postalAddress: EXAMPLE_ADDRESS },
      footer: `${SUBSCRIBED_LINE}1 Example Street, Example Town<br>\n${UNSUBSCRIBE_LINE}`,
      textFoot: `--\n\n${TEXT_SUBSCRIBED_LINE}\n\n1 Example Street, Example Town\n\nUnsubscribe: {{{RESEND_UNSUBSCRIBE_URL}}}`,
      html: 'f4ed24b8de02064e92b57c74bb6c3a46962c1c7b1ed522fc3b98940e594d029d',
      text: 'a88a8054a8946ab62a6bf44bc711834e5d1f4af54f76f2373cd0b50eaab6778d',
    },
    {
      name: 'one line, test send',
      settings: { postalAddress: EXAMPLE_ADDRESS, testSend: true },
      footer: `${SUBSCRIBED_LINE}1 Example Street, Example Town<br>\n${TEST_UNSUBSCRIBE_LINE}`,
      textFoot: `--\n\n${TEXT_SUBSCRIBED_LINE}\n\n1 Example Street, Example Town\n\nUnsubscribe: #\n\nThis is a test send to the reply-to address. The unsubscribe link is inactive here; subscribers get a working one.`,
      html: '56ebc9506e5a1264734f505b21d0e7844f8f820df30ffc0ed7fbd342fa5cd31c',
      text: '71b9bbe36dca1b9a75553ae617d59689a9e7f6de0defbcf30b13520d6d59eafe',
    },
    {
      name: 'two lines',
      settings: { postalAddress: EXAMPLE_ADDRESS_TWO_LINES },
      footer: `${SUBSCRIBED_LINE}1 Example Street<br>Example Town<br>\n${UNSUBSCRIBE_LINE}`,
      textFoot: `--\n\n${TEXT_SUBSCRIBED_LINE}\n\n1 Example Street\nExample Town\n\nUnsubscribe: {{{RESEND_UNSUBSCRIBE_URL}}}`,
      html: 'b83e07e99fd251994fa760cb00558157b256df33cb7281b9e71e5c775adb283a',
      text: 'eceba0223111ffc39e055633c26545c385796b8fd0d2c6dcbeca2bbc5da3c0f3',
    },
  ];

  for (const before of BEFORE_2034) {
    it(`byte for byte: ${before.name}`, () => {
      const { html, text } = renderIssue(MINIMAL_ISSUE, before.settings);
      expect(footerOf(before.settings)).toBe(before.footer);
      expect(textFootOf(before.settings)).toBe(before.textFoot);
      expect(sha256(html)).toBe(before.html);
      expect(sha256(text)).toBe(before.text);
    });
  }
});

describe('renderIssue: with no postal address the foot shows none', () => {
  for (const [name, postalAddress] of NO_ADDRESS) {
    it(`leaves no address line, extra <br> or blank line in the HTML: ${name}`, () => {
      expect(footerOf({ postalAddress })).toBe(`${SUBSCRIBED_LINE}${UNSUBSCRIBE_LINE}`);
      expect(footerOf({ postalAddress, testSend: true })).toBe(`${SUBSCRIBED_LINE}${TEST_UNSUBSCRIBE_LINE}`);
      const { html } = renderIssue(MINIMAL_ISSUE, { postalAddress });
      expect(html).not.toMatch(/<br>\s*<br>/);
      expect(html).not.toContain('Postal address');
    });

    it(`leaves no address line or blank line in the plain text: ${name}`, () => {
      expect(textFootOf({ postalAddress })).toBe(
        `--\n\n${TEXT_SUBSCRIBED_LINE}\n\nUnsubscribe: {{{RESEND_UNSUBSCRIBE_URL}}}`
      );
      const { text } = renderIssue(MINIMAL_ISSUE, { postalAddress });
      expect(text).not.toMatch(/\n\n\n/);
      expect(text).not.toContain('Postal address');
    });
  }

  it('is the same email as one with an address, minus exactly the address line', () => {
    for (const issue of [FIXTURE_ISSUE, MINIMAL_ISSUE]) {
      for (const testSend of [false, true]) {
        const withAddress = renderIssue(issue, { postalAddress: EXAMPLE_ADDRESS, testSend });
        const without = renderIssue(issue, { postalAddress: '', testSend });
        expect(without.html).toBe(withAddress.html.replace(`${EXAMPLE_ADDRESS}<br>\n`, ''));
        expect(without.text).toBe(withAddress.text.replace(`${EXAMPLE_ADDRESS}\n\n`, ''));
        expect(without.subject).toBe(withAddress.subject);
      }
    }
  });

  it('always keeps the unsubscribe link and the line saying why the reader gets the email', () => {
    const { html, text } = renderIssue(MINIMAL_ISSUE, { postalAddress: '' });
    expect(html).toContain(UNSUBSCRIBE_LINE);
    expect(html).toContain('You are receiving this because you subscribed at');
    expect(text).toContain('Unsubscribe: {{{RESEND_UNSUBSCRIBE_URL}}}');
    expect(text).toContain(TEXT_SUBSCRIBED_LINE);
  });
});

describe('hasPostalAddress', () => {
  it('is false for nothing, null, an empty string and only spaces, and true for any text', () => {
    for (const [name, postalAddress] of NO_ADDRESS) expect(hasPostalAddress(postalAddress), name).toBe(false);
    expect(hasPostalAddress(EXAMPLE_ADDRESS)).toBe(true);
    expect(hasPostalAddress(` ${EXAMPLE_ADDRESS_TWO_LINES}\n`)).toBe(true);
  });
});
