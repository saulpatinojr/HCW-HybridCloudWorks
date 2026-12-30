import { PROVIDER_ALIASES } from '../public-reads.js';
import { describe, it, expect, vi } from 'vitest';
import { AuthoredError } from '../http/error-response.js';
import { stubSiblingModulesForTests } from '../interviews/sibling-modules.js';
import { INTERVIEW_UPDATE_FIELDS, validateTypedUpdates } from './content-update-validation.js';
import {
  FORBIDDEN_CONTENT_UPDATE_KEYS,
  validateAndNormalizeUpdateContentItemUpdates,
  normalizeContentUpdatesForBlogOnly,
  normalizeStatusForBlogOnly,
  normalizeCurrentStatusForBlogOnly,
  normalizeProviderName,
  PIECE_ADDRESS_FIELDS,
  PUBLISH_AND_FORGE_JOB_FIELDS,
  REJECT_ARCHIVE_AND_DELETE_STAMPS,
  SCHEDULE_AND_DELETE_FIELDS,
  SCHEDULE_AND_DELETE_REASON,
} from './content-update-validation.js';
import { ADDRESS_FIELDS } from './piece-address.js';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

describe('validateAndNormalizeUpdateContentItemUpdates', () => {
  it('rejects non-objects, empty updates, and >80 fields', () => {
    expect(() => validateAndNormalizeUpdateContentItemUpdates(null)).toThrow(/must be an object/);
    expect(() => validateAndNormalizeUpdateContentItemUpdates([])).toThrow(/must be an object/);
    expect(() => validateAndNormalizeUpdateContentItemUpdates({})).toThrow(/at least one field/);
    const many = Object.fromEntries(Array.from({ length: 81 }, (_, i) => [`f${i}`, 1]));
    expect(() => validateAndNormalizeUpdateContentItemUpdates(many)).toThrow(/exceeds 80 fields/);
  });

  it('refuses every protected workflow/identity field', () => {
    for (const field of FORBIDDEN_CONTENT_UPDATE_KEYS) {
      expect(() => validateAndNormalizeUpdateContentItemUpdates({ [field]: 'x' })).toThrow(
        new RegExp(`protected field`)
      );
    }
    // The state machine's fields specifically — the reason the denylist exists.
    for (const f of ['contentStatus', 'Live', 'updatedBy', 'Published At']) {
      expect(FORBIDDEN_CONTENT_UPDATE_KEYS.has(f)).toBe(true);
    }
  });

  it('refuses to assign a site URL — that is POST cms/content/slug (#400)', () => {
    // Before this, `slug` matched no normalizer here and fell through to the
    // generic string branch, so it was stored EXACTLY as sent and no caller
    // probed whether another document already held it. Both halves of that
    // are how three published articles ended up on one URL.
    for (const field of ['slug', 'Slug']) {
      expect(FORBIDDEN_CONTENT_UPDATE_KEYS.has(field)).toBe(true);
      expect(() =>
        validateAndNormalizeUpdateContentItemUpdates({ [field]: '  Hello World!!  ' })
      ).toThrow(/protected field/);
    }
  });

  it('writes dual-cased pairs for title, summary, tags, and cloud provider', () => {
    const out = validateAndNormalizeUpdateContentItemUpdates({
      title: '  Hello  ',
      summary: 'S',
      tags: [' a ', '', 'b'],
      cloudProvider: 'azure',
    });
    expect(out.title).toBe('Hello');
    expect(out.Title).toBe('Hello');
    expect(out.summary).toBe('S');
    expect(out.Summary).toBe('S');
    expect(out.tags).toEqual(['a', 'b']);
    expect(out.Tags).toEqual(['a', 'b']);
    expect(out.cloudProvider).toBe('Azure');
    expect(out['Cloud Provider']).toBe('Azure');
  });

  it('validates URL-suffixed fields and rejects non-http schemes', () => {
    const out = validateAndNormalizeUpdateContentItemUpdates({
      sourceUrl: ' https://example.com/a ',
      diagramUrl: '',
    });
    expect(out.sourceUrl).toBe('https://example.com/a');
    expect(out.diagramUrl).toBe('');
    expect(() =>
      validateAndNormalizeUpdateContentItemUpdates({ heroImageUrl: 'javascript:alert(1)' })
    ).toThrow(/http\(s\) URL/);
    expect(() => validateAndNormalizeUpdateContentItemUpdates({ docLink: 'not a url' })).toThrow(
      /valid URL/
    );
  });

  it('treats url, every …Url/…URL spelling and docLink as URL fields, and nothing else', () => {
    // The field test is one regex plus docLink; these pin what it must keep
    // matching (the six names the original spelled out) and what it must not.
    const out = validateAndNormalizeUpdateContentItemUpdates({
      url: 'https://example.com/',
      sourceUrl: 'https://example.com/s',
      diagramUrl: 'https://example.com/d',
      coverURL: 'https://example.com/c',
      docLink: 'https://example.com/doc',
    });
    expect(out).toEqual({
      url: 'https://example.com/',
      sourceUrl: 'https://example.com/s',
      diagramUrl: 'https://example.com/d',
      coverURL: 'https://example.com/c',
      docLink: 'https://example.com/doc',
    });
    for (const field of ['url', 'coverURL', 'docLink']) {
      expect(() =>
        validateAndNormalizeUpdateContentItemUpdates({ [field]: 'ftp://example.com/x' })
      ).toThrow(/http\(s\) URL/);
    }
    // Not a URL field: stored as plain text, however it reads.
    expect(validateAndNormalizeUpdateContentItemUpdates({ urlNote: 'not a url' })).toEqual({
      urlNote: 'not a url',
    });
  });

  it('gives …Html, …Code, …Draft and the draw.io file the large string ceiling and others the default', () => {
    const large = 'x'.repeat(12_001);
    for (const field of ['overviewHtml', 'terraformCode', 'blogDraft', 'bodyHTML', 'diagramXml']) {
      expect(validateAndNormalizeUpdateContentItemUpdates({ [field]: large })[field]).toBe(large);
    }
    expect(() => validateAndNormalizeUpdateContentItemUpdates({ summaryText: large })).toThrow(
      /exceeds 12000 characters/
    );
    expect(() =>
      validateAndNormalizeUpdateContentItemUpdates({ overviewHtml: 'x'.repeat(120_001) })
    ).toThrow(/exceeds 120000 characters/);
  });

  it('a date-like field with a value the date normalizer cannot take falls through to the generic rules', () => {
    expect(validateAndNormalizeUpdateContentItemUpdates({ scheduledAt: 1700000000 })).toEqual({
      scheduledAt: 1700000000,
    });
    const asDate = new Date('2026-01-01T00:00:00.000Z');
    expect(validateAndNormalizeUpdateContentItemUpdates({ scheduledAt: asDate }).scheduledAt).toBe(
      asDate
    );
  });

  it('parses date-like string fields to Dates and rejects garbage', () => {
    const out = validateAndNormalizeUpdateContentItemUpdates({ fetchedAt: '2026-01-01' });
    expect(out.fetchedAt).toBeInstanceOf(Date);
    expect(() =>
      validateAndNormalizeUpdateContentItemUpdates({ revisedDate: 'yesterdayish' })
    ).toThrow(/valid date/);
  });

  it('enforces the large/small string ceilings by field name', () => {
    const big = 'x'.repeat(13_000);
    expect(() => validateAndNormalizeUpdateContentItemUpdates({ note: big })).toThrow(
      /exceeds 12000 characters/
    );
    // Draft/Html/Code fields get the 120k ceiling.
    expect(validateAndNormalizeUpdateContentItemUpdates({ blogDraft: big }).blogDraft).toBe(big);
  });

  it('rejects an invalid cloud provider and unsupported value types', () => {
    expect(() => validateAndNormalizeUpdateContentItemUpdates({ cloudProvider: 'ibm' })).toThrow(
      /must be one of/
    );
    expect(() => validateAndNormalizeUpdateContentItemUpdates({ fn: () => {} })).toThrow(
      /Unsupported value type/
    );
  });

  it('passes null through and skips undefined, like the source', () => {
    const out = validateAndNormalizeUpdateContentItemUpdates({
      heroPrompt: null,
      gone: undefined,
      kept: 1,
    });
    expect(out).toEqual({ heroPrompt: null, kept: 1 });
  });
});

