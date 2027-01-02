/**
 * The read-only check of the older article store (ADR 0064, step 3): every
 * group, what keeps a record out of the "copy" groups, a read that fails or
 * is cut short, who may ask, and that nothing is written.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { matchPolicy } from '../../agent-content/admin-access.js';
import { checkOldArticles } from './check.js';
import { runsOf, wordsNotIn, wordsOf } from './compare-text.js';
import { createOldArticlesHandler } from './handler.js';
import { noteMarksOf } from './old-record.js';
import { GROUPS } from './sort-record.js';
import { LIMITS } from './progress.js';

/** `count` different words, so two texts made from different seeds share none. */
const prose = (seed, count = 60) => Array.from({ length: count }, (_, at) => `${seed}${at}`).join(' ');

const OWNER = 'example-owner';

/** Only what the query selects, as the database answers it: a field it does not name is not there. */
function selected(query, row) {
  const columns = query.slice(0, query.indexOf(' FROM '));
  const names = [...columns.matchAll(/c\.(\w+)|c\["([^"]+)"\]/g)].map((match) => match[1] || match[2]);
  return Object.fromEntries(names.filter((name) => row[name] !== undefined).map((name) => [name, row[name]]));
}

/**
 * A store in memory. Only reads exist on it, and each is recorded. `fail`
 * names the reads that throw, by container.
 */
function memoryStore(held, { fail = {}, extra = {} } = {}) {
  const calls = [];
  const pageSizes = {};
  const rows = (container) => held[container] || [];
  const guard = (kind, container) => {
    calls.push(`${kind} ${container}`);
    if (fail[`${kind} ${container}`]) throw Object.assign(new Error('Example secret text'), { code: 503 });
  };
  return {
    calls,
    pageSizes,
    countDocs: async (container) => {
      guard('count', container);
      return extra.count ?? rows(container).length;
    },
    readDoc: async (container, id) => {
      guard('read', container);
      return rows(container).find((row) => row.id === id) || null;
    },
    queryDocs: async (container, query, parameters = [], options = {}) => {
      const kind = / IN \(/.test(query) ? 'texts' : 'list';
      guard(kind, container);
      pageSizes[`${kind} ${container}`] = options.maxItemCount;
      const top = Number(/TOP (\d+)/.exec(query)?.[1] || Infinity);
      const values = parameters.map((parameter) => parameter.value);
      const matching = rows(container).filter((row) => {
        if (container === 'brain_records') return row.ownerId === options.partitionKey && values.includes(row.ownerId);
        if (kind === 'list') return true;
        return values.includes(container === 'content_versions' ? row.contentId : row.id);
      });
      return matching.slice(0, top).map((row) => selected(query, row));
    },
  };
}

const run = (held, options = {}, more = {}) => {
  const store = memoryStore(held, options);
  const log = { warn: vi.fn(), error: vi.fn() };
  return checkOldArticles({ store, owner: OWNER, log, ...more }).then((answer) => ({ answer, store, log }));
};

const groupOf = (answer, title) => answer.groups.find((group) => group.records.some((row) => row.title === title))?.id;
const rowOf = (answer, title) => answer.groups.flatMap((group) => group.records).find((row) => row.title === title);
const countsOf = (answer) => Object.fromEntries(answer.groups.map((group) => [group.id, group.count]));

const HELD = {
  blogs: [
    { id: 'old-1', Title: 'Linked copy', sourceContentId: 'new-1', Content: prose('alpha'), createdAt: '2025-02-01T00:00:00Z' },
    { id: 'old-2', title: 'Titled copy', content: `<p>${prose('beta')}</p>`, Live: true, heroImageUrl: 'https://example.com/a.png' },
    { id: 'old-3', title: 'Archived copy', slug: 'archived-copy', content: prose('gamma'), publishedAt: '2025-03-01T00:00:00Z' },
    { id: 'old-4', title: 'Earlier wording', slug: 'earlier-wording', content: prose('delta') },
    { id: 'old-5', title: 'A note', content: `See [[Other note]] for more. ${prose('epsilon')}` },
    { id: 'old-6', title: 'Same title', content: prose('zeta'), updatedAt: '2025-05-01T00:00:00Z' },
    { id: 'old-7', title: 'Nowhere else', unknownField: { inner: [prose('eta', 200)] } },
    { id: 'old-8', title: 'Hardly anything', content: 'only these six words are here' },
    { id: 'old-9', title: 'Linked shell', publishedContentId: 'new-1' },
  ],
  content: [
    { id: 'new-1', title: 'Renamed since', Content: `Intro words. ${prose('alpha')} And an end.`, publishedBlogId: 'old-1' },
    { id: 'new-2', Title: 'Titled Copy!', blogDraft: `# Heading\n\n${prose('beta')}` },
    { id: 'new-3', slug: '/archived-copy/', contentStatus: 'archived', content: prose('gamma') },
    { id: 'new-4', slug: 'earlier-wording', content: prose('rewritten') },
    { id: 'new-6', title: 'Same title', content: `${prose('zeta', 30)} ${prose('other')}` },
  ],
  content_versions: [{ id: 'v1', contentId: 'new-4', draft: prose('delta') }],
  brain_records: [],
};

describe('the groups', () => {
  it('puts each record in the one group its contents show', async () => {
    const { answer } = await run(HELD);
    expect(answer.problems).toEqual([]);
    expect(answer.complete).toBe(true);
    expect(answer.groups.map((group) => group.id)).toEqual([...GROUPS]);
    expect(groupOf(answer, 'Linked copy')).toBe('copy-current');
    expect(groupOf(answer, 'Titled copy')).toBe('copy-current');
    expect(groupOf(answer, 'Linked shell')).toBe('copy-current');
    expect(groupOf(answer, 'Archived copy')).toBe('copy-kept');
    expect(groupOf(answer, 'Earlier wording')).toBe('copy-kept');
    expect(groupOf(answer, 'A note')).toBe('note');
    expect(groupOf(answer, 'Same title')).toBe('different-text');
    expect(groupOf(answer, 'Nowhere else')).toBe('only-here');
    expect(groupOf(answer, 'Hardly anything')).toBe('empty');
    expect(Object.values(countsOf(answer)).reduce((a, b) => a + b, 0)).toBe(HELD.blogs.length);
  });

  it('counts what the owner asked for, and gives the oldest and newest dates', async () => {
    const { answer } = await run(HELD);
    expect(answer.counts).toEqual({ public: 1, published: 2, picture: 1, linked: 1 });
    expect(answer.dates.created).toEqual({ oldest: '2025-02-01T00:00:00.000Z', newest: '2025-02-01T00:00:00.000Z', without: 8 });
    expect(answer.dates.changed.newest).toBe('2025-05-01T00:00:00.000Z');
    expect(answer.total).toBe(9);
    expect(answer.read).toBe(9);
    expect(answer.notRead).toEqual(['yearly-archive', 'nightly-backup']);
  });

  it('answers the id and version of each old record, and never an article’s id or any text', async () => {
    const { answer } = await run({ ...HELD, blogs: HELD.blogs.map((row) => ({ ...row, _etag: `"${row.id}-v1"` })) });
    expect(rowOf(answer, 'Hardly anything')).toMatchObject({ id: 'old-8', version: '"old-8-v1"' });
    expect(JSON.stringify(answer)).not.toMatch(/new-\d|alpha1|eta1/);
  });
});

describe('what is not a copy', () => {
  it('a same title with different text says how much is there and what is not', async () => {
    const { answer } = await run(HELD);
    expect(rowOf(answer, 'Same title')).toMatchObject({ match: 50 });
    expect(rowOf(answer, 'Same title').reason).toBe(
      'Not a copy. An article is like it (the same title), but not all of the old text is there: 50% of the words in its sentences. Not found there: 30 words of 60 (content).'
    );
  });

  it('one added sentence is enough, and a link by id does not outweigh it', async () => {
    const { answer } = await run({
      blogs: [{ id: 'o', title: 'Example', sourceContentId: 'n', content: `${prose('a', 900)} One more line.` }],
      content: [{ id: 'n', title: 'Example', publishedBlogId: 'o', content: prose('a', 900) }],
    });
    expect(groupOf(answer, 'Example')).toBe('different-text');
    expect(rowOf(answer, 'Example').reason).toContain('99% of the words in its sentences. Not found there: 3 words of 903 (content).');
  });

  it('long text in a field nobody named keeps a record out of the copies', async () => {
    const { answer } = await run({
      blogs: [{ id: 'o', title: 'Example', content: prose('a'), privateNotes: prose('b', 150) }],
      content: [{ id: 'n', title: 'Example', content: prose('a') }],
    });
    expect(groupOf(answer, 'Example')).toBe('different-text');
  });

  it('a summary that is only in the old record is enough, and is named', async () => {
    const { answer } = await run({
      blogs: [{ id: 'o', title: 'Example', content: prose('a'), Summary: prose('b', 12) }],
      content: [{ id: 'n', title: 'Example', content: prose('a'), Summary: 'x' }],
    });
    expect(groupOf(answer, 'Example')).toBe('different-text');
    expect(rowOf(answer, 'Example').reason).toContain('Not found there: 12 words of 72 (Summary).');
  });

  it('text spread over fields nobody named is enough', async () => {
    const parts = ['howItWorks', 'costTraps', 'explanation', 'overview', 'outcome', 'promise'];
    const { answer } = await run({
      blogs: [
        { id: 'o', title: 'Example', sourceContentId: 'n', content: 'See the design tabs below for detail', ...Object.fromEntries(parts.map((name) => [name, prose(name, 90)])) },
      ],
      content: [{ id: 'n', title: 'Example', content: 'See the design tabs below for detail' }],
    });
    expect(groupOf(answer, 'Example')).toBe('different-text');
    expect(rowOf(answer, 'Example').reason).toContain('540 words of 547 (howItWorks, costTraps, explanation, overview, outcome and 1 more)');
  });

  it('a few short values or links that are not there are named beside a copy; many are not a copy', async () => {
    const links = (count) => Array.from({ length: count }, (_, at) => `[here](https://example.com/${at})`).join(' ');
    const { answer } = await run({
      blogs: [
        { id: 'o1', title: 'One', content: `${prose('a')} ${links(1)}`, level: 'Quite hard' },
        { id: 'o2', title: 'Two', content: `${prose('b')} ${links(5)}` },
        { id: 'o3', title: 'Three', content: prose('c'), steps: Array.from({ length: 13 }, (_, at) => `step${at} go`) },
      ],
      content: [
        { id: 'n1', title: 'One', content: `${prose('a')} here` },
        { id: 'n2', title: 'Two', content: `${prose('b')} here here here here here` },
        { id: 'n3', title: 'Three', content: prose('c') },
      ],
    });
    expect(groupOf(answer, 'One')).toBe('copy-current');
    expect(rowOf(answer, 'One').reason).toContain('Not found there: 2 words in short values (level); 1 web address.');
    expect(groupOf(answer, 'Two')).toBe('different-text');
    expect(rowOf(answer, 'Two').reason).toContain('5 web addresses');
    expect(groupOf(answer, 'Three')).toBe('different-text');
    expect(rowOf(answer, 'Three').reason).toContain('26 words in short values (steps)');
  });

  it('text that only looks like a tag or a link is read, not passed over', async () => {
    const swallowed = [`when i <b then ${prose('x', 30)} if x > 3`, `item [1](${prose('y', 30)}) end`, `never write <img then ${prose('z', 30)} if x > 3`, `![](https://example.com/a.png "${prose('w', 30)}")`];
    for (const text of swallowed) {
      const { answer } = await run({
        blogs: [{ id: 'o', title: 'Example', content: `${prose('a')}\n${text}` }],
        content: [{ id: 'n', title: 'Example', content: prose('a') }],
      });
      expect(groupOf(answer, 'Example')).toBe('different-text');
    }
  });

  it.each(['rejected', 'Rejected'])('an article that is %s does not count, because the clean-up deletes it', async (contentStatus) => {
    const { answer } = await run({
      blogs: [
        { id: 'o', title: 'Example', sourceContentId: 'n', content: prose('a') },
        { id: 'o2', title: 'No text', sourceContentId: 'n' },
      ],
      content: [{ id: 'n', title: 'Example', contentStatus, content: prose('a') }],
      content_versions: [{ id: 'v', contentId: 'n', draft: prose('a') }],
    });
    expect(groupOf(answer, 'Example')).toBe('only-here');
    expect(rowOf(answer, 'Example').reason).toContain('was rejected');
    expect(groupOf(answer, 'No text')).toBe('empty');
  });

  it('text kept in many short pieces is still text, so the record is not called empty', async () => {
    const pieces = Array.from({ length: 20 }, (_, at) => `piece${at} text${at}`);
    const { answer } = await run({
      blogs: [
        { id: 'o1', title: 'In the body', content: pieces },
        { id: 'o2', title: 'Elsewhere', blocks: pieces.map((text) => ({ text })) },
        { id: 'o4', title: 'Over many fields', ...Object.fromEntries(pieces.map((text, at) => [`step${at}`, text])) },
        { id: 'o5', title: 'Pictures only', content: pieces.map((text) => `![${text}](https://example.com/a.png)`).join('\n') },
        { id: 'o6', title: 'Links only', content: pieces.map((_, at) => `https://example.com/${at}`).join('\n') },
        { id: 'o7', title: 'No spaces', content: '\u4e91\u8ba1\u7b97'.repeat(20) },
        { id: 'o3', title: 'Tags only', tags: ['one', 'two words'], createdAt: '2025-01-01T00:00:00Z' },
      ],
    });
    expect(groupOf(answer, 'In the body')).toBe('only-here');
    expect(groupOf(answer, 'Elsewhere')).toBe('only-here');
    expect(groupOf(answer, 'Tags only')).toBe('empty');
    for (const title of ['Over many fields', 'Pictures only', 'Links only', 'No spaces']) {
      expect(groupOf(answer, title), title).toBe('only-here');
    }
    expect(rowOf(answer, 'Pictures only').picture).toBe(true);
    expect(rowOf(answer, 'Links only').reason).toContain('no text, 20 web addresses');
  });

  it('a record of pictures is not called empty, however the pictures are written', async () => {
    const pictures = (make) => Array.from({ length: 20 }, (_, at) => make(`https://example.com/${at}.png`));
    const { answer } = await run({
      blogs: [
        { id: 'o1', title: 'Plain', content: pictures((address) => address).join('\n') },
        { id: 'o2', title: 'In a field', diagrams: pictures((url) => ({ url })) },
        { id: 'o3', title: 'Markdown', content: pictures((address) => `![](${address})`).join('\n') },
        { id: 'o4', title: 'HTML', sourceContentId: 'n', content: pictures((address) => `<img src="${address}">`).join('\n') },
        { id: 'o5', title: 'One cover', heroImageUrl: 'https://example.com/a.png' },
      ],
      content: [{ id: 'n', title: 'Example', content: prose('a') }],
    });
    for (const title of ['Plain', 'In a field', 'Markdown']) {
      expect(groupOf(answer, title), title).toBe('only-here');
      expect(rowOf(answer, title), title).toMatchObject({ picture: true, reason: expect.stringContaining('no text, 20 pictures') });
    }
    expect(groupOf(answer, 'HTML')).toBe('different-text');
    expect(groupOf(answer, 'One cover')).toBe('empty');
  });

  it('an article in the trash does not count, because the trash is emptied', async () => {
    const { answer } = await run({
      blogs: [{ id: 'o', title: 'Example', sourceContentId: 'n', content: prose('a') }],
      content: [{ id: 'n', title: 'Example', softDeletedAt: '2026-12-30T00:00:00Z', content: prose('a') }],
      content_versions: [{ id: 'v', contentId: 'n', draft: prose('a') }],
    });
    expect(groupOf(answer, 'Example')).toBe('only-here');
    expect(rowOf(answer, 'Example').reason).toContain('in the trash');
  });

  it('two records with no title are not alike', async () => {
    const { answer } = await run({
      blogs: [{ id: 'o', content: prose('a') }],
      content: [{ id: 'n', content: prose('a') }],
    });
    expect(countsOf(answer)['only-here']).toBe(1);
  });
});

describe('notes', () => {
  it('knows the marks of a note', () => {
    expect(noteMarksOf({ id: 'a', content: '---\ntitle: Example\ntags: [one]\n---\nText' })).toHaveLength(1);
    expect(noteMarksOf({ id: 'a', content: 'See [[Another note|here]].' })).toHaveLength(1);
    expect(noteMarksOf({ id: 'a', filePath: 'Ideas/Example.md' })).toHaveLength(1);
    expect(noteMarksOf({ id: 'a', hcw_id: 'x' })).toHaveLength(1);
    expect(noteMarksOf({ id: `ref_${'a'.repeat(40)}` })).toHaveLength(1);
  });

  it('does not take a script, a rule across the page or a web address for one', () => {
    expect(noteMarksOf({ id: 'a', content: 'Text\n```bash\nif [[ -f x ]]; then\n[[a]]\n```\nand `[[b]]`' })).toEqual([]);
    expect(noteMarksOf({ id: 'a', content: 'Text\n\n---\n\nMore: text' })).toEqual([]);
    expect(noteMarksOf({ id: 'a', sourcePath: 'https://example.com/README.md' })).toEqual([]);
  });

  it('finds a note of the person who asked by title, and not one of someone else', async () => {
    const blogs = [
      { id: 'o1', title: 'My idea', content: prose('a') },
      { id: 'o2', title: 'Their idea', content: prose('b') },
    ];
    const { answer } = await run({
      blogs,
      brain_records: [
        { id: 'n1', ownerId: OWNER, type: 'note', title: 'My idea', body: prose('a') },
        { id: 'n2', ownerId: 'someone-else', type: 'note', title: 'Their idea', body: prose('b') },
      ],
    });
    expect(groupOf(answer, 'My idea')).toBe('note');
    expect(rowOf(answer, 'My idea').reason).toBe(
      'Looks like a note: a Second Brain note has the same title. Every sentence of it is in that note.'
    );
    expect(groupOf(answer, 'Their idea')).toBe('only-here');
    expect(answer.compared.notes).toBe(1);
  });
});

describe('a check that is not complete', () => {
  const failing = async (name) => run(HELD, { fail: { [name]: true } });

  it.each([
    ['count blogs', 'old-count'],
    ['list blogs', 'old-list'],
    ['read blogs', 'old-read'],
    ['list content', 'articles-list'],
    ['texts content', 'article-texts'],
    ['texts content_versions', 'versions'],
    ['list brain_records', 'notes'],
  ])('says so when "%s" fails', async (name, code) => {
    const { answer, log } = await failing(name);
    expect(answer.complete).toBe(false);
    expect(answer.problems).toContain(code);
    const logged = JSON.stringify(log.warn.mock.calls);
    expect(logged).toContain(code);
    expect(logged).not.toMatch(/Example secret text|old-\d|new-\d|Linked copy|alpha/);
  });

  it('calls nothing a copy it did not read, and nothing unique, when the articles could not be read', async () => {
    for (const name of ['list content', 'texts content']) {
      const { answer } = await failing(name);
      const counts = countsOf(answer);
      expect(counts['copy-current'] - (name === 'list content' ? 0 : 1), name).toBe(0);
      expect(counts['different-text'], name).toBe(0);
      expect(groupOf(answer, 'Archived copy'), name).toBe('not-sorted');
      expect(groupOf(answer, 'Titled copy'), name).toBe('not-sorted');
      expect(groupOf(answer, 'Same title'), name).toBe('not-sorted');
    }
    const { answer } = await failing('list content');
    expect(countsOf(answer)['copy-current']).toBe(0);
    expect(groupOf(answer, 'Nowhere else')).toBe('not-sorted');
  });

  it('says so when the store holds more than was read', async () => {
    const { answer } = await run(HELD, { extra: { count: 242 } });
    expect(answer.complete).toBe(false);
    expect(answer.problems).toEqual(['old-count-differs']);
    expect(answer.total).toBe(242);
    expect(answer.read).toBe(9);
  });

  it('stops at the row limits and says so', async () => {
    const many = (count, make) => Array.from({ length: count }, (_, at) => make(at));
    const tooManyOld = await run({ blogs: many(LIMITS.oldRecords + 1, (at) => ({ id: `o${at}` })) });
    expect(tooManyOld.answer.problems).toContain('old-too-many');
    expect(tooManyOld.answer.read).toBe(LIMITS.oldRecords);

    const tooManyArticles = await run({
      blogs: [{ id: 'o', title: 'Example', content: prose('a') }],
      content: many(LIMITS.articles + 1, (at) => ({ id: `n${at}` })),
    });
    expect(tooManyArticles.answer.problems).toContain('articles-too-many');
    expect(countsOf(tooManyArticles.answer)['not-sorted']).toBe(1);
  });

  it('reads far more than 5,000 article names, a thousand at a time', async () => {
    const { answer, store } = await run({
      blogs: [{ id: 'o', title: 'Example', content: prose('a') }],
      content: Array.from({ length: 6000 }, (_, at) => ({ id: `n${at}` })),
    });
    expect(answer.complete).toBe(true);
    expect(answer.compared.articles).toBe(6000);
    expect(store.pageSizes['list content']).toBe(1000);
  });

  it('stops when the text is more than one check reads, and says so', async () => {
    const big = 'x'.repeat(LIMITS.oldText / 8 + 1);
    const { answer } = await run({ blogs: Array.from({ length: 9 }, (_, at) => ({ id: `o${at}`, content: big })) });
    expect(answer.problems).toContain('old-too-large');
    expect(answer).toMatchObject({ complete: false, read: 8, unread: 1 });
  });

  it('stops comparing at the time limit, and calls nothing it did not compare unique', async () => {
    let clock = 0;
    const store = memoryStore(HELD);
    const query = store.queryDocs;
    store.queryDocs = async (container, text, ...rest) => {
      const rows = await query(container, text, ...rest);
      if (/ IN \(/.test(text)) clock = 5000;
      return rows;
    };
    const answer = await checkOldArticles({ store, owner: OWNER, log: {}, now: () => clock, milliseconds: 5000 });
    expect(answer.complete).toBe(false);
    expect(answer.problems).toContain('out-of-time');
    expect(groupOf(answer, 'Same title')).toBe('not-sorted');
    expect(groupOf(answer, 'Titled copy')).toBe('not-sorted');
  });

  it('stops at the time limit, starts no further read, and says so', async () => {
    let clock = 0;
    const store = memoryStore(HELD);
    const read = store.readDoc;
    store.readDoc = async (...args) => {
      clock += 1000;
      return read(...args);
    };
    const answer = await checkOldArticles({ store, owner: OWNER, log: {}, now: () => clock, milliseconds: 5000 });
    expect(answer.complete).toBe(false);
    expect(answer.problems).toContain('out-of-time');
    expect(answer.unread).toBeGreaterThan(0);
    expect(store.calls.some((call) => call.endsWith(' content'))).toBe(false);
  });

  it('does not wait for a read that never ends', async () => {
    const store = { ...memoryStore(HELD), countDocs: () => new Promise(() => {}) };
    const answer = await checkOldArticles({ store, owner: OWNER, log: {}, milliseconds: 20 });
    expect(answer.problems).toContain('out-of-time');
  });
});

describe('the route', () => {
  const context = () => ({ invocationId: 'example', log: vi.fn(), warn: vi.fn(), error: vi.fn() });
  const request = { method: 'GET', headers: new Headers() };

  it('asks for super_admin and reads nothing for anyone else', async () => {
    const store = memoryStore(HELD);
    const asked = [];
    const guard = {
      requireRole: async (_request, role) => {
        asked.push(role);
        return { error: { status: 403 } };
      },
    };
    const answer = await createOldArticlesHandler({ guard, store })(request, context());
    expect(answer.status).toBe(403);
    expect(asked).toEqual(['super_admin']);
    expect(store.calls).toEqual([]);
  });

  it('is on no list an agent key may call', () => {
    expect(matchPolicy('GET', 'cms/content')).not.toBeNull();
    expect(matchPolicy('GET', 'cms/old-articles/check')).toBeNull();
  });

  it('answers the check, never cached, and calls nothing but reads', async () => {
    const guard = { requireRole: async () => ({ user: { oid: OWNER } }) };
    const store = memoryStore(HELD);
    const writes = ['upsertDoc', 'patchDoc', 'createDoc', 'deleteDoc', 'replaceDocIfMatch', 'deleteDocIfMatch', 'incrementIf'];
    for (const name of writes) store[name] = vi.fn();
    const before = JSON.stringify(HELD);
    const answer = await createOldArticlesHandler({ guard, store })(request, context());
    expect(answer.status).toBe(200);
    expect(answer.headers['Cache-Control']).toBe('private, no-store');
    expect(JSON.parse(answer.body)).toMatchObject({ ok: true, complete: true, total: 9 });
    for (const name of writes) expect(store[name], name).not.toHaveBeenCalled();
    expect(JSON.stringify(HELD)).toBe(before);
  });

  it('ends before the browser stops waiting for it', () => {
    const api = readFileSync(new URL('../../../../../frontend/src/lib/api.js', import.meta.url), 'utf8');
    const browser = Number(/'cms\/old-articles\/check': (\d+)/.exec(api)?.[1]);
    expect(browser).toBeGreaterThanOrEqual(LIMITS.milliseconds + 5000);
  });

  it('says a fixed sentence when the check itself breaks', async () => {
    const guard = { requireRole: async () => ({ user: { oid: OWNER } }) };
    const ctx = context();
    const check = async () => {
      throw new Error('Example secret text');
    };
    const answer = await createOldArticlesHandler({ guard, store: {}, check })(request, ctx);
    expect(answer.status).toBe(500);
    expect(answer.body).toContain('The old article store could not be checked.');
    expect(answer.body + JSON.stringify(ctx.error.mock.calls)).not.toContain('Example secret text');
  });
});

describe('comparing text', () => {
  it('ignores formatting, letter case, link addresses and list numbers', () => {
    const markdown = '## A Title\n\n1. First **bold** [link](https://example.com/a) &amp; more\n![Two words](x.png)';
    const html = '<h2 class="x">A title</h2><ol><li>First <strong>bold</strong> <a href="https://example.com/b">link</a> & more</li></ol><img src="/y.png" alt="Two words">';
    expect(wordsOf(markdown)).toEqual(['a', 'title', 'first', 'bold', 'link', 'more', 'two', 'words']);
    expect(wordsOf(html)).toEqual(wordsOf(markdown));
    expect(wordsOf('Use List<string> here')).toEqual(['use', 'list', 'string', 'here']);
  });

  it('counts the words that are in no shared run of five', () => {
    const runs = runsOf([wordsOf('one two three four five six seven')]);
    expect(wordsNotIn(wordsOf('one two three four five six seven'), runs)).toBe(0);
    expect(wordsNotIn(wordsOf('one two three four five new'), runs)).toBe(1);
    expect(wordsNotIn(wordsOf('seven six five four three'), runs)).toBe(5);
  });
});
