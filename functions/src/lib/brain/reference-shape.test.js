/**
 * The reference contract for the vault convention (#2177): every Second
 * Brain source sends a stable `datedAt` (never `updatedAt`), a `bodyFormat`,
 * and readable Markdown for a dialogue. One block per source, built from the
 * shape its writer stores (the writer itself where it is pure). Made-up
 * data only.
 */
import { describe, it, expect } from 'vitest';
import { SOURCES, referenceOf } from './sources.js';
import {
  DATED_FIELDS,
  REFERENCE_FORMAT,
  dialogueFromJson,
  dialogueMarkdown,
  opensWithRawData,
  shapedBody,
  stableDateOf,
  trustedDate,
} from './reference-shape.js';
import { toTranscriptDocFor, describeRecordingSource, describeArticleSource } from '../podcast/store.js';
import { validateRecordingCreate } from '../admin-integrations/recording-rules.js';
import { opensWithRawData as pluginOpensWithRawData } from '../../../../obsidian-plugin/src/vault-convention.js';

const containers = SOURCES.map(([container]) => container);

describe('reference shape: every source', () => {
  it('names where each source reads its stable date, and never updatedAt', () => {
    expect(Object.keys(DATED_FIELDS).sort()).toEqual([...containers].sort());
    for (const paths of Object.values(DATED_FIELDS))
      expect(paths.flat()).not.toContain('updatedAt');
  });

  it('tells the plugin the references carry the new fields', () => {
    expect(REFERENCE_FORMAT).toBe(2);
  });
});

describe('trustedDate', () => {
  it('keeps an ISO date or time as it was stored', () => {
    expect(trustedDate('2026-03-14')).toBe('2026-03-14');
    expect(trustedDate(' 2026-03-14T09:30:00.000Z ')).toBe('2026-03-14T09:30:00.000Z');
    expect(trustedDate('2026-03-14T09:30:00+02:00')).toBe('2026-03-14T09:30:00+02:00');
    expect(trustedDate('2024-02-29')).toBe('2024-02-29');
  });

  it('reads a Date and a stored timestamp object', () => {
    expect(trustedDate(new Date('2026-03-14T09:30:00Z'))).toBe('2026-03-14T09:30:00.000Z');
    expect(trustedDate({ _seconds: 1773480600, _nanoseconds: 0 })).toBe('2026-03-14T09:30:00.000Z');
    expect(trustedDate({ seconds: 1773480600 })).toBe('2026-03-14T09:30:00.000Z');
  });

  it('refuses a date it would have to guess', () => {
    for (const value of [
      null,
      undefined,
      '',
      'March 14, 2026',
      '14/03/2026',
      '2026-02-31',
      '2025-02-29',
      '2026-13-01',
      '2026-00-10',
      '1970-01-01',
      '2999-01-01',
      new Date(Number.NaN),
      1773480600000,
      { seconds: 'soon' },
      [],
    ])
      expect(trustedDate(value)).toBeNull();
  });
});

describe('stableDateOf', () => {
  it('takes the first trusted field in the documented order', () => {
    expect(
      stableDateOf('content', { publishedDate: 'not a date', 'Published At': '2026-03-14T00:00:00.000Z' }),
    ).toBe('2026-03-14T00:00:00.000Z');
    expect(stableDateOf('podcast_transcripts', { source: { recordedAt: '2026-04-30T11:05:53Z' } })).toBe(
      '2026-04-30T11:05:53Z',
    );
  });

  it('is null for a container that is not a source', () => {
    expect(stableDateOf('subscribers', { createdAt: '2026-03-14' })).toBeNull();
  });
});