describe('the address topic (#1628)', () => {
  it('accepts a word from the list, clears on null or empty, and refuses anything else', () => {
    expect(validateAndNormalizeUpdateContentItemUpdates({ topic: 'hybrid' })).toMatchObject({ topic: 'hybrid' });
    expect(validateAndNormalizeUpdateContentItemUpdates({ topic: null })).toMatchObject({ topic: null });
    expect(validateAndNormalizeUpdateContentItemUpdates({ topic: '' })).toMatchObject({ topic: null });
    expect(() => validateAndNormalizeUpdateContentItemUpdates({ topic: 'copilot' })).toThrow(/topic must be one of/);
  });
});

describe('normalizeContentUpdatesForBlogOnly', () => {
  it('re-resolves publishTarget with the doc type fallback only when present', () => {
    expect(
      normalizeContentUpdatesForBlogOnly({ publishTarget: 'nonsense', type: 'framework' })
        .publishTarget
    ).toBe('framework');
    expect(normalizeContentUpdatesForBlogOnly({ Title: 'x' })).not.toHaveProperty('publishTarget');
  });

  it('collapses news-era statuses and forces approvedForNews off', () => {
    expect(
      normalizeContentUpdatesForBlogOnly({ contentStatus: 'published_news' }).contentStatus
    ).toBe('published');
    expect(normalizeContentUpdatesForBlogOnly({ approvedForNews: true }).approvedForNews).toBe(
      false
    );
  });
});

