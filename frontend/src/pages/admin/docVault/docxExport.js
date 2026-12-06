/**
 * The Doc Vault's "Download .docx": a Word file laid out from the blocks
 * docBlocks.js reads. docExport.js is the module the page loads, and loads
 * this one with it; the docx library itself is loaded only when a file is made.
 */
import { listNumbers, parseBlocks } from './docBlocks';

const CODE_FONT = 'Courier New';
const HEADING_LEVELS = [
  'HEADING_1',
  'HEADING_2',
  'HEADING_3',
  'HEADING_4',
  'HEADING_5',
  'HEADING_6',
];
const NUMBERING = 'doc-vault-numbered';
const BULLETS = 'doc-vault-bullets';

/** The numbering a numbered list uses: its own, counting from `start`, when it does not start at 1. */
const numberedFrom = (start) => (start === undefined ? NUMBERING : `${NUMBERING}-from-${start}`);

/** The starts other than 1 that the text's numbered lists use, each once. */
const listStarts = (blocks) => [
  ...new Set(
    blocks
      .filter((block) => block.type === 'list' && block.start !== undefined)
      .map((block) => block.start)
  ),
];

function numberingConfig(lib, starts = []) {
  const levels = (format, text, start = 1) =>
    [0, 1, 2].map((level) => ({
      level,
      format,
      text: text(level),
      ...(level === 0 && start !== 1 ? { start } : {}),
      alignment: lib.AlignmentType.START,
      style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
    }));
  const decimal = (level) => `%${level + 1}.`;
  return {
    config: [
      { reference: NUMBERING, levels: levels(lib.LevelFormat.DECIMAL, decimal) },
      {
        reference: BULLETS,
        levels: levels(lib.LevelFormat.BULLET, (level) => ['\u2022', '\u25e6', '\u2022'][level]),
      },
      ...starts.map((start) => ({
        reference: numberedFrom(start),
        levels: levels(lib.LevelFormat.DECIMAL, decimal, start),
      })),
    ],
  };
}

/**
 * For each item of a list, the numbering it uses and whether a new Word list
 * starts at it: a top-level numbered item that listNumbers counts from 1 again
 * (after a bulleted one) starts a new list, as the PDF does.
 */
function wordListPlan(block) {
  const numbers = listNumbers(block);
  let reference = numberedFrom(block.start);
  let seenTop = false;
  return block.items.map((item, index) => {
    if (!item.ordered) return { reference: BULLETS, restart: false };
    const top = item.level === 0;
    const restart = top && seenTop && numbers[index] === 1;
    if (restart) reference = NUMBERING;
    seenTop ||= top;
    return { reference, restart };
  });
}

/** Runs as Word text, a link as a link. `first` is false for a line after a line break. */
function wordRuns(lib, runs, { breakBefore = false, italic = false } = {}) {
  const children = [];
  runs.forEach((run, index) => {
    const options = {
      text: run.text,
      bold: run.bold,
      italics: run.italic || italic,
      ...(run.code ? { font: CODE_FONT } : {}),
      ...(breakBefore && index === 0 ? { break: 1 } : {}),
    };
    if (run.link) {
      children.push(
        new lib.ExternalHyperlink({
          link: run.link,
          children: [new lib.TextRun({ ...options, style: 'Hyperlink' })],
        })
      );
    } else {
      children.push(new lib.TextRun(options));
    }
  });
  if (breakBefore && runs.length === 0) children.push(new lib.TextRun({ text: '', break: 1 }));
  return children;
}

/** Several lines as one paragraph's children, a line break between each. */
const wordLines = (lib, lines, extra) =>
  lines.flatMap((runs, index) => wordRuns(lib, runs, { ...extra, breakBefore: index > 0 }));

/** Each block type's Word paragraphs; `context.listNumber` counts the numbered lists so far. */
const WORD_BLOCKS = {
  heading: (lib, block) => [
    new lib.Paragraph({
      heading: lib.HeadingLevel[HEADING_LEVELS[block.level - 1]],
      children: wordRuns(lib, block.runs),
    }),
  ],
  paragraph: (lib, block) => [new lib.Paragraph({ children: wordLines(lib, block.lines) })],
  list: (lib, block, context) => {
    context.listNumber += 1;
    const plan = wordListPlan(block);
    return block.items.map((item, index) => {
      const { reference, restart } = plan[index];
      if (restart) context.listNumber += 1;
      return new lib.Paragraph({
        numbering: {
          reference,
          level: item.level,
          ...(item.ordered ? { instance: context.listNumber } : {}),
        },
        children: wordRuns(lib, item.runs),
      });
    });
  },
  quote: (lib, block) => [
    new lib.Paragraph({
      indent: { left: 720 },
      border: { left: { style: lib.BorderStyle.SINGLE, size: 12, color: 'AAAAAA', space: 8 } },
      children: wordLines(lib, block.lines, { italic: true }),
    }),
  ],
  code: (lib, block) => [
    new lib.Paragraph({
      children: block.lines.map(
        (line, index) =>
          new lib.TextRun({ text: line, font: CODE_FONT, ...(index > 0 ? { break: 1 } : {}) })
      ),
    }),
  ],
  rule: (lib) => [
    new lib.Paragraph({
      border: {
        bottom: { style: lib.BorderStyle.SINGLE, size: 6, color: '999999', space: 1 },
      },
      children: [],
    }),
  ],
};

/** The Word paragraphs for the blocks. Each numbered list starts again at 1. */
export function wordParagraphs(lib, blocks) {
  const context = { listNumber: 0 };
  return blocks.flatMap((block) => {
    const paragraphsOf = Object.hasOwn(WORD_BLOCKS, block.type) ? WORD_BLOCKS[block.type] : null;
    return paragraphsOf ? paragraphsOf(lib, block, context) : [];
  });
}

/**
 * A Word file of the text.
 * @param {{ title: string, body: string }} doc
 * @param {object} [lib] the docx library (a test passes it; the page loads it)
 * @returns {Promise<Blob>}
 */
export async function buildDocx({ title, body }, lib) {
  const docx = lib ?? (await import('docx'));
  const blocks = parseBlocks(body);
  const document = new docx.Document({
    title: String(title ?? ''),
    creator: '',
    numbering: numberingConfig(docx, listStarts(blocks)),
    sections: [{ children: wordParagraphs(docx, blocks) }],
  });
  return docx.Packer.toBlob(document);
}
