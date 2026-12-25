/**
 * checks.js — the parts of a Deep review that need no model (ADR 0051).
 *
 * Anything a rule can decide is decided here, the same way every time:
 * the writing guide's hard rules (no long dashes, the closing TL;DR), the
 * site's own readiness rubric, secrets and real-looking ids, and code blocks
 * that cannot parse. A finding names where it is and what to do, and never
 * repeats a secret it found.
 */
import { buildContentQualityReport } from '../../cms/content-quality.js';
import { headingsOf } from '../../cms/tldr-section.js';
import { blocksOf, locateOffset } from './location.js';

/** Credentials by their published shapes. The value is never put in a finding. */
const SECRET_SHAPES = Object.freeze([
  ['an AWS access key id', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['a private key', /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/],
  ['an Azure storage account key', /AccountKey=[A-Za-z0-9+/=]{40,}/],
  ['an Azure SAS signature', /[?&]sig=[A-Za-z0-9%+/=]{30,}/],
  ['a GitHub token', /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{60,}\b/],
  ['a Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/],
  ['an OpenAI or Anthropic API key', /\bsk-(?:ant-)?[A-Za-z0-9_-]{32,}\b/],
  ['a Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
]);

const GUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
/** The repository's placeholder ids (00000000-0000-0000-0000-000000000001 and the like). */
const PLACEHOLDER_GUID = /^0{8}-0{4}-0{4}-0{4}-0{8}[0-9a-f]{4}$/i;

const MERMAID_KINDS =
  /^(graph|flowchart|sequenceDiagram|classDiagram|stateDiagram(-v2)?|erDiagram|journey|gantt|pie|quadrantChart|requirementDiagram|gitGraph|mindmap|timeline|sankey-beta|xychart-beta|block-beta|architecture-beta|C4Context|C4Container|C4Component|packet-beta|kanban)\b/;

let counter = 0;
const finding = (fields) => ({ id: `d${(counter += 1)}`, source: null, correction: null, blocking: false, ...fields });

/** Fenced code blocks with their language, body and where they start; an unclosed fence is flagged. */
export function codeBlocksOf(body = '') {
  const blocks = [];
  const re = /^([ \t]*)(```|~~~)([^\n]*)\n([\s\S]*?)^\1\2[ \t]*$/gm;
  let m;
  while ((m = re.exec(body))) {
    blocks.push({ lang: m[3].trim().toLowerCase(), code: m[4], start: m.index });
  }
  const fences = (body.match(/^[ \t]*(```|~~~)/gm) || []).length;
  return { blocks, unclosed: fences % 2 === 1 };
}

/** Text outside fenced code and inline code, for prose-only rules. */
function proseOnly(body) {
  return body.replace(/^([ \t]*)(```|~~~)[\s\S]*?^\1\2[ \t]*$/gm, (s) => ' '.repeat(s.length)).replace(/`[^`\n]*`/g, (s) => ' '.repeat(s.length));
}

function dashFindings(title, body, blocks) {
  const prose = proseOnly(body);
  const at = prose.search(/[\u2013\u2014]/);
  const count = (prose.match(/[\u2013\u2014]/g) || []).length + (title.match(/[\u2013\u2014]/g) || []).length;
  if (!count) return [];
  return [
    finding({
      severity: 'low',
      area: 'voice',
      location: at >= 0 ? locateOffset(body, at, blocks) : 'Title',
      issue: `${count} long dash${count === 1 ? '' : 'es'} (em or en). The writing guide allows none.`,
      correction: 'Use a comma, a period or parentheses instead.',
    }),
  ];
}

function tldrFindings(body) {
  const last = headingsOf(body.split('\n')).findLast((heading) => heading?.level === 2 || heading?.level === 3);
  if (/^tl;?dr\b/i.test(last?.title ?? '')) return [];
  return [
    finding({
      severity: 'low',
      area: 'format',
      location: 'End of the post',
      issue: 'The post does not end with a "## TL;DR :)" section.',
      correction: 'Close with "## TL;DR :)" and one paragraph with the concrete takeaway.',
    }),
  ];
}

function secretFindings(title, body, blocks) {
  const out = [];
  const text = `${title}\n${body}`;
  for (const [what, re] of SECRET_SHAPES) {
    const m = re.exec(text);
    if (!m) continue;
    const at = m.index - title.length - 1;
    out.push(
      finding({
        severity: 'high',
        area: 'integrity',
        location: at >= 0 ? locateOffset(body, at, blocks) : 'Title',
        issue: `This looks like ${what}. A post never carries a real secret, not even redacted.`,
        correction: 'Replace it with a placeholder such as <storage-account-key>, and revoke the value at its issuer if it was real.',
        blocking: true,
      })
    );
  }
  return out;
}

function guidFindings(body, blocks) {
  const real = [];
  for (const m of body.matchAll(GUID)) if (!PLACEHOLDER_GUID.test(m[0])) real.push(m.index);
  if (!real.length) return [];
  return [
    finding({
      severity: 'medium',
      area: 'integrity',
      location: locateOffset(body, real[0], blocks),
      issue: `${real.length} id${real.length === 1 ? '' : 's'} in GUID form. A tenant, subscription or app id must never be published; a built-in role id is fine.`,
      correction: 'Replace any tenant, subscription or application id with <subscription-id> or 00000000-0000-0000-0000-000000000001.',
    }),
  ];
}

function codeFindings(body, blocks) {
  const { blocks: code, unclosed } = codeBlocksOf(body);
  const out = [];
  for (const block of code) {
    if (block.lang === 'json') {
      try {
        JSON.parse(block.code);
      } catch {
        out.push(
          finding({
            severity: 'medium',
            area: 'code',
            location: locateOffset(body, block.start, blocks),
            issue: 'This JSON block does not parse. A reader who copies it gets an error.',
            correction: 'Fix the JSON, or mark the block as jsonc if it is meant to carry comments.',
          })
        );
      }
    }
    if (block.lang === 'mermaid' && !MERMAID_KINDS.test(block.code.trim())) {
      out.push(
        finding({
          severity: 'medium',
          area: 'code',
          location: locateOffset(body, block.start, blocks),
          issue: 'This Mermaid block does not start with a diagram type, so it will not render.',
          correction: 'Start it with the diagram type, for example "graph TD" or "sequenceDiagram".',
        })
      );
    }
  }
  if (unclosed) {
    out.push(
      finding({
        severity: 'medium',
        area: 'format',
        location: 'A code block',
        issue: 'A code fence is opened and never closed, so the rest of the post renders as code.',
        correction: 'Close the fence with the same three backticks.',
      })
    );
  }
  return out;
}

/** The readiness rubric's issues, as findings, so one list holds everything that stands in the way. */
function readinessFindings(doc) {
  const report = buildContentQualityReport(doc, null, null);
  return report.issues.map((issue) => {
    const placeholder = /placeholder/i.test(issue);
    return finding({
      severity: placeholder ? 'high' : 'medium',
      area: /phrase/i.test(issue) ? 'voice' : placeholder ? 'integrity' : 'format',
      location: 'Whole post',
      issue,
      correction: placeholder ? 'Replace the placeholder with the real text.' : 'The readiness check blocks publishing until this is fixed.',
      blocking: placeholder,
    });
  });
}

/**
 * Every rule-based finding for one draft.
 *
 * @param {{ doc: object, title: string, body: string }} input
 * @returns {object[]} findings
 */
export function deterministicFindings({ doc, title = '', body = '' }) {
  counter = 0;
  const blocks = blocksOf(body);
  return [
    ...secretFindings(title, body, blocks),
    ...readinessFindings(doc),
    ...codeFindings(body, blocks),
    ...guidFindings(body, blocks),
    ...dashFindings(title, body, blocks),
    ...tldrFindings(body),
  ];
}