describe('status normalizers', () => {
  it('maps the retired news statuses onto blog equivalents', () => {
    expect(normalizeStatusForBlogOnly('published_news')).toBe('published');
    expect(normalizeStatusForBlogOnly('published_both')).toBe('published');
    expect(normalizeStatusForBlogOnly('approved_news')).toBe('approved');
    expect(normalizeStatusForBlogOnly('editing')).toBe('editing');
  });

  it('maps the Firestore-era admin aliases every Approve button sent (ADR 0033)', () => {
    expect(normalizeStatusForBlogOnly('approved_blog')).toBe('approved');
    expect(normalizeStatusForBlogOnly('published_blog')).toBe('published');
  });

  it('does not read Object.prototype for a status that names one of its keys', () => {
    expect(normalizeStatusForBlogOnly('constructor')).toBe('constructor');
    expect(normalizeStatusForBlogOnly('__proto__')).toBe('__proto__');
  });

  it('defaults an absent current status to ingested', () => {
    expect(normalizeCurrentStatusForBlogOnly(undefined)).toBe('ingested');
    expect(normalizeCurrentStatusForBlogOnly('')).toBe('ingested');
  });
});

describe('normalizeProviderName', () => {
  it('canonicalizes provider spellings and rejects unknowns', () => {
    expect(normalizeProviderName('AWS')).toBe('Aws');
    expect(normalizeProviderName('google cloud')).toBe('Gcp');
    expect(normalizeProviderName('Fin-Ops')).toBe('Finops');
    expect(normalizeProviderName('oracle')).toBe('');
  });

  it('canonicalizes Docker to the stored value Docker, whatever the casing', () => {
    expect(normalizeProviderName('Docker')).toBe('Docker');
    expect(normalizeProviderName('docker')).toBe('Docker');
    expect(normalizeProviderName(' DOCKER ')).toBe('Docker');
  });

  it('knows every provider the site routes, VMware and Ansible included', () => {
    expect(normalizeProviderName('VMware')).toBe('Vmware');
    expect(normalizeProviderName('vmware')).toBe('Vmware');
    expect(normalizeProviderName('Ansible')).toBe('Ansible');
    expect(normalizeProviderName('GitHub')).toBe('Github');
    expect(normalizeProviderName('FinOps')).toBe('Finops');
    for (const key of Object.keys(PROVIDER_ALIASES)) {
      const stored = normalizeProviderName(key);
      expect(stored, key).not.toBe('');
      // The stored value lower-cases back to the route segment publish.js writes.
      expect(stored.toLowerCase(), key).toBe(key);
      expect(normalizeProviderName(stored), key).toBe(stored);
    }
  });
});

