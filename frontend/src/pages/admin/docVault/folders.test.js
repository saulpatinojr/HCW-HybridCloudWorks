/**
 * The page's side of the owner's own folders (docVaultModel.js) and of
 * "Write notes with AI" (fileNotesModel.js, useVaultFolders.js): which folders
 * are shown, with and without a server that sends a folder list; the checks
 * on a new name; where notes go; and the sentence for each failure.
 *
 * Every name here is made up.
 */
import { describe, expect, it } from 'vitest';
import {
  CATEGORIES,
  MAX_FOLDER_CHARS,
  MAX_OWN_FOLDERS,
  canAddFolders,
  emptyForm,
  folderNameProblem,
  folderNamesOf,
  foldersFromAnswer,
  foldersOf,
  formProblem,
} from './docVaultModel';
import { categoryOptions, foldersWhileInTrash, tidyFolderName } from './foldersModel';
import {
  NOTES_NOT_AVAILABLE_YET,
  notesAddedBelow,
  notesFailure,
  notesPlacement,
  notesRouteMissing,
} from './fileNotesModel';
import { FOLDERS_NOT_AVAILABLE_YET, folderFailure, folderRouteMissing } from './useVaultFolders';

const error = (status, code, message = 'x') => Object.assign(new Error(message), { status, code });

describe('the folders the page shows', () => {
  const answered = [
    ...CATEGORIES.map((name) => ({ name, builtIn: true, count: name === 'Letter' ? 2 : 0 })),
    { name: 'Tax papers', builtIn: false, count: 1 },
    { name: 'House', builtIn: false, count: 0 },
  ];

  it("are the server's list when it sent one: built-in first, then the owner's in the order added", () => {
    const list = { counts: { Letter: 2 }, folders: foldersFromAnswer(answered) };
    expect(folderNamesOf(list)).toEqual([...CATEGORIES, 'Tax papers', 'House']);
    expect(foldersOf(list).at(-2)).toEqual({ name: 'Tax papers', builtIn: false, count: 1 });
    expect(canAddFolders(list)).toBe(true);
  });

  it('are the built-in categories the list counts, from a server that sends no folder list', () => {
    const list = {
      counts: { Letter: 2, Notes: 0, Other: 1 },
      folders: foldersFromAnswer(undefined),
    };
    expect(list.folders).toBeNull();
    expect(canAddFolders(list)).toBe(false);
    expect(foldersOf(list)).toEqual([
      { name: 'Letter', builtIn: true, count: 2 },
      { name: 'Notes', builtIn: true, count: 0 },
      { name: 'Other', builtIn: true, count: 1 },
    ]);
  });

  it('are every built-in category, with no count, before any answer', () => {
    expect(folderNamesOf(undefined)).toEqual([...CATEGORIES]);
    expect(
      foldersOf({ counts: null, folders: null }).every((f) => f.builtIn && f.count === null)
    ).toBe(true);
    expect(canAddFolders(undefined)).toBe(false);
  });

  it('pass over a row that is not a folder, and read a missing count as unknown', () => {
    expect(
      foldersFromAnswer([
        null,
        7,
        { name: '' },
        { name: 'A' },
        { name: 'B', builtIn: false, count: 3 },
      ])
    ).toEqual([
      { name: 'A', builtIn: true, count: null },
      { name: 'B', builtIn: false, count: 3 },
    ]);
    for (const bad of [undefined, null, 'x', {}]) expect(foldersFromAnswer(bad)).toBeNull();
  });
});

