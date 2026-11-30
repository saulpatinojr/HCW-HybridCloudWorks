/**
 * The import dialog's list of CSV files (CSV_IMPORTS) mirrors the API's
 * CSV_READERS (functions/src/lib/ambassador/import-readers.js): the same
 * reader ids in the same order, each with the same label and the same
 * evidence source. A reader added, renamed or relabelled on one side only
 * fails here.
 */
import { describe, it, expect } from 'vitest';
import {
  CSV_READERS,
  IMPORT_IDS_MAX as SERVER_IMPORT_IDS_MAX,
} from '../../../../../functions/src/lib/ambassador/import-readers.js';
import { CSV_IMPORTS, IMPORT_IDS_MAX } from './ambassadorModel';

describe('the most records one import takes', () => {
  it('is the same number here and on the API, so the dialog stops where the API would refuse', () => {
    expect(IMPORT_IDS_MAX).toBe(SERVER_IMPORT_IDS_MAX);
  });
});

describe('CSV_IMPORTS mirrors the API’s CSV_READERS', () => {
  it('lists the same readers, in order, with the same label and source', () => {
    expect(CSV_IMPORTS.map((entry) => entry.reader)).toEqual(Object.keys(CSV_READERS));
    for (const entry of CSV_IMPORTS) {
      const server = CSV_READERS[entry.reader];
      expect(entry.label, entry.reader).toBe(server.label);
      expect(entry.sourceModule, entry.reader).toBe(server.sourceModule);
    }
  });
});
