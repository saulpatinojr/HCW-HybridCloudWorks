/**
 * Renaming a folder, the page's pure half (folderRenameModel.js): the name
 * box's checks, the words for each refusal, the loop that asks again while
 * documents are still moving, and the rail's count for a folder renamed
 * while Trash is shown. Every name here is made up.
 */
import { describe, expect, it, vi } from 'vitest';
import { FOLDER_RENAME_ROUTE } from './docVaultModel';
import { foldersWhileInTrash } from './foldersModel';
import {
  MAX_RENAME_REQUESTS,
  RENAME_NOT_AVAILABLE_YET,
  leftBehindWords,
  renameFailure,
  renameProblem,
  renameUntilDone,
  renamingWords,
} from './folderRenameModel';

const FOLDERS = [
  { name: 'Letter', builtIn: true },
  { name: 'Tax papers', builtIn: false },
  { name: 'House', builtIn: false },
];

describe('the name a folder can be renamed to', () => {
  it('follows the rules of a new folder’s name', () => {
    expect(renameProblem('', FOLDERS)).toBe('Give the folder a name.');
    expect(renameProblem('a'.repeat(41), FOLDERS)).toMatch(/at most 40 characters/);
    expect(renameProblem('Tax\npapers', FOLDERS)).toMatch(/line break or a tab/);
    expect(renameProblem('Tax\u200bpapers', FOLDERS)).toMatch(/invisible characters/);
    expect(renameProblem(' TRASH ', FOLDERS)).toBe('That name is already used by the page.');
    expect(renameProblem('Bills', FOLDERS)).toBeNull();
  });

  it('cannot be a built-in folder’s name, whatever its capitals or spelling', () => {
    for (const taken of ['Letter', 'letter', ' LETTER ', 'Ｌｅｔｔｅｒ']) {
      expect(renameProblem(taken, FOLDERS), taken).toBe(
        'There is already a folder with that name.'
      );
    }
  });

  it('leaves another folder of the owner’s own to the server, and allows the folder’s own name', () => {
    // A rename that stopped part-way is finished by typing the new name again.
    expect(renameProblem('House', FOLDERS)).toBeNull();
    expect(renameProblem('tax PAPERS', FOLDERS)).toBeNull();
    expect(renameProblem('Tax papers', FOLDERS)).toBeNull();
  });

  it('is not held to the limit on how many folders there are', () => {
    const full = Array.from({ length: 30 }, (_unused, n) => ({ name: `F${n}`, builtIn: false }));
    expect(renameProblem('Bills', full)).toBeNull();
  });
});

describe('the words for a failed rename', () => {
  const failed = (status, code, message) => Object.assign(new Error(message), { status, code });

  it('says a server without the route is waiting for its deploy', () => {
    expect(RENAME_NOT_AVAILABLE_YET).toContain(
      'Renaming a folder arrives with the next server deploy'
    );
    expect(renameFailure(failed(404))).toBe(RENAME_NOT_AVAILABLE_YET);
    expect(renameFailure(failed(405))).toBe(RENAME_NOT_AVAILABLE_YET);
    // The route's own 404 carries a code, and is a different sentence.
    expect(renameFailure(failed(404, 'FOLDER_NOT_FOUND'))).toMatch(/no longer there/);
  });

  it('repeats the server’s sentence for a name it refused, which never holds the name', () => {
    expect(
      renameFailure(failed(400, 'INVALID', 'A folder name can be at most 40 characters.'))
    ).toBe('A folder name can be at most 40 characters.');
  });

  it('has a sentence for a request too large, and for anything else', () => {
    expect(renameFailure(failed(413, 'TOO_LARGE'))).toMatch(/could not be renamed/);
    expect(renameFailure(undefined)).toMatch(/could not be renamed/);
  });

  it('counts what is left, and what stayed behind', () => {
    expect(renamingWords(null)).toBe('Renaming…');
    expect(renamingWords(0)).toBe('Renaming…');
    expect(renamingWords(12)).toBe('Renaming… 12 left');
    expect(leftBehindWords(0)).toBeNull();
    expect(leftBehindWords(undefined)).toBeNull();
    expect(leftBehindWords(1)).toMatch(/^1 document stayed/);
    expect(leftBehindWords(3)).toMatch(/^3 documents stayed/);
  });
});