describe('bodies', () => {
  it('turns a dialogue into one paragraph per turn, adding and rewording nothing', () => {
    expect(
      dialogueMarkdown([
        { speaker: 'Host A', text: ' Start with the state file. ' },
        { speaker: null, text: 'Then the lock.' },
        { speaker: 'Host B', text: '   ' },
        { speaker: 'Host *B*\nnext', text: 'Why?' },
        'not a turn',
      ]),
    ).toBe('**Host A:** Start with the state file.\n\nThen the lock.\n\n**Host B next:** Why?');
    expect(dialogueMarkdown('text')).toBe('');
    expect(dialogueMarkdown([])).toBe('');
  });

  it('turns a dialogue stored as JSON text into Markdown, and nothing else', () => {
    expect(dialogueFromJson('[{"speaker":"Host A","text":"Hello."}]')).toBe('**Host A:** Hello.');
    expect(dialogueFromJson('[{"speaker":"Host A","text":"Hel')).toBe('');
    expect(dialogueFromJson('[1,2,3]')).toBe('');
    expect(dialogueFromJson('{"text":"one"}')).toBe('');
    expect(dialogueFromJson('Plain prose.')).toBe('');
  });

  it('marks text that is still structured data as raw', () => {
    expect(shapedBody('{"blocks":[{"type":"p"}]}')).toEqual({
      body: '{"blocks":[{"type":"p"}]}',
      bodyFormat: 'raw',
    });
    expect(shapedBody('[1,2,3').bodyFormat).toBe('raw');
    expect(shapedBody('[{"speaker":"Host A","text":"Hi."}]')).toEqual({
      body: '**Host A:** Hi.',
      bodyFormat: 'markdown',
    });
    expect(shapedBody('[1] A footnote.').bodyFormat).toBe('markdown');
    expect(shapedBody('[[Linked note]] says more.').bodyFormat).toBe('markdown');
    expect(shapedBody('').bodyFormat).toBe('markdown');
  });

  it('reads structured data the same way as the plugin does', () => {
    for (const sample of [
      '{"a":1}',
      '[1,2,3',
      '[true',
      '[null]',
      '[1] A footnote',
      '[link](https://example.test)',
      '[[Note]]',
      '{ "cut": ',
      '  [ {"x": 1}',
      'Plain prose.',
      '',
      '{}',
      '[]',
      '{not json',
    ])
      expect(opensWithRawData(sample)).toBe(pluginOpensWithRawData(sample));
  });
});

// ---------------------------------------------------------------- one block per source

