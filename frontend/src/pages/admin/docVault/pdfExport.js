/**
 * The Doc Vault's "Download .pdf": the blocks docBlocks.js reads, written onto
 * PDF pages (pdfWriter.js lays out the text). docExport.js is the module the
 * page loads, and loads this one with it; jsPDF itself is loaded only when a
 * file is made.
 */
import { parseBlocks } from './docBlocks';
import { toPdfText } from './pdfText';
import { BODY_SIZE, HEADING_SIZES, INDENT, PAGE, PdfWriter } from './pdfWriter';

export { toPdfText };

function writeList(writer, block) {
  const counters = [0, 0, 0];
  for (const item of block.items) {
    counters[item.level] += 1;
    counters.fill(0, item.level + 1);
    const left = PAGE.margin + INDENT * (item.level + 1);
    const first = writer.write(item.runs, { left });
    // The marker sits beside the item's first line, on the page that line went to.
    const current = writer.pdf.getCurrentPageInfo().pageNumber;
    writer.pdf.setPage(first.page);
    writer.setFont({}, BODY_SIZE);
    if (item.ordered) {
      writer.pdf.text(`${counters[item.level]}.`, left - 4, first.baseline, { align: 'right' });
    } else {
      writer.pdf.circle(left - 8, first.baseline - BODY_SIZE * 0.3, 1.6, 'F');
    }
    writer.pdf.setPage(current);
  }
}

const PARAGRAPH_GAP = BODY_SIZE * 0.6;

function writeQuote(writer, block) {
  const { pdf } = writer;
  const top = writer.y;
  const page = pdf.getNumberOfPages();
  for (const runs of block.lines) writer.write(runs, { left: PAGE.margin + INDENT, italic: true });
  // The bar beside a quote is drawn only when the quote stayed on one page.
  if (page === pdf.getNumberOfPages()) {
    pdf.setDrawColor(170, 170, 170);
    pdf.setLineWidth(2);
    pdf.line(PAGE.margin + 6, top + 2, PAGE.margin + 6, writer.y - 2);
  }
  writer.gap(PARAGRAPH_GAP);
}

/** How each block type is written; `index` is the block's place in the text. */
const PDF_BLOCKS = {
  heading: (writer, block, index) => {
    const size = HEADING_SIZES[block.level - 1];
    if (index > 0) writer.gap(size * 0.4);
    writer.write(block.runs, { size, bold: true });
    writer.gap(size * 0.3);
  },
  paragraph: (writer, block) => {
    for (const runs of block.lines) writer.write(runs);
    writer.gap(PARAGRAPH_GAP);
  },
  list: (writer, block) => {
    writeList(writer, block);
    writer.gap(PARAGRAPH_GAP);
  },
  quote: writeQuote,
  code: (writer, block) => {
    for (const line of block.lines) writer.write([{ text: line, code: true }], { size: 9.5 });
    writer.gap(PARAGRAPH_GAP);
  },
  rule: (writer) => writer.rule(),
};

/** The blocks written onto the PDF. */
export function writePdfBlocks(pdf, blocks) {
  const writer = new PdfWriter(pdf);
  blocks.forEach((block, index) => {
    if (Object.hasOwn(PDF_BLOCKS, block.type)) PDF_BLOCKS[block.type](writer, block, index);
  });
  return writer;
}

/**
 * A PDF file of the text.
 * @param {{ title: string, body: string }} doc
 * @param {Function} [JsPdf] the jsPDF class (a test passes it; the page loads it)
 * @returns {Promise<Blob>}
 */
export async function buildPdf({ title, body }, JsPdf) {
  const Pdf = JsPdf ?? (await import('jspdf')).jsPDF;
  const pdf = new Pdf({ unit: 'pt', format: 'letter' });
  pdf.setProperties({ title: toPdfText(title), creator: '' });
  writePdfBlocks(pdf, parseBlocks(body));
  return pdf.output('blob');
}