describe("validateTypedUpdates, the interview hook (ADR 0040, D5)", () => {
  it("passes any other type through untouched, without loading the schema", async () => {
    stubSiblingModulesForTests({ schema: {} });
    const updates = { title: "x", qa: "not a list" };
    expect(await validateTypedUpdates("blog", updates)).toBe(updates);
    expect(await validateTypedUpdates(undefined, updates)).toBe(updates);
    stubSiblingModulesForTests(null);
  });

  it("passes an interview update naming none of the interview fields through untouched", async () => {
    stubSiblingModulesForTests({ schema: {} });
    const updates = { summary: "a summary" };
    expect(await validateTypedUpdates("interview", updates)).toBe(updates);
    stubSiblingModulesForTests(null);
  });

  it("runs the interview fields through the schema and keeps the checked form, both title spellings", async () => {
    const validateInterviewFields = vi.fn((fields) => ({ ...fields, title: fields.title.trim(), tags: ["a-b"] }));
    stubSiblingModulesForTests({ schema: { validateInterviewFields } });
    const out = await validateTypedUpdates("interview", { title: "  Spaced  ", tags: ["A-B"], summary: "s" });
    expect(validateInterviewFields).toHaveBeenCalledWith({ title: "  Spaced  ", tags: ["A-B"] });
    expect(out).toEqual({ title: "Spaced", Title: "Spaced", tags: ["a-b"], summary: "s" });
    stubSiblingModulesForTests(null);
  });

  it("refuses with the schema's own sentence as a ContentValidationError", async () => {
    stubSiblingModulesForTests({
      schema: {
        validateInterviewFields: () => {
          throw new AuthoredError("qa[2] a is missing.");
        },
      },
    });
    await expect(validateTypedUpdates("interview", { qa: [{ q: "q" }] })).rejects.toMatchObject({
      name: "ContentValidationError",
      message: "qa[2] a is missing.",
    });
    stubSiblingModulesForTests(null);
  });

  it("names every field the admin page edits", () => {
    expect([...INTERVIEW_UPDATE_FIELDS].sort()).toEqual(
      ["bio", "date", "guest", "image", "qa", "related", "subtitle", "tags", "title"]
    );
  });
});

describe("an interview's private blocks and its type through updateContentItem (ADR 0040, D9)", () => {
  it("refuses consent, provenance, interview, transcription and type like every other protected field", () => {
    for (const key of ["consent", "provenance", "interview", "transcription", "type"]) {
      expect(() => validateAndNormalizeUpdateContentItemUpdates({ [key]: { planted: true } })).toThrow(
        `updates cannot modify protected field: ${key}`
      );
    }
  });

  it("refuses turning a document into an interview, or an interview into anything else", async () => {
    stubSiblingModulesForTests({ schema: { validateInterviewFields: (f) => f } });
    // `type` is refused earlier, as a protected field; this check is the
    // second line for the two keys pages may send and any direct caller.
    for (const key of ["type", "publishTarget", "contentType"]) {
      await expect(validateTypedUpdates("blog", { [key]: "Interview" })).rejects.toMatchObject({
        name: "ContentValidationError",
        message: expect.stringContaining("POST cms/interviews"),
      });
      await expect(validateTypedUpdates("interview", { [key]: "blog" })).rejects.toMatchObject({
        name: "ContentValidationError",
        message: expect.stringContaining("stays an interview"),
      });
    }
    // Saying what it already is, or clearing nothing, is fine either way.
    expect(await validateTypedUpdates("interview", { publishTarget: "interview" })).toEqual({ publishTarget: "interview" });
    expect(await validateTypedUpdates("blog", { publishTarget: "framework" })).toEqual({ publishTarget: "framework" });
    stubSiblingModulesForTests(null);
  });
});

describe("protected fields cannot be reached through a dotted name (review of #1886)", () => {
  it.each(["originRef.label", "originRef.id", "slug.x", "a.b"])(
    "refuses %s, which patchDoc would read as a path into an object",
    (key) => {
      expect(() =>
        validateAndNormalizeUpdateContentItemUpdates({ [key]: "Forged" }),
      ).toThrow(/nested field with a dot/);
    },
  );

  it("still refuses the whole field by name", () => {
    expect(() =>
      validateAndNormalizeUpdateContentItemUpdates({ originRef: { page: "ambassador" } }),
    ).toThrow(/protected field: originRef/);
  });

  it("refuses the Deep review, so a save cannot turn a verdict into a sign-off (ADR 0051)", () => {
    expect(() =>
      validateAndNormalizeUpdateContentItemUpdates({ deepReview: { status: "complete", verdict: "SIGN_OFF" } }),
    ).toThrow(/protected field: deepReview/);
  });

  it("refuses an article's audio, so a save cannot point readers' player anywhere (ADR 0056)", () => {
    for (const field of ["articleAudio", "listenAudio"]) {
      expect(() => validateAndNormalizeUpdateContentItemUpdates({ [field]: { url: "https://example.com/x.mp3" } })).toThrow(
        new RegExp(`protected field: ${field}`),
      );
    }
  });

  it("refuses the recording an AI draft was written from, so a save cannot plant or change it (#2096)", () => {
    expect(() =>
      validateAndNormalizeUpdateContentItemUpdates({ sourceRecordingId: "rec-example" }),
    ).toThrow(/protected field: sourceRecordingId/);
  });

  it("refuses the recording id in other capitals too (review of #2103)", () => {
    for (const field of ["SourceRecordingId", "SOURCERECORDINGID", "sourcerecordingid"]) {
      expect(() => validateAndNormalizeUpdateContentItemUpdates({ [field]: "rec-example" })).toThrow(
        /protected field/,
      );
    }
  });
});