describe('asking until the server says the rename is done', () => {
  const request = { name: 'Tax papers', newName: 'Bills' };

  it('is one request when the server finishes in one', async () => {
    const post = vi.fn(async () => ({ ok: true, done: true, moved: 3 }));
    expect(await renameUntilDone(post, request)).toMatchObject({ done: true, moved: 3 });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(FOLDER_RENAME_ROUTE, {
      name: 'Tax papers',
      newName: 'Bills',
    });
  });

  it('sends the same request again while documents are left, and reports how many', async () => {
    const answers = [
      { done: false, moved: 100, remaining: 150 },
      { done: false, moved: 100, remaining: 50 },
      { done: true, moved: 50, remaining: 0 },
    ];
    const post = vi.fn(async () => answers.shift());
    const onProgress = vi.fn();
    expect(await renameUntilDone(post, { ...request, onProgress })).toMatchObject({ done: true });
    expect(post).toHaveBeenCalledTimes(3);
    expect(new Set(post.mock.calls.map((call) => JSON.stringify(call))).size).toBe(1);
    expect(onProgress.mock.calls).toEqual([[150], [50]]);
  });

  it('takes an answer with no `done` as done, so an unexpected shape cannot loop', async () => {
    const post = vi.fn(async () => ({ ok: true }));
    await renameUntilDone(post, request);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('stops after three requests in a row that moved nothing', async () => {
    const answers = [
      { done: false, moved: 5, remaining: 2 },
      { done: false, moved: 0, remaining: 2 },
      { done: false, moved: 0, remaining: 2 },
      { done: false, moved: 0, remaining: 2 },
    ];
    const post = vi.fn(async () => answers.shift());
    await expect(renameUntilDone(post, request)).rejects.toMatchObject({
      code: 'RENAME_STALLED',
      partWay: true,
    });
    expect(post).toHaveBeenCalledTimes(4);
  });

  it(`never makes more than ${MAX_RENAME_REQUESTS} requests`, async () => {
    const post = vi.fn(async () => ({ done: false, moved: 1, remaining: 9 }));
    await expect(renameUntilDone(post, request)).rejects.toMatchObject({ code: 'RENAME_STALLED' });
    expect(post).toHaveBeenCalledTimes(MAX_RENAME_REQUESTS);
  });

  it('marks a failure as part-way only when an earlier request had been answered', async () => {
    const refused = Object.assign(new Error('refused'), { status: 409, code: 'FOLDER_EXISTS' });
    await expect(
      renameUntilDone(async () => {
        throw refused;
      }, request)
    ).rejects.toMatchObject({ code: 'FOLDER_EXISTS', partWay: false });

    const answers = [{ done: false, moved: 100, remaining: 5 }];
    const post = async () => {
      if (answers.length) return answers.shift();
      throw Object.assign(new Error('down'), { status: 500 });
    };
    await expect(renameUntilDone(post, request)).rejects.toMatchObject({
      status: 500,
      partWay: true,
    });
  });
});

describe('the rail while Trash is shown, after a rename', () => {
  const kept = [
    { name: 'Letter', builtIn: true, count: 4 },
    { name: 'Tax papers', builtIn: false, count: 7 },
    { name: 'House', builtIn: false, count: 2 },
  ];
  const named = (...names) => names.map((name) => ({ name, builtIn: name === 'Letter' }));

  it('a folder renamed where it stands keeps the count it had', () => {
    expect(foldersWhileInTrash(kept, named('Letter', 'Bills', 'House'))).toEqual([
      { name: 'Letter', builtIn: true, count: 4 },
      { name: 'Bills', builtIn: false, count: 7 },
      { name: 'House', builtIn: false, count: 2 },
    ]);
  });

  it('a folder removed and another added is not taken for a rename', () => {
    expect(foldersWhileInTrash(kept, named('Letter', 'House', 'Garden'))).toEqual([
      { name: 'Letter', builtIn: true, count: 4 },
      { name: 'House', builtIn: false, count: 2 },
      { name: 'Garden', builtIn: false, count: 0 },
    ]);
  });
});
