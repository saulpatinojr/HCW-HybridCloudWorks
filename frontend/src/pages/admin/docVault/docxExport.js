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
const BULLETS = 'doc-vault-bullets';

/**
 * Word's bullets. Numbered items are not a Word numbering: each is written
 * with the number listNumbers gives it, the number the PDF shows, because
 * Word's own counting restarts differently from the PDF's once lists nest
 * or a bullet comes between numbered items.
 */
function numberingConfig(lib) {
  const levels = [0, 1, 2].map((level) => ({
    level,
    format: lib.LevelFormat.BULLET,
    text: ['\u2022', '\u25e6', '\u2022'][level],
    alignment: lib.AlignmentType.START,
    style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
  }));
  return { config: [{ reference: BULLETS, levels }] };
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

/** Each block type's Word paragraphs. */
const WORD_BLOCKS = {
  heading: (lib, block) => [
    new lib.Paragraph({
      heading: lib.HeadingLevel[HEADING_LEVELS[block.level - 1]],
      children: wordRuns(lib, block.runs),
    }),
  ],
  paragraph: (lib, block) => [new lib.Paragraph({ children: wordLines(lib, block.lines) })],
  list: (lib, block) => {
    const numbers = listNumbers(block);
    return block.items.map((item, index) => {
      if (!item.ordered) {
        return new lib.Paragraph({
          numbering: { reference: BULLETS, level: item.level },
          children: wordRuns(lib, item.runs),
        });
      }
      // The number, then a tab to the hanging indent, as a Word numbered list sits.
      return new lib.Paragraph({
        indent: { left: 720 * (item.level + 1), hanging: 360 },
        children: [
          new lib.TextRun({ children: [`${numbers[index]}.`, new lib.Tab()] }),
          ...wordRuns(lib, item.runs),
        ],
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

/** The Word paragraphs for the blocks. */
export function wordParagraphs(lib, blocks) {
  return blocks.flatMap((block) => {
    const paragraphsOf = Object.hasOwn(WORD_BLOCKS, block.type) ? WORD_BLOCKS[block.type] : null;
    return paragraphsOf ? paragraphsOf(lib, block) : [];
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
    numbering: numberingConfig(docx),
    sections: [{ children: wordParagraphs(docx, blocks) }],
  });
  return docx.Packer.toBlob(document);
}