describe("a piece's address fields have no writer on this route (#1993)", () => {
  it.each(["slugPageUrl", "publishedUrl", "publicUrl", "blogUrl", "curatedSubpagePath"])(
    "refuses an ordinary save that names %s, with a plain sentence",
    (field) => {
      expect(PIECE_ADDRESS_FIELDS).toContain(field);
      expect(FORBIDDEN_CONTENT_UPDATE_KEYS.has(field)).toBe(true);
      expect(() =>
        validateAndNormalizeUpdateContentItemUpdates({
          title: "Fine",
          [field]: "https://elsewhere.example/page",
        }),
      ).toThrow(
        `updates cannot modify protected field: ${field}. A piece's address is set only when it is published or by the Slug control, not by a save.`,
      );
    },
  );

  it("covers every field the address rule reads as an address", () => {
    expect([...PIECE_ADDRESS_FIELDS].sort()).toEqual(
      [...ADDRESS_FIELDS, "curatedSubpagePath"].sort(),
    );
  });

  it("an empty value or a null is refused too, so a save cannot clear an address", () => {
    expect(() => validateAndNormalizeUpdateContentItemUpdates({ slugPageUrl: "" })).toThrow(
      /protected field: slugPageUrl/,
    );
    expect(() =>
      validateAndNormalizeUpdateContentItemUpdates({ curatedSubpagePath: null }),
    ).toThrow(/protected field: curatedSubpagePath/);
  });

  it("the fields' own writers patch the document directly and never call this validator", () => {
    // The publish step, the Slug control, the republish that follows a new
    // slug, and the feed trigger that files a curated page. Were one of them
    // to route through updateContentItem, the refusal above would stop it.
    const here = dirname(fileURLToPath(import.meta.url));
    const writers = [
      ["publish-pipeline.js", "slugPageUrl"],
      ["publish-slugs.js", "slugPageUrl"],
      ["set-slug.js", "curatedSubpagePath"],
      ["publish-republish.js", "curatedSubpagePath"],
      ["../triggers/handlers.js", "curatedSubpagePath"],
    ];
    for (const [file, field] of writers) {
      const source = readFileSync(join(here, file), "utf8");
      expect(source, file).toContain(field);
      expect(source, file).not.toMatch(/validateAndNormalizeUpdateContentItemUpdates|postJSON\(["']updateContentItem/);
    }
  });
});

describe("the schedule and soft-delete fields belong to their own routes", () => {
  it("names the four fields", () => {
    expect([...SCHEDULE_AND_DELETE_FIELDS].sort()).toEqual([
      "scheduledPublishCompletedAt",
      "scheduledPublishDate",
      "softDeleteExpiresAt",
      "softDeletedAt",
    ]);
  });

  it.each(SCHEDULE_AND_DELETE_FIELDS)("refuses %s on a save and says where to go", (field) => {
    expect(FORBIDDEN_CONTENT_UPDATE_KEYS.has(field)).toBe(true);
    expect(() =>
      validateAndNormalizeUpdateContentItemUpdates({ [field]: "2020-01-01T00:00:00.000Z" }),
    ).toThrow(`updates cannot modify protected field: ${field}. ${SCHEDULE_AND_DELETE_REASON}`);
  });

  it.each(SCHEDULE_AND_DELETE_FIELDS)("refuses %s as a null, an empty value or a dotted name too", (field) => {
    expect(() => validateAndNormalizeUpdateContentItemUpdates({ [field]: null })).toThrow(
      new RegExp(`protected field: ${field}`),
    );
    expect(() => validateAndNormalizeUpdateContentItemUpdates({ [field]: "" })).toThrow(
      new RegExp(`protected field: ${field}`),
    );
    expect(() => validateAndNormalizeUpdateContentItemUpdates({ [`${field}.x`]: "y" })).toThrow(
      /nested field with a dot/,
    );
  });

  it.each(SCHEDULE_AND_DELETE_FIELDS)("refuses %s when its name is padded with spaces", (field) => {
    expect(() =>
      validateAndNormalizeUpdateContentItemUpdates({ [` ${field} `]: "2020-01-01T00:00:00.000Z" }),
    ).toThrow(new RegExp(`protected field: ${field}`));
  });

  it("leaves the other date fields a save may set alone", () => {
    expect(
      validateAndNormalizeUpdateContentItemUpdates({ publishedDate: "2026-08-06" }),
    ).toHaveProperty("publishedDate");
  });

  it("the fields' own writers patch the document directly and never call this validator", () => {
    // The schedule routes, the publish timer, the delete and archive routes,
    // the status transition and the clean-up timer. Were one of them to route
    // through updateContentItem, the refusal above would stop it.
    const here = dirname(fileURLToPath(import.meta.url));
    const writers = [
      ["../content-workflow/schedule.js", "scheduledPublishDate"],
      ["../scheduled-publish.js", "scheduledPublishCompletedAt"],
      ["../content-workflow.js", "softDeletedAt"],
      ["../content-workflow.js", "softDeleteExpiresAt"],
      ["content-status.js", "scheduledPublishDate"],
      ["content-status.js", "softDeleteExpiresAt"],
      ["../timers/content-cleanup.js", "softDeletedAt"],
    ];
    for (const [file, field] of writers) {
      const source = readFileSync(join(here, file), "utf8");
      expect(source, file).toContain(field);
      expect(source, file).not.toMatch(/validateAndNormalizeUpdateContentItemUpdates|createContentDocument\(/);
    }
  });
});

describe('the stamps the reject, archive and delete steps set', () => {
  it('are the five the server sets itself, and are on the save\'s list', () => {
    expect([...REJECT_ARCHIVE_AND_DELETE_STAMPS].sort()).toEqual([
      'archivedAt',
      'deletionReason',
      'deletionRequestedBy',
      'rejectedAt',
      'softDeletedReason',
    ]);
    for (const field of REJECT_ARCHIVE_AND_DELETE_STAMPS) {
      expect(FORBIDDEN_CONTENT_UPDATE_KEYS.has(field), field).toBe(true);
    }
  });

  it.each(REJECT_ARCHIVE_AND_DELETE_STAMPS)('refuses %s on a save', (field) => {
    expect(() =>
      validateAndNormalizeUpdateContentItemUpdates({ Title: 'T', [field]: '2020-01-01T00:00:00.000Z' })
    ).toThrow(`updates cannot modify protected field: ${field}`);
  });

  it.each(REJECT_ARCHIVE_AND_DELETE_STAMPS)('refuses %s as a null, with a padded name and as a dotted name too', (field) => {
    expect(() => validateAndNormalizeUpdateContentItemUpdates({ [field]: null })).toThrow(
      `updates cannot modify protected field: ${field}`
    );
    expect(() => validateAndNormalizeUpdateContentItemUpdates({ [` ${field} `]: 'x' })).toThrow(
      `updates cannot modify protected field: ${field}`
    );
    expect(() => validateAndNormalizeUpdateContentItemUpdates({ [`${field}.x`]: 'x' })).toThrow(
      'updates cannot name a nested field with a dot'
    );
  });
});

describe('the fields the publish step, the forge and the caption job set', () => {
  it('are the five the server sets itself, and are on the save\'s list', () => {
    expect([...PUBLISH_AND_FORGE_JOB_FIELDS].sort()).toEqual([
      'forgeGrade',
      'forgeMeta',
      'forgeReadyNotifyTrigger',
      'socialCaptionGeneratedAt',
      'socialCaptionTrigger',
    ]);
    for (const field of PUBLISH_AND_FORGE_JOB_FIELDS) {
      expect(FORBIDDEN_CONTENT_UPDATE_KEYS.has(field), field).toBe(true);
    }
  });

  it.each(PUBLISH_AND_FORGE_JOB_FIELDS)('refuses %s on a save, whatever value it is sent with', (field) => {
    for (const value of [true, false, null, 'x', { overall: 100 }]) {
      expect(() => validateAndNormalizeUpdateContentItemUpdates({ Title: 'T', [field]: value })).toThrow(
        `updates cannot modify protected field: ${field}`
      );
    }
    expect(() => validateAndNormalizeUpdateContentItemUpdates({ [`${field}.x`]: 'x' })).toThrow(
      'updates cannot name a nested field with a dot'
    );
  });

  it('still takes the two trigger flags a save is not held from', () => {
    expect(
      validateAndNormalizeUpdateContentItemUpdates({ inspectTrigger: false, altCoverImageTrigger: true })
    ).toEqual({ inspectTrigger: false, altCoverImageTrigger: true });
  });
});
