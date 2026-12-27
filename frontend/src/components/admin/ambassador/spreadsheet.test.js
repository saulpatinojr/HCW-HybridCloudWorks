// @vitest-environment jsdom
/** The .xlsx reader, on small workbooks made here with fflate. */
import { describe, it, expect } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { parseCsv } from '../../../../../functions/src/lib/ambassador/csv.js';
import { readWorkbook, WorkbookError } from './spreadsheet';

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function workbook({ sheets, strings = [], formats = '', styles = '', properties = '' }) {
  const files = {
    'xl/workbook.xml': `<workbook ${NS} xmlns:r="${REL}">${properties}<sheets>${sheets
      .map(
        ({ name, state }, i) =>
          `<sheet name="${name}" sheetId="${i + 1}" ${state ? `state="${state}"` : ''} r:id="rId${i + 1}"/>`
      )
      .join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
      .map(
        (_, i) =>
          `<Relationship Id="rId${i + 1}" Target="${i % 2 ? '/xl/' : ''}worksheets/sheet${i + 1}.xml"/>`
      )
      .join('')}</Relationships>`,
    'xl/sharedStrings.xml': `<sst ${NS}>${strings.map((s) => `<si>${s}</si>`).join('')}</sst>`,
    'xl/styles.xml': `<styleSheet ${NS}><numFmts>${formats}</numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/>${styles}</cellXfs></styleSheet>`,
  };
  sheets.forEach(({ rows }, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] =
      `<worksheet ${NS}><sheetData>${rows}</sheetData></worksheet>`;
  });
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
}

describe('readWorkbook', () => {
  it('reads shared, inline and formula text, dates by their style, and gaps in a row', async () => {
    const bytes = workbook({
      strings: [
        '<t>Date</t>',
        '<r><t>Acti</t></r><r><t>vity</t></r><rPh><t>no</t></rPh>',
        '<t>Survey, "one"</t>',
      ],
      formats:
        '<numFmt numFmtId="170" formatCode="[Red]d mmm yyyy"/><numFmt numFmtId="171" formatCode="0 &quot;days&quot;"/>',
      styles: '<xf numFmtId="14"/><xf numFmtId="170"/><xf numFmtId="171"/>',
      sheets: [
        {
          name: 'Points',
          rows: `<row><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="D1" t="inlineStr"><is><t>Points</t></is></c></row>
            <row><c r="A2" s="1"><v>46023</v></c><c r="B2" t="s"><v>2</v></c><c r="D2"><v>3</v></c></row>
            <row/>
            <row><c r="A3" s="2"><v>46387.5</v></c><c r="B3" t="str"><f>1</f><v>Preview</v></c><c r="D3" s="3"><v>6</v></c></row>`,
        },
      ],
    });
    const [sheet] = await readWorkbook(bytes);
    expect(sheet.name).toBe('Points');
    expect(parseCsv(sheet.csv)).toEqual([
      ['Date', 'Activity', '', 'Points'],
      ['2026-01-01', 'Survey, "one"', '', '3'],
      ['2026-12-31', 'Preview', '', '6'],
    ]);
  });

  it('lists the visible sheets that hold something, in order, and counts days from 1904 when told', async () => {
    const cell = (v) => `<row><c r="A1" s="1"><v>${v}</v></c></row>`;
    const sheets = await readWorkbook(
      workbook({
        properties: '<workbookPr date1904="1"/>',
        styles: '<xf numFmtId="14"/>',
        sheets: [
          { name: 'One', rows: cell(0) },
          { name: 'Two', rows: cell(1) },
          { name: 'Hidden', state: 'hidden', rows: cell(2) },
          { name: 'Empty', rows: '' },
        ],
      })
    );
    expect(sheets).toEqual([
      { name: 'One', csv: '1904-01-01' },
      { name: 'Two', csv: '1904-01-02' },
    ]);
  });

  it('explains an older .xls, something else, and a zip that is no workbook', async () => {
    await expect(readWorkbook(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).rejects.toThrow(
      /older \.xls/
    );
    await expect(readWorkbook(strToU8('Date,Points'))).rejects.toThrow(WorkbookError);
    await expect(readWorkbook(zipSync({ 'a.txt': strToU8('x') }))).rejects.toThrow(
      /not a spreadsheet/
    );
  });
});
