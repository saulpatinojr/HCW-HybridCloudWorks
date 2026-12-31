/**
 * The browser's half of a piece's outputs. What must hold: it names the same
 * places and checklist lines as the server, every link stays in the admin and
 * opens a page that exists, and only a server without the route reads as
 * "not yet".
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { navItemFor } from '@/config/adminNav';
import { isAdminPath } from '@/lib/itemLinks';
import {
  CHECKLIST_IDS,
  OUTPUT_SOURCE_IDS,
} from '../../../../../../functions/src/lib/cms/piece-outputs/sources.js';

const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: (...args) => getJSON(...args) }));

const { CHECKLIST_LINES, OUTPUT_PLACES, loadPieceOutputs, outputStatus } =
  await import('./outputPlaces');

const failure = (status, message) => Object.assign(new Error(message), { status });

beforeEach(() => {
  getJSON.mockReset();
});

describe('the lists', () => {
  it('name what the server names, in its order', () => {
    expect(Object.keys(OUTPUT_PLACES)).toEqual([...OUTPUT_SOURCE_IDS]);
    expect(Object.keys(CHECKLIST_LINES)).toEqual([...CHECKLIST_IDS]);
  });

  it.each([
    ['social', { status: 'scheduled' }, '/admin/social-hub?tab=queue'],
    ['social', { status: 'published' }, '/admin/social-hub?tab=published'],
    ['social', { status: 'draft' }, '/admin/social-hub?tab=compose&contentId=piece%2F1'],
    ['newsletter', { status: 'sent' }, '/admin/newsletter-hub?tab=published&issue=r-1'],
    ['newsletter', { status: 'draft', kept: true }, '/admin/newsletter-hub?tab=drafts&issue=r-1'],
    ['newsletter', { status: 'draft' }, '/admin/newsletter-hub?tab=newsletter&issue=r-1'],
    [
      'lessons',
      { status: 'draft', provider: 'azure', examCode: 'EX-1' },
      '/admin/listen-and-learn?tab=review&platform=azure&exam=EX-1&chapter=r-1',
    ],
    [
      'lessons',
      { status: 'published', provider: 'azure', examCode: 'EX-1' },
      '/admin/listen-and-learn?platform=azure&exam=EX-1',
    ],
    [
      'books',
      { provider: 'azure', examCode: 'EX-1' },
      '/admin/listen-and-learn?platform=azure&exam=EX-1',
    ],
    ['podcast', {}, '/admin/recording-hub?tab=transcripts&transcript=r-1'],
    ['evidence', {}, '/admin/ambassador?tab=evidence&evidence=r-1'],
    ['pieces', { contentStatus: 'drafting' }, '/admin/drafts?draft=r-1'],
    ['recordings', {}, '/admin/recording-hub?tab=recordings&recording=r-1'],
    ['images', {}, '/admin/image-gallery?q=piece%2F1'],
  ])('opens a record of %s %j', (id, row, expected) => {
    const href = OUTPUT_PLACES[id].href({ id: 'r-1', ...row }, 'piece/1');
    expect(href).toBe(expected);
    expect(isAdminPath(href)).toBe(true);
    expect(navItemFor(href.split('?')[0])).not.toBeNull();
  });

  it('gives a missing line a link only to an admin page', () => {
    for (const { href } of Object.values(CHECKLIST_LINES)) {
      if (href) expect(isAdminPath(href('piece-1'))).toBe(true);
    }
  });

  it('words a status, and has none for a record without one', () => {
    expect(outputStatus({ status: 'scheduled' })).toMatchObject({
      label: 'Scheduled',
      tone: 'warn',
    });
    expect(outputStatus({ status: 'under_review' }).label).toBe('Under review');
    expect(outputStatus({ status: '' })).toBeNull();
  });
});

describe('loadPieceOutputs', () => {
  it('asks for the one piece, and leaves out what this build has no words for', async () => {
    getJSON.mockResolvedValue({
      sources: [
        { id: 'social', read: true, rows: [] },
        { id: 'later', read: true, rows: [] },
      ],
      checklist: [
        { id: 'cover', state: 'done' },
        { id: 'later', state: 'done' },
      ],
    });
    const read = await loadPieceOutputs('piece/1');
    expect(getJSON).toHaveBeenCalledWith('cms/content/piece%2F1/outputs');
    expect(read.sources.map(({ id }) => id)).toEqual(['social']);
    expect(read.checklist.map(({ id }) => id)).toEqual(['cover']);
  });

  it('tells a server without the route from one that has no such piece', async () => {
    getJSON.mockRejectedValue(
      failure(404, 'cms/content/x/outputs failed with HTTP 404. Try again.')
    );
    expect((await loadPieceOutputs('x')).supported).toBe(false);
    getJSON.mockRejectedValue(failure(404, 'No piece of content has that id.'));
    await expect(loadPieceOutputs('x')).rejects.toThrow();
  });
});
