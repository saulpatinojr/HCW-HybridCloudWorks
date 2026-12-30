/**
 * What a piece covers, the browser's half (lib/relations.js). The list of
 * sources and the bound are held to the server's
 * (functions/src/lib/cms/relation-rules.js); a save sends references and
 * nothing else; and the "which pieces name this record" read answers no
 * rows from a server that does not know the question.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RELATIONS_MAX as SERVER_RELATIONS_MAX,
  RELATION_SOURCE_IDS as SERVER_RELATION_SOURCE_IDS,
  cleanRelations,
  relationKey as serverRelationKey,
} from '../../../functions/src/lib/cms/relation-rules.js';

const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: (...args) => getJSON(...args) }));

const { recordSourceById } = await import('./recordSources');
const {
  RELATIONS_MAX,
  RELATION_SOURCE_IDS,
  loadRelatedPieces,
  relationFromRow,
  relationKey,
  relationSourceLabel,
  relationsOf,
  relationsToSave,
} = await import('./relations');

beforeEach(() => {
  getJSON.mockReset();
});

describe('the relation sources', () => {
  it('are the server’s, in the same order, with the same bound', () => {
    expect(RELATION_SOURCE_IDS).toEqual([...SERVER_RELATION_SOURCE_IDS]);
    expect(RELATIONS_MAX).toBe(SERVER_RELATIONS_MAX);
  });

  it('are each a record source this build offers, with a label and a link', () => {
    for (const id of RELATION_SOURCE_IDS) {
      const source = recordSourceById(id);
      expect(source, id).not.toBeNull();
      expect(source.hasLink, id).toBe(true);
      expect(relationSourceLabel(id)).toBe(source.label);
    }
    expect(RELATION_SOURCE_IDS).not.toContain('recordings');
  });

  it('compare two references the way the server does', () => {
    const ref = { source: 'labs', id: 'example-lab' };
    expect(relationKey(ref)).toBe(serverRelationKey(ref));
  });
});

describe('relationsOf', () => {
  it('keeps each usable entry once, with what the server said of it', () => {
    const answered = [
      {
        source: 'labs',
        id: 'example-lab',
        title: 'Example lab',
        url: 'https://example.com/lab',
        found: true,
      },
      { source: 'labs', id: 'example-lab' },
      { source: 'certifications', id: 'example-cert', found: false },
      { source: 'content', id: 'example-piece' },
      { source: 'recordings', id: 'rec-1' },
      'not a reference',
      null,
    ];
    expect(relationsOf(answered)).toEqual([answered[0], answered[2], answered[3]]);
  });

  it('reads anything that is not a list as no relations', () => {
    for (const value of [undefined, null, '', 'labs', {}, 7])
      expect(relationsOf(value)).toEqual([]);
  });
});

describe('relationsToSave', () => {
  it('sends the two words of each reference and nothing else', () => {
    const shown = [
      {
        source: 'labs',
        id: ' example-lab ',
        title: 'Example lab',
        url: 'https://example.com/lab',
        found: true,
      },
      { source: 'content', id: 'example-piece' },
    ];
    const sent = relationsToSave(shown);
    expect(sent).toEqual([
      { source: 'labs', id: 'example-lab' },
      { source: 'content', id: 'example-piece' },
    ]);
    // The server's own cleaner changes nothing in what is sent.
    expect(cleanRelations(sent)).toEqual(sent);
  });
});

describe('relationFromRow', () => {
  it('keeps the reference, and the name and link the row showed', () => {
    const row = {
      id: 7,
      title: ' Example lab ',
      url: 'https://example.com/lab',
      technology: 'azure',
    };
    expect(relationFromRow(row, 'labs')).toEqual({
      source: 'labs',
      id: '7',
      title: 'Example lab',
      url: 'https://example.com/lab',
      found: true,
    });
    expect(relationFromRow({ id: 'x', title: 'No link' }, 'speaking').url).toBeNull();
  });
});

describe('loadRelatedPieces', () => {
  const rows = [{ id: 'piece-1', title: 'Example piece', date: '2026-03-01', url: null }];

  it('asks the record route for the pieces that name the record', async () => {
    getJSON.mockResolvedValue({ rows, relatedTo: { source: 'speaking', id: 'talk 1' } });
    const out = await loadRelatedPieces('speaking', 'talk 1');
    expect(getJSON).toHaveBeenCalledWith(
      'cms/records/content?relatedSource=speaking&relatedId=talk+1'
    );
    expect(out).toEqual({ supported: true, rows });
  });

  it('answers no rows from a server that does not say which record it was asked about', async () => {
    // An older server ignores the two parameters and answers every live piece.
    getJSON.mockResolvedValue({ rows, total: 1, technologies: [] });
    expect(await loadRelatedPieces('speaking', 'talk-1')).toEqual({ supported: false, rows: [] });
  });

  it('answers no rows when the answer is about another record', async () => {
    getJSON.mockResolvedValue({ rows, relatedTo: { source: 'speaking', id: 'talk-2' } });
    expect(await loadRelatedPieces('speaking', 'talk-1')).toEqual({ supported: false, rows: [] });
  });
});