describe('contract: content (articles and pages)', () => {
  const article = {
    id: 'article-1',
    Title: 'Why landing zones drift',
    postContent: 'Drift starts small.\n\n## What to check\n\nThe policy assignments.',
    Summary: 'How a landing zone drifts, and how to see it early.',
    contentStatus: 'published',
    tags: ['Azure'],
    'Created At': '2026-02-20T08:00:00.000Z',
    publishedAt: '2026-03-14T09:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  };

  it('dates it by when it was published, keeps updatedAt separate, and sends Markdown', () => {
    expect(referenceOf('content', article)).toMatchObject({
      title: 'Why landing zones drift',
      datedAt: '2026-03-14T09:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
      bodyFormat: 'markdown',
      summary: 'How a landing zone drifts, and how to see it early.',
      status: 'published',
      href: '/admin/editor/article-1',
      tags: ['Azure'],
      truncated: false,
    });
  });

  it('does not move an old article when it is edited today', () => {
    const edited = { ...article, updatedAt: '2026-12-15T03:00:00.000Z', postContent: 'Rewritten.' };
    expect(referenceOf('content', edited).datedAt).toBe(referenceOf('content', article).datedAt);
  });

  it('dates a draft by when it was made, and a record with no trusted date as null', () => {
    const { publishedAt: _published, ...draft } = article;
    expect(referenceOf('content', { ...draft, contentStatus: 'draft' }).datedAt).toBe(
      '2026-02-20T08:00:00.000Z',
    );
    expect(referenceOf('content', { id: 'x', title: 'Undated', Content: 'Body' }).datedAt).toBeNull();
    expect(
      referenceOf('content', { id: 'y', title: 'Bad', Content: 'Body', publishedDate: '2026-02-31' }).datedAt,
    ).toBeNull();
  });

  it('marks a body that is still structured data', () => {
    expect(referenceOf('content', { id: 'z', title: 'Blocks', content: '{"blocks":[]}' }).bodyFormat).toBe('raw');
  });

  it('uses the same rule for frameworks and designs', () => {
    for (const container of ['frameworks', 'designs'])
      expect(
        referenceOf(container, {
          id: 'page-1',
          title: 'Example page',
          Content: 'Example text.',
          datePublished: '2025-11-03',
          updatedAt: '2026-12-01T10:00:00.000Z',
        }),
      ).toMatchObject({ datedAt: '2025-11-03', bodyFormat: 'markdown' });
  });
});

describe('contract: newsletters', () => {
  const issue = {
    id: 'issue-1',
    kind: 'weekly_issue',
    subject: 'Example week',
    intro: 'Welcome to the example issue.',
    sections: [{ title: 'Azure', items: [{ title: 'Policy', summary: 'A short note.' }] }],
    status: 'draft',
    createdAt: '2026-05-01T08:00:00.000Z',
    updatedAt: '2026-05-03T08:00:00.000Z',
  };

  it('dates a sent issue by when it was sent, and an unsent one by when it was made', () => {
    expect(referenceOf('newsletters', issue)).toMatchObject({
      datedAt: '2026-05-01T08:00:00.000Z',
      bodyFormat: 'markdown',
    });
    expect(
      referenceOf('newsletters', { ...issue, status: 'sent', sentAt: '2026-05-04T14:00:00.000Z' }).datedAt,
    ).toBe('2026-05-04T14:00:00.000Z');
  });

  it('never dates an issue by its scheduled time, which can move', () => {
    expect(
      referenceOf('newsletters', { ...issue, status: 'scheduled', scheduledAt: '2026-06-30T14:00:00.000Z' })
        .datedAt,
    ).toBe('2026-05-01T08:00:00.000Z');
  });
});

describe('contract: social posts (caption first)', () => {
  it('takes the caption as title and text, and dates it by when it was made', () => {
    expect(
      referenceOf('social_posts', {
        id: 'post-1',
        caption: 'Three checks before a Terraform apply',
        status: 'scheduled',
        scheduledAt: '2026-07-01T09:00:00.000Z',
        createdAt: '2026-06-20T09:00:00.000Z',
        updatedAt: '2026-06-25T09:00:00.000Z',
      }),
    ).toMatchObject({
      title: 'Three checks before a Terraform apply',
      body: 'Three checks before a Terraform apply',
      datedAt: '2026-06-20T09:00:00.000Z',
      updatedAt: '2026-06-25T09:00:00.000Z',
      bodyFormat: 'markdown',
      href: '/admin/social-hub',
    });
  });
});

describe('contract: recordings', () => {
  const created = validateRecordingCreate({
    title: 'Example team call',
    transcript: 'We talked about backups.\n\nThen about restores.',
    recordedAt: '2026-04-30T11:05:53Z',
  });

  it('dates it by when it was recorded, falling back to when it was stored', () => {
    expect(created.error).toBeUndefined();
    const doc = { ...created.doc, id: 'rec-1', status: 'new', createdAt: '2026-05-02T08:00:00.000Z' };
    const reference = referenceOf('recordings', doc);
    expect(reference.datedAt).toBe(trustedDate(created.doc.recordedAt));
    expect(reference).toMatchObject({ bodyFormat: 'markdown', source: { recordingId: 'rec-1' } });
    const { recordedAt: _recorded, ...pasted } = doc;
    expect(referenceOf('recordings', pasted).datedAt).toBe('2026-05-02T08:00:00.000Z');
  });

  it('turns a transcript stored as dialogue JSON into Markdown', () => {
    const reference = referenceOf('recordings', {
      id: 'rec-2',
      title: 'Example call',
      transcript: '[{"speaker":"Speaker 1","text":"Hello."},{"speaker":"Speaker 2","text":"Hi."}]',
      createdAt: '2026-05-02T08:00:00.000Z',
    });
    expect(reference).toMatchObject({
      body: '**Speaker 1:** Hello.\n\n**Speaker 2:** Hi.',
      bodyFormat: 'markdown',
    });
  });

  it('marks a transcript that is other structured data as raw', () => {
    expect(
      referenceOf('recordings', { id: 'rec-3', title: 'Example', transcript: '{"segments":[{"t":0}]}' }).bodyFormat,
    ).toBe('raw');
  });
});

describe('contract: podcast transcripts', () => {
  const script = {
    title: 'Backups, explained',
    summary: 'Two hosts on why restores are the real test.',
    keyTakeaways: ['Test the restore.'],
    dialogue: [
      { speaker: 'Host A', text: 'Backups are only half of it.' },
      { speaker: 'Host B', text: 'What is the other half?' },
    ],
    speakers: { a: 'Host A', b: 'Host B' },
  };

  it('writes the dialogue as Markdown and dates a recording transcript by the recording', () => {
    const doc = toTranscriptDocFor({
      source: describeRecordingSource({ kind: 'recording', recordingId: 'rec-1', title: 'Example call' }),
      script: { ...script, source: { kind: 'plaud', recordingId: 'rec-1', recordedAt: '2026-04-30T11:05:53Z' } },
      audio: null,
      now: '2026-05-05T08:00:00.000Z',
    });
    expect(referenceOf('podcast_transcripts', doc)).toMatchObject({
      title: 'Backups, explained',
      body: '**Host A:** Backups are only half of it.\n\n**Host B:** What is the other half?',
      bodyFormat: 'markdown',
      datedAt: '2026-04-30T11:05:53Z',
      summary: 'Two hosts on why restores are the real test.',
    });
  });

  it('sends no date for an article transcript, because regenerating replaces generatedAt', () => {
    const doc = toTranscriptDocFor({
      source: describeArticleSource({ id: 'article-1', slug: 'example-article', title: 'Example' }),
      script,
      audio: null,
      now: '2026-05-05T08:00:00.000Z',
    });
    expect(referenceOf('podcast_transcripts', doc).datedAt).toBeNull();
  });
});
