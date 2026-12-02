/**
 * A weekly issue laid out in the owner's Resend template (#557). What matters:
 * the body lands where the marker is, nothing from an issue becomes markup,
 * every email still carries the unsubscribe placeholder and, when one is
 * saved, the postal address, and an unusable template is reported rather than
 * half-used.
 */
import { createHash } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  MAX_TEMPLATE_BYTES,
  NEWSLETTER_BODY_MARKER,
  applyTemplateLayout,
  renderIssueInTemplate,
  templateUnusableReason,
} from './template-layout.js';
import {
  TEST_SEND_NOTE,
  UNSUBSCRIBE_PLACEHOLDER,
  addressHtml,
  escapeHtml,
  renderIssue,
  renderIssueContent,
} from './render.js';
import { FIXTURE_ADDRESS, FIXTURE_ISSUE, MINIMAL_ISSUE } from './render-fixtures.test-helper.js';

const SETTINGS = { postalAddress: FIXTURE_ADDRESS };

const page = (inner) =>
  `<!doctype html><html><head><title>{{{NEWSLETTER_SUBJECT}}}</title></head><body style="background:#fef3c7"><header>Brand</header>${inner}</body></html>`;

const COMPLIANT_FOOTER = `<footer>HybridCloudWorks LLC<br>PO Box 1 &lt;Suite&gt;<br>Austin, TX <a href="${UNSUBSCRIBE_PLACEHOLDER}">Leave</a></footer>`;

const merge = (template, issue = FIXTURE_ISSUE, settings = SETTINGS) =>
  applyTemplateLayout(template, renderIssueContent(issue, settings).parts, settings);

const occurrences = (text, needle) => text.split(needle).length - 1;

