/**
 * An `.xlsx` workbook as CSV text, read in the browser, so a program's points
 * sheet can be imported as it was downloaded. An .xlsx file is a zip of XML
 * files; `fflate` (already used by the lab downloads) opens it and the
 * browser's own XML reader does the rest. Nothing is sent anywhere here.
 *
 * Only what an import needs is read: each visible sheet's cells as text, with
 * a date cell as YYYY-MM-DD. Formulas give the value the file saved.
 */

/** The largest file, and the most the parts read may unpack to, together. */
export const WORKBOOK_MAX_BYTES = 10_000_000;
const UNPACKED_MAX_BYTES = 60_000_000;
/** The widest row read; a stray cell far to the right must not make every row that long. */
const COLUMNS_MAX = 200;

const DAY_MS = 86_400_000;

/** Number formats that are dates in every workbook (ECMA-376, 18.8.30). */
const BUILT_IN_DATES = new Set([14, 15, 16, 17, 22]);

export class WorkbookError extends Error {}

const elements = (node, name) => [...node.getElementsByTagNameNS('*', name)];

/** Does a workbook's own number format write a date? Quoted words and [colours] are not looked at. */
function isDateFormat(code) {
  const bare = String(code || '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
  return /y/i.test(bare) || (/d/i.test(bare) && /m/i.test(bare));
}

/** For each cell style, whether it shows a date. */
function dateStyles(styles) {
  if (!styles) return [];
  const own = new Map(
    elements(styles, 'numFmt').map((format) => [
      Number(format.getAttribute('numFmtId')),
      format.getAttribute('formatCode'),
    ])
  );
  const [cellFormats] = elements(styles, 'cellXfs');
  return (cellFormats ? elements(cellFormats, 'xf') : []).map((format) => {
    const id = Number(format.getAttribute('numFmtId'));
    return own.has(id) ? isDateFormat(own.get(id)) : BUILT_IN_DATES.has(id);
  });
}

/** Excel counts days from the end of 1899 (or from 1904 in some workbooks). */
function serialToDay(serial, from1904) {
  const start = from1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const day = new Date(start + Math.floor(serial) * DAY_MS);
  return Number.isNaN(day.getTime()) ? '' : day.toISOString().slice(0, 10);
}

/** The text of a shared or inline string: its runs joined, a phonetic guide left out. */
const stringText = (node) =>
  elements(node, 't')
    .filter((text) => text.parentNode.localName !== 'rPh')
    .map((text) => text.textContent)
    .join('');

/** "BC12" as the column's index, or -1. */
function columnIndex(reference) {
  const letters = /^[A-Z]+/.exec(reference || '')?.[0];
  if (!letters) return -1;
  return [...letters].reduce((sum, ch) => sum * 26 + ch.charCodeAt(0) - 64, 0) - 1;
}

function cellText(cell, { strings, isDate, from1904 }) {
  const type = cell.getAttribute('t');
  if (type === 'inlineStr') return stringText(cell);
  const value = elements(cell, 'v')[0]?.textContent ?? '';
  if (type === 's') return strings[Number(value)] ?? '';
  if (type === 'd') return value.slice(0, 10);
  const plainNumber = (!type || type === 'n') && value !== '';
  return plainNumber && isDate[Number(cell.getAttribute('s'))]
    ? serialToDay(Number(value), from1904)
    : value;
}

const csvCell = (text) => (/[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);

function sheetCsv(sheet, facts) {
  return elements(sheet, 'row')
    .map((row) => {
      const cells = [];
      for (const cell of elements(row, 'c')) {
        const at = columnIndex(cell.getAttribute('r'));
        const index = at === -1 ? cells.length : at;
        if (index < COLUMNS_MAX) cells[index] = cellText(cell, facts).trim();
      }
      return Array.from(cells, (text) => csvCell(text ?? '')).join(',');
    })
    .filter((line) => /[^,]/.test(line))
    .join('\n');
}

/** Open the zip, keeping only the parts read here, each held to a size. */
async function openParts(bytes) {
  const { unzipSync, strFromU8 } = await import('fflate');
  let files;
  let unpacked = 0;
  try {
    files = unzipSync(bytes, {
      filter: ({ name, originalSize }) => {
        const read =
          /^xl\/(workbook|sharedStrings|styles)\.xml$|^xl\/_rels\/|^xl\/worksheets\/[^/]+\.xml$/;
        if (!read.test(name)) return false;
        unpacked += originalSize;
        if (unpacked > UNPACKED_MAX_BYTES)
          throw new WorkbookError('The spreadsheet is too large to read.');
        return true;
      },
    });
  } catch (error) {
    if (error instanceof WorkbookError) throw error;
    throw new WorkbookError(
      'That file is not a spreadsheet this can open. Save it as .xlsx or .csv.'
    );
  }
  return (name) => {
    if (!files[name]) return null;
    const parsed = new DOMParser().parseFromString(strFromU8(files[name]), 'application/xml');
    if (elements(parsed, 'parsererror').length) {
      throw new WorkbookError(
        'Part of the spreadsheet could not be read. Save it again and retry.'
      );
    }
    return parsed;
  };
}

/** Where a sheet's file is inside the zip, from the workbook's list of links. */
function sheetPath(target) {
  return target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
}

/**
 * The visible sheets that hold anything: `[{ name, csv }]`, in the workbook's
 * order. Throws a WorkbookError whose message can be shown as it is.
 */
export async function readWorkbook(bytes) {
  if (bytes.length > WORKBOOK_MAX_BYTES) {
    throw new WorkbookError('The file is over 10 MB. Save only the points sheet and try again.');
  }
  // The first bytes of the older Excel format, which is not a zip.
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) {
    throw new WorkbookError(
      'This is the older .xls format. Open it in Excel, choose Save As, pick Excel Workbook (.xlsx), and choose that file.'
    );
  }
  const part = await openParts(bytes);
  const workbook = part('xl/workbook.xml');
  if (!workbook) {
    throw new WorkbookError(
      'That file is not a spreadsheet this can open. Save it as .xlsx or .csv.'
    );
  }
  const links = part('xl/_rels/workbook.xml.rels');
  const targets = new Map(
    (links ? elements(links, 'Relationship') : []).map((link) => [
      link.getAttribute('Id'),
      link.getAttribute('Target') || '',
    ])
  );
  const shared = part('xl/sharedStrings.xml');
  const facts = {
    strings: shared ? elements(shared, 'si').map(stringText) : [],
    isDate: dateStyles(part('xl/styles.xml')),
    from1904: ['1', 'true'].includes(elements(workbook, 'workbookPr')[0]?.getAttribute('date1904')),
  };
  return elements(workbook, 'sheet')
    .filter((sheet) => !/hidden/i.test(sheet.getAttribute('state') || ''))
    .map((sheet) => {
      const link = [...sheet.attributes].find(
        (attribute) => attribute.localName === 'id' && attribute.prefix
      );
      const file = part(sheetPath(targets.get(link?.value) || ''));
      return {
        name: sheet.getAttribute('name') || 'Sheet',
        csv: file ? sheetCsv(file, facts) : '',
      };
    })
    .filter((sheet) => sheet.csv);
}