describe('a new folder name', () => {
  const folders = [
    { name: 'Letter', builtIn: true },
    { name: 'Tax papers', builtIn: false },
  ];

  it('is fine when it is new, 1 to 40 characters, and not a name the page uses', () => {
    expect(folderNameProblem('House', folders)).toBeNull();
    expect(folderNameProblem(`  ${'a'.repeat(MAX_FOLDER_CHARS)}  `, folders)).toBeNull();
  });

  it.each([
    ['', /Give the folder a name/],
    ['   ', /Give the folder a name/],
    ['a'.repeat(MAX_FOLDER_CHARS + 1), /at most 40 characters/],
    ['Tax\tpapers', /line break or a tab/],
    ['trash', /already used by the page/],
    ['All  Documents', /already used by the page/],
    ['LETTER', /already a folder/],
    ['tax   papers', /already a folder/],
  ])('refuses %j', (name, words) => {
    expect(folderNameProblem(name, folders)).toMatch(words);
  });

  it(`refuses one more than ${MAX_OWN_FOLDERS} of the owner's own`, () => {
    const full = Array.from({ length: MAX_OWN_FOLDERS }, (_, n) => ({
      name: `Folder ${n}`,
      builtIn: false,
    }));
    expect(folderNameProblem('One more', full)).toMatch(/at most 30 folders/);
    expect(folderNameProblem('One more', full.slice(1))).toBeNull();
  });
});

describe("the form accepts a folder of the owner's own", () => {
  const form = { ...emptyForm('Tax papers'), title: 'Made-up return', body: 'Made-up text.' };

  it("when the server's list names it, and not otherwise", () => {
    expect(formProblem(form, [...CATEGORIES, 'Tax papers'])).toBeNull();
    expect(formProblem(form)).toBe('Choose a category.');
    expect(formProblem({ ...form, category: 'Letter' })).toBeNull();
  });
});

describe('a folder write that fails', () => {
  it('says folders arrive with the next deploy when the server has no such route', () => {
    for (const status of [404, 405]) {
      expect(folderRouteMissing(error(status))).toBe(true);
      expect(folderFailure(error(status))).toBe(FOLDERS_NOT_AVAILABLE_YET);
    }
    // The route's own 404 carries a code: that is a folder that is not there.
    expect(folderRouteMissing(error(404, 'FOLDER_NOT_FOUND'))).toBe(false);
  });

  it.each([
    ['FOLDER_EXISTS', /already a folder/],
    ['FOLDER_LIMIT', /most folders/],
    ['FOLDER_NOT_EMPTY', /still holds documents/],
    ['FOLDER_BUILT_IN', /built-in folder cannot be removed/],
    ['FOLDER_NOT_FOUND', /no longer there/],
    ['CONFLICT', /changed somewhere else/],
  ])('has a sentence for %s', (code, words) => {
    expect(folderFailure(error(409, code))).toMatch(words);
  });

  it("uses the server's own sentence for a name it refuses, and a plain one for anything else", () => {
    expect(folderFailure(error(400, 'INVALID', 'name can be at most 40 characters.'))).toBe(
      'name can be at most 40 characters.'
    );
    expect(folderFailure(error(403))).toMatch(/publisher role/);
    expect(folderFailure(error(500, 'INTERNAL', 'stack trace'))).toMatch(/could not be changed/);
    expect(folderFailure(new Error('Failed to fetch'))).toMatch(/could not be changed/);
  });
});

describe('where notes go', () => {
  it('into the box when it is empty, or still holds what an earlier press wrote', () => {
    expect(notesPlacement('', '')).toBe('fill');
    expect(notesPlacement('   \n', '')).toBe('fill');
    expect(notesPlacement('- Earlier notes', '- Earlier notes')).toBe('fill');
  });

  it('beside it, as a suggestion, when the box holds text the owner typed or changed', () => {
    expect(notesPlacement('My own words', '')).toBe('offer');
    expect(notesPlacement('- Earlier notes, edited', '- Earlier notes')).toBe('offer');
  });

  it('"Add below" keeps what was typed, then a blank line, then the notes', () => {
    expect(notesAddedBelow('My own words\n\n', '- A note')).toBe('My own words\n\n- A note');
  });
});