describe('applyTemplateLayout', () => {
  it('replaces the body marker with the rendered body, keeping the template around it', () => {
    const { parts } = renderIssueContent(FIXTURE_ISSUE, SETTINGS);
    const result = merge(page(`<main>${NEWSLETTER_BODY_MARKER}</main>${COMPLIANT_FOOTER}`));
    expect(result.ok).toBe(true);
    expect(result.html).toContain(`<main>${parts.bodyHtml}</main>`);
    expect(result.html).toContain('<header>Brand</header>');
    expect(result.html).not.toContain(NEWSLETTER_BODY_MARKER);
    // The body only: not the built-in document, header or footer.
    expect(occurrences(result.html, '<html')).toBe(1);
    expect(result.html).not.toContain('HybridCloudWorks Weekly ·');
  });

  it('fills the optional markers with escaped text, so a hostile subject stays literal', () => {
    const issue = {
      ...FIXTURE_ISSUE,
      subject: '<img src=x onerror=alert(1)>',
      preheader: '"><script>alert(2)</script>',
    };
    const template = page(
      `<h1>{{{NEWSLETTER_SUBJECT}}}</h1><p class="pre">{{{NEWSLETTER_PREHEADER}}}</p><p class="period">{{{NEWSLETTER_PERIOD}}}</p>${NEWSLETTER_BODY_MARKER}${COMPLIANT_FOOTER}`
    );
    const { html } = merge(template, issue);
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<script>');
    expect(html).toContain(`<h1>${escapeHtml(issue.subject)}</h1>`);
    expect(html).toContain(`<title>${escapeHtml(issue.subject)}</title>`);
    expect(html).toContain(`<p class="pre">${escapeHtml(issue.preheader)}</p>`);
    expect(html).toContain('<p class="period">Sep 7 – Sep 14</p>');
    expect(html).not.toMatch(/\{\{\{NEWSLETTER_/);
  });

  it('puts the body at the template marker even when the subject spells a marker', () => {
    const { parts } = renderIssueContent(FIXTURE_ISSUE, SETTINGS);
    const issue = { ...FIXTURE_ISSUE, subject: 'Inside {{{NEWSLETTER_BODY}}} and {{{RESEND_UNSUBSCRIBE_URL}}}' };
    const { html } = merge(
      page(`<h1>{{{NEWSLETTER_SUBJECT}}}</h1><main>${NEWSLETTER_BODY_MARKER}</main>${COMPLIANT_FOOTER}`),
      issue
    );
    expect(html).toContain(`<main>${parts.bodyHtml}</main>`);
    expect(html).toContain('<h1>Inside &#123;&#123;&#123;NEWSLETTER_BODY&#125;&#125;&#125; and &#123;&#123;&#123;RESEND_UNSUBSCRIBE_URL&#125;&#125;&#125;</h1>');
    expect(html).not.toContain(NEWSLETTER_BODY_MARKER);
  });

  it('places the appended footer before the real </body> in a template with expanding Unicode', () => {
    // 'İ' lower-cases to two code units, which used to shift the index.
    const template = `<html><body><p>${'İ'.repeat(40)}</p>${NEWSLETTER_BODY_MARKER}</body></html>`;
    const { html } = merge(template);
    expect(html.endsWith('</body></html>')).toBe(true);
    expect(html.indexOf('{{{RESEND_UNSUBSCRIBE_URL}}}')).toBeGreaterThan(html.indexOf('İ'.repeat(40)));
    expect(html.indexOf('{{{RESEND_UNSUBSCRIBE_URL}}}')).toBeLessThan(html.lastIndexOf('</body>'));
  });

  it('adds the hidden preheader block after <body> when the template has no preheader marker', () => {
    const { parts } = renderIssueContent(FIXTURE_ISSUE, SETTINGS);
    const { html } = merge(page(`${NEWSLETTER_BODY_MARKER}${COMPLIANT_FOOTER}`));
    expect(html).toContain(`<body style="background:#fef3c7">${parts.preheaderHtml}<header>`);
  });

  it('rewrites {{{UNSUBSCRIBE_URL}}} to Resend\'s {{{RESEND_UNSUBSCRIBE_URL}}} and adds no second footer', () => {
    const footer = COMPLIANT_FOOTER.replace(UNSUBSCRIBE_PLACEHOLDER, '{{{UNSUBSCRIBE_URL}}}');
    const { html } = merge(page(`${NEWSLETTER_BODY_MARKER}${footer}`));
    expect(html).toContain(`<a href="${UNSUBSCRIBE_PLACEHOLDER}">Leave</a>`);
    expect(html).not.toContain('{{{UNSUBSCRIBE_URL}}}');
    expect(occurrences(html, UNSUBSCRIBE_PLACEHOLDER)).toBe(1);
    expect(html).not.toContain('You are receiving this because');
  });

  it('appends the compliance footer before </body> when the template has no unsubscribe link', () => {
    const { parts } = renderIssueContent(FIXTURE_ISSUE, SETTINGS);
    const { html } = merge(page(NEWSLETTER_BODY_MARKER));
    expect(html).toContain(UNSUBSCRIBE_PLACEHOLDER);
    expect(html).toContain(addressHtml(FIXTURE_ADDRESS));
    expect(html.endsWith(`${parts.footerHtml}</div></body></html>`)).toBe(true);
  });

  it('appends the footer at the end of a template with no </body>', () => {
    const { html } = merge(`<div>${NEWSLETTER_BODY_MARKER}</div>`);
    expect(html.endsWith('</div>')).toBe(true);
    expect(html).toContain(UNSUBSCRIBE_PLACEHOLDER);
    expect(html).toContain(addressHtml(FIXTURE_ADDRESS));
  });

  it('appends only the address when the template has the unsubscribe link but not the address', () => {
    const { html } = merge(page(`${NEWSLETTER_BODY_MARKER}<a href="${UNSUBSCRIBE_PLACEHOLDER}">Leave</a>`));
    expect(html).toContain(addressHtml(FIXTURE_ADDRESS));
    expect(occurrences(html, UNSUBSCRIBE_PLACEHOLDER)).toBe(1);
    expect(html).not.toContain('You are receiving this because');
  });

  it('does not count the address as present because an issue subject contains it', () => {
    const issue = { ...FIXTURE_ISSUE, subject: FIXTURE_ADDRESS.replace(/\n/g, ' ') };
    const template = page(`<h1>{{{NEWSLETTER_SUBJECT}}}</h1>${NEWSLETTER_BODY_MARKER}<a href="${UNSUBSCRIBE_PLACEHOLDER}">x</a>`);
    const { html } = merge(template, issue);
    expect(html).toContain(addressHtml(FIXTURE_ADDRESS));
  });

  it('makes every unsubscribe link inert on a test send and says so', () => {
    const settings = { ...SETTINGS, testSend: true };
    const own = merge(page(`${NEWSLETTER_BODY_MARKER}${COMPLIANT_FOOTER}`), FIXTURE_ISSUE, settings).html;
    expect(own).not.toContain(UNSUBSCRIBE_PLACEHOLDER);
    expect(own).toContain('<a href="#">Leave</a>');
    expect(own).toContain(escapeHtml(TEST_SEND_NOTE));

    const appended = merge(page(NEWSLETTER_BODY_MARKER), FIXTURE_ISSUE, settings).html;
    expect(appended).not.toContain(UNSUBSCRIBE_PLACEHOLDER);
    expect(appended).toContain(escapeHtml(TEST_SEND_NOTE));
    expect(occurrences(appended, escapeHtml(TEST_SEND_NOTE))).toBe(1);
  });

  it('inserts body text literally, even text that looks like a replacement pattern or a marker', () => {
    const issue = {
      ...FIXTURE_ISSUE,
      intro: "Costs $& and $' and {{{NEWSLETTER_SUBJECT}}}",
    };
    const { html } = merge(page(`${NEWSLETTER_BODY_MARKER}${COMPLIANT_FOOTER}`), issue);
    expect(html).toContain("Costs $&amp; and $&#39; and {{{NEWSLETTER_SUBJECT}}}");
  });

  describe('unusable templates', () => {
    it('refuses a template with no body marker', () => {
      expect(merge(page(COMPLIANT_FOOTER))).toMatchObject({ ok: false, code: 'TEMPLATE_MARKER_MISSING' });
    });

    it('refuses a template with the body marker twice', () => {
      const result = merge(page(`${NEWSLETTER_BODY_MARKER}<hr>${NEWSLETTER_BODY_MARKER}`));
      expect(result).toMatchObject({ ok: false, code: 'TEMPLATE_MARKER_REPEATED' });
      expect(result.message).toMatch(/2 times/);
    });

    it('refuses an oversized template', () => {
      const big = page(`${NEWSLETTER_BODY_MARKER}${'x'.repeat(MAX_TEMPLATE_BYTES)}`);
      expect(merge(big)).toMatchObject({ ok: false, code: 'TEMPLATE_TOO_LARGE' });
    });

    it('refuses what is not a string', () => {
      for (const bad of [null, undefined, 42, { html: NEWSLETTER_BODY_MARKER }]) {
        expect(templateUnusableReason(bad)).toMatchObject({ code: 'TEMPLATE_NOT_HTML' });
      }
    });
  });
});

describe('renderIssueInTemplate', () => {
  it('uses the template, with the built-in plain text and subject', () => {
    const rendered = renderIssueInTemplate(FIXTURE_ISSUE, SETTINGS, page(`${NEWSLETTER_BODY_MARKER}${COMPLIANT_FOOTER}`));
    const builtIn = renderIssue(FIXTURE_ISSUE, SETTINGS);
    expect(rendered.templateProblem).toBeNull();
    expect(rendered.html).toContain('<header>Brand</header>');
    expect(rendered.text).toBe(builtIn.text);
    expect(rendered.subject).toBe(builtIn.subject);
  });

  it('falls back to the built-in design, unchanged, and says why', () => {
    const rendered = renderIssueInTemplate(FIXTURE_ISSUE, SETTINGS, page('no marker'));
    expect(rendered.html).toBe(renderIssue(FIXTURE_ISSUE, SETTINGS).html);
    expect(rendered.templateProblem).toMatchObject({ code: 'TEMPLATE_MARKER_MISSING' });
  });
});

/**
 * The postal address is optional (#2034). In the owner's own template that
 * means: with no address nothing about an address is added (no line and no
 * empty block), and every other safeguard behaves exactly as it did, above
 * all the unsubscribe link, which is still always added when it is missing.
 */
describe('applyTemplateLayout: the optional postal address (#2034)', () => {
  const EXAMPLE_ADDRESS = '1 Example Street, Example Town';
  const EXAMPLE_ADDRESS_TWO_LINES = '1 Example Street\nExample Town';
  const sha256 = (text) => createHash('sha256').update(text).digest('hex');
  /** A page with no styling of its own, so the appended blocks are easy to see. */
  const plainPage = (inner) =>
    `<!doctype html><html><head><title>{{{NEWSLETTER_SUBJECT}}}</title></head><body><header>Brand</header>${inner}</body></html>`;
  const OWN_LINK = `<a href="${UNSUBSCRIBE_PLACEHOLDER}">Leave</a>`;
  /** The owner's template with no unsubscribe link, and with one but no address. */
  const NO_LINK = plainPage(NEWSLETTER_BODY_MARKER);
  const LINK_ONLY = plainPage(`${NEWSLETTER_BODY_MARKER}${OWN_LINK}`);
  /** The opening of every block this module appends. */
  const APPENDED_BLOCK = '<div style="padding:16px;';
  const NO_ADDRESS = [
    ['left out', undefined],
    ['null', null],
    ['an empty string', ''],
    ['only spaces and line breaks', '  \n '],
  ];
  const mergeWith = (template, settings) => merge(template, MINIMAL_ISSUE, settings).html;

  describe('an address that is entered is placed as it was before #2034', () => {
    // Digests of the merged HTML from template-layout.js as it stood on main
    // before the address became optional, for these templates and settings.
    const BEFORE_2034 = [
      ['no link in the template', NO_LINK, { postalAddress: EXAMPLE_ADDRESS }, '0924355a559e5c669d82f9ccb1649d456c7693dc3e931d6bd07722dfd4251106'],
      ['no link, test send', NO_LINK, { postalAddress: EXAMPLE_ADDRESS, testSend: true }, '3ec7132aa518c97ad9227665ef724b06f8b7aa1e09cbea02f8f259c7db69dd62'],
      ['no link, two-line address', NO_LINK, { postalAddress: EXAMPLE_ADDRESS_TWO_LINES }, '5f2a74767f89b552e4f42c6349514dca88d19cb3b889cf48ba969b5c43435fb9'],
      ['link but no address', LINK_ONLY, { postalAddress: EXAMPLE_ADDRESS }, '06cfb12abc3c8b20af9462e676592bb5e24a5031923f156ec6cbeb7554af21f3'],
      ['link but no address, test send', LINK_ONLY, { postalAddress: EXAMPLE_ADDRESS, testSend: true }, '07078d3d3966d58c9e19c1e8af4aaeab950333c06754f276e62a432544e9a907'],
      ['link but no address, two-line address', LINK_ONLY, { postalAddress: EXAMPLE_ADDRESS_TWO_LINES }, '9e5272fefeb38ad292e00d8960e96e031d2ba4554faa8e72c4500d5cd5838302'],
    ];
    for (const [name, template, settings, digest] of BEFORE_2034) {
      it(`byte for byte: ${name}`, () => {
        expect(sha256(mergeWith(template, settings))).toBe(digest);
      });
    }

    it('still appends the address, in one block, when the template has the link but not the address', () => {
      const html = mergeWith(LINK_ONLY, { postalAddress: EXAMPLE_ADDRESS });
      expect(html).toContain(`>${EXAMPLE_ADDRESS}</div></body></html>`);
      expect(occurrences(html, APPENDED_BLOCK)).toBe(1);
      expect(occurrences(html, UNSUBSCRIBE_PLACEHOLDER)).toBe(1);
    });
  });

  for (const [name, postalAddress] of NO_ADDRESS) {
    describe(`with no address (${name})`, () => {
      it('still adds the unsubscribe link when the template has none, in a footer with no address line', () => {
        const html = mergeWith(NO_LINK, { postalAddress });
        const { parts } = renderIssueContent(MINIMAL_ISSUE, { postalAddress });
        expect(occurrences(html, UNSUBSCRIBE_PLACEHOLDER)).toBe(1);
        expect(html.endsWith(`${parts.footerHtml}</div></body></html>`)).toBe(true);
        expect(parts.footerHtml).not.toMatch(/<br>\s*<br>/);
        expect(occurrences(html, APPENDED_BLOCK)).toBe(1);
      });

      it('adds nothing at all to a template that already has the link: no address line and no empty block', () => {
        const html = mergeWith(LINK_ONLY, { postalAddress });
        expect(html.endsWith(`${OWN_LINK}</body></html>`)).toBe(true);
        expect(html).not.toContain(APPENDED_BLOCK);
        expect(occurrences(html, UNSUBSCRIBE_PLACEHOLDER)).toBe(1);
      });

      it('on a test send still makes the link inert and adds only the note', () => {
        const html = mergeWith(LINK_ONLY, { postalAddress, testSend: true });
        expect(html).not.toContain(UNSUBSCRIBE_PLACEHOLDER);
        expect(html).toContain('<a href="#">Leave</a>');
        expect(occurrences(html, APPENDED_BLOCK)).toBe(1);
        expect(html.endsWith(`>${escapeHtml(TEST_SEND_NOTE)}</div></body></html>`)).toBe(true);
      });
    });
  }

  it('gives the same email as one with an address, minus exactly the address', () => {
    for (const testSend of [false, true]) {
      const withAddress = { postalAddress: EXAMPLE_ADDRESS, testSend };
      const without = { postalAddress: '', testSend };
      // No link in the template: the appended footer loses its address line.
      expect(mergeWith(NO_LINK, without)).toBe(
        mergeWith(NO_LINK, withAddress).replace(`${EXAMPLE_ADDRESS}<br>\n`, '')
      );
      // Link but no address: the appended address block is not added.
      const addressBlock = new RegExp(`<div style="[^"]*">${EXAMPLE_ADDRESS}</div>`);
      expect(mergeWith(LINK_ONLY, withAddress)).toMatch(addressBlock);
      expect(mergeWith(LINK_ONLY, without)).toBe(mergeWith(LINK_ONLY, withAddress).replace(addressBlock, ''));
    }
  });

  it('keeps every other safeguard the same with no address', () => {
    const settings = { postalAddress: '' };
    // The other spelling of the placeholder is still rewritten.
    const alternate = mergeWith(plainPage(`${NEWSLETTER_BODY_MARKER}<a href="{{{UNSUBSCRIBE_URL}}}">Leave</a>`), settings);
    expect(alternate).toContain(OWN_LINK);
    expect(alternate).not.toContain('{{{UNSUBSCRIBE_URL}}}');
    // The hidden preview text is still placed first in the body.
    const { parts } = renderIssueContent(FIXTURE_ISSUE, settings);
    const withPreheader = merge(plainPage(`${NEWSLETTER_BODY_MARKER}${OWN_LINK}`), FIXTURE_ISSUE, settings).html;
    expect(withPreheader).toContain(`<body>${parts.preheaderHtml}<header>`);
    // A subject is still escaped, and a template without the body marker is still refused.
    expect(withPreheader).toContain(`<title>${escapeHtml(FIXTURE_ISSUE.subject)}</title>`);
    expect(merge(plainPage(OWN_LINK), FIXTURE_ISSUE, settings)).toMatchObject({
      ok: false,
      code: 'TEMPLATE_MARKER_MISSING',
    });
  });

  it('does not take an empty address for one the template already shows', () => {
    // A template that shows an address of its own gets nothing added and
    // nothing removed when the setting is empty.
    const own = plainPage(`${NEWSLETTER_BODY_MARKER}<footer>${EXAMPLE_ADDRESS} ${OWN_LINK}</footer>`);
    const html = mergeWith(own, { postalAddress: '' });
    expect(html).toContain(`<footer>${EXAMPLE_ADDRESS} ${OWN_LINK}</footer></body></html>`);
    expect(html).not.toContain(APPENDED_BLOCK);
  });
});
