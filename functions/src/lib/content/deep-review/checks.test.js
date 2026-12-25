import { describe, it, expect } from 'vitest';
import { codeBlocksOf, deterministicFindings } from './checks.js';

const filler = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const draft = (body, extra = {}) => ({ id: 'x', title: 'T', publishTarget: 'blog', postContent: body, ...extra });
const run = (body, title = 'T') => deterministicFindings({ doc: draft(body), title, body });

describe('rule-based findings', () => {
  it('flags long dashes in prose but not in code', () => {
    const found = run('## A\n\nThis \u2014 that.\n\n```bash\necho a \u2014 b\n```\n\n## TL;DR :)\n\nok');
    const dash = found.find((f) => /long dash/.test(f.issue));
    expect(dash.issue).toMatch(/^1 long dash /);
    expect(dash.location).toBe('Section “A”, paragraph 1');
    expect(run('## A\n\n```\nx \u2014 y\n```\n\n## TL;DR :)\n\nok').some((f) => /long dash/.test(f.issue))).toBe(false);
  });

  it.each(['```bash\n## note\naz login\n```', '<module type="code">az login\n## note</module>'])(
    'does not take a comment in code for the last section: %j',
    (code) => {
      const asks = (body) => run(body).some((f) => /TL;DR/.test(f.issue));
      expect(asks(`## A\n\ntext\n\n## TL;DR :)\n\n${code}`)).toBe(false);
      expect(asks(`## A\n\n${code.replace('## note', '## TL;DR')}`)).toBe(true);
    }
  );

  it('asks for the closing TL;DR', () => {
    expect(run('## A\n\ntext').some((f) => /TL;DR/.test(f.issue))).toBe(true);
    expect(run('## A\n\ntext\n\n## TL;DR :)\n\nend').some((f) => /TL;DR/.test(f.issue))).toBe(false);
  });

  it('blocks on a secret without repeating it', () => {
    const key = 'AKIA' + 'ABCDEFGHIJKLMNOP';
    const found = run(`## A\n\nUse ${key} here.\n\n## TL;DR :)\n\nx`);
    const secret = found.find((f) => f.area === 'integrity' && f.blocking);
    expect(secret.issue).toMatch(/AWS access key/);
    expect(JSON.stringify(found)).not.toContain(key);
  });

  it('notes a real-looking GUID but not the placeholder', () => {
    expect(run('## A\n\nid 11111111-1234-1234-1234-1234567890ab\n\n## TL;DR :)\n\nx').some((f) => /GUID/.test(f.issue))).toBe(true);
    expect(run('## A\n\nid 00000000-0000-0000-0000-000000000001\n\n## TL;DR :)\n\nx').some((f) => /GUID/.test(f.issue))).toBe(false);
  });

  it('checks JSON and Mermaid blocks and an unclosed fence', () => {
    const found = run('## A\n\n```json\n{ "a": 1, }\n```\n\n```mermaid\nA --> B\n```\n\n## TL;DR :)\n\nx');
    expect(found.filter((f) => f.area === 'code').map((f) => f.issue.slice(0, 20))).toEqual([
      'This JSON block does',
      'This Mermaid block d',
    ]);
    expect(codeBlocksOf('```js\nx\n').unclosed).toBe(true);
  });

  it('turns the readiness rubric into findings, with placeholders blocking', () => {
    const found = run(`## A\n\n${filler(20)} Add the final takeaway summary here.`);
    expect(found.some((f) => /too thin/.test(f.issue) && !f.blocking)).toBe(true);
    expect(found.some((f) => /placeholder/i.test(f.issue) && f.blocking)).toBe(true);
  });
});