describe('notes that did not arrive', () => {
  it('say the button arrives with the next deploy when the server has no such route', () => {
    for (const status of [404, 405]) {
      expect(notesRouteMissing(error(status))).toBe(true);
      expect(notesFailure(error(status))).toBe(NOTES_NOT_AVAILABLE_YET);
    }
    expect(notesRouteMissing(error(404, 'NOT_FOUND'))).toBe(false);
  });

  it.each([
    [422, 'UNREADABLE', /could not be read/],
    [422, 'NO_FILE', /no stored file/],
    [409, 'NOTES_SWITCHED_OFF', /switched off/],
    [503, 'AI_NOT_CONFIGURED', /Claude API first and Microsoft Foundry second/],
    [429, 'DAILY_CAP', /limit for AI notes/],
    [504, 'TIMEOUT', /took too long/],
    [502, 'AI_FAILED', /did not answer/],
    [502, 'INVALID_ANSWER', /no notes that could be used/],
    [409, 'IN_TRASH', /in Trash/],
    [404, 'NOT_FOUND', /no longer in the vault/],
  ])('have one sentence for %i %s', (status, code, words) => {
    expect(notesFailure(error(status, code, 'the server said something else'))).toMatch(words);
  });

  it('never repeat a sentence the page did not write', () => {
    expect(notesFailure(error(500, 'INTERNAL', 'stack trace'))).toMatch(
      /could not be written this time/
    );
    expect(notesFailure(error(403))).toMatch(/publisher role/);
    expect(
      notesFailure(new Error('cms/doc-vault/x/notes timed out after 60s (https://example.com)'))
    ).toMatch(/took too long/);
    expect(notesFailure(new Error('Failed to fetch'))).toMatch(/could not be written this time/);
  });
});

describe('the folder rules that live in foldersModel.js', () => {
  const kept = [
    { name: 'Letter', builtIn: true, count: 3 },
    { name: 'Tax papers', builtIn: false, count: 2 },
  ];

  it('while Trash is shown, takes the folder names from its answer and keeps the counts of the vault', () => {
    const inTrash = [
      { name: 'Letter', builtIn: true, count: 9 },
      { name: 'Tax papers', builtIn: false, count: 9 },
      { name: 'House', builtIn: false, count: 0 },
    ];
    expect(foldersWhileInTrash(kept, inTrash)).toEqual([
      ...kept,
      { name: 'House', builtIn: false, count: 0 },
    ]);
    expect(foldersWhileInTrash(kept, inTrash.slice(0, 1))).toEqual([kept[0]]);
  });

  it('answers the very list it was given when the names are the same, or when either side has none', () => {
    expect(
      foldersWhileInTrash(
        kept,
        kept.map((row) => ({ ...row, count: 7 }))
      )
    ).toBe(kept);
    expect(foldersWhileInTrash(kept, null)).toBe(kept);
    expect(foldersWhileInTrash(null, kept)).toBeNull();
  });

  it("offers a document's own category first when it is not a folder any more, and only then", () => {
    expect(categoryOptions(['Letter', 'Other'], 'Gone')).toEqual(['Gone', 'Letter', 'Other']);
    const same = ['Letter', 'Other'];
    expect(categoryOptions(same, 'Letter')).toBe(same);
    expect(categoryOptions(same, undefined)).toBe(same);
    expect(formProblem({ ...emptyForm('Gone'), title: 'T', body: 'B' }, same)).toBe(
      'Choose a category.'
    );
    expect(
      formProblem({ ...emptyForm('Gone'), title: 'T', body: 'B' }, categoryOptions(same, 'Gone'))
    ).toBeNull();
  });

  it('keeps a name in one spelling, and names what is wrong with an invisible character', () => {
    expect(tidyFolderName('  Ｔａｘ　ｐａｐｅｒｓ ')).toBe('Tax papers');
    expect(tidyFolderName('Cafe\u0301')).toBe('Caf\u00e9');
    expect(folderNameProblem('Tax\u200bpapers')).toMatch(/invisible characters/);
    expect(folderNameProblem('Tax \u202esrepap')).toMatch(/invisible characters/);
    expect(folderNameProblem('a\tb')).toMatch(/line break or a tab/);
    expect(folderNameProblem('ｌｅｔｔｅｒ', [{ name: 'Letter', builtIn: true }])).toBe(
      'There is already a folder with that name.'
    );
    expect(folderNameProblem('Ｔｒａｓｈ')).toBe('That name is already used by the page.');
  });
});
