/**
 * The list of fields a create leaves alone is worked out from the list a
 * save refuses, so a name added there is left alone by a create by default.
 * The tests here hold that list, and the list of fields a create deals with
 * itself, to written-out copies, so a name added to the save's list fails
 * until someone has looked at it.
 */
import { describe, it, expect } from "vitest";
import {
  CREATE_HANDLES_ITSELF,
  CREATE_SERVER_FIELDS,
  serverFieldsSentIn,
  withoutServerFields,
} from "./content-create-fields.js";
import {
  FORBIDDEN_CONTENT_UPDATE_KEYS,
  PIECE_ADDRESS_FIELDS,
  REJECT_ARCHIVE_AND_DELETE_STAMPS,
  SCHEDULE_AND_DELETE_FIELDS,
} from "./content-update-validation.js";

describe("the fields a create leaves alone, worked out from the save's list", () => {
  it("accounts for every field a save refuses: left alone, or handled with a reason", () => {
    const unaccounted = [...FORBIDDEN_CONTENT_UPDATE_KEYS].filter(
      (field) =>
        !CREATE_SERVER_FIELDS.includes(field) &&
        !CREATE_HANDLES_ITSELF.has(field),
    );
    expect(unaccounted).toEqual([]);
  });

  it("never both leaves a field alone and handles it", () => {
    const both = CREATE_SERVER_FIELDS.filter((field) =>
      CREATE_HANDLES_ITSELF.has(field),
    );
    expect(both).toEqual([]);
  });

  it("names no handled field that a save no longer refuses", () => {
    const stale = [...CREATE_HANDLES_ITSELF.keys()].filter(
      (field) => !FORBIDDEN_CONTENT_UPDATE_KEYS.has(field),
    );
    expect(stale).toEqual([]);
  });

  it("gives every handled field a reason", () => {
    for (const [field, reason] of CREATE_HANDLES_ITSELF) {
      expect(typeof reason, field).toBe("string");
      expect(reason.trim().length, field).toBeGreaterThan(10);
    }
  });

  it("lists each left-alone field once", () => {
    expect(new Set(CREATE_SERVER_FIELDS).size).toBe(CREATE_SERVER_FIELDS.length);
  });

  /**
   * The create's list, written out. It is worked out from the save's list,
   * so a name added there lands here by default and this test fails until
   * the name is added below. That is the moment to check what a create
   * should do with it: leave it alone (add it here), or handle it itself
   * (add it to CREATE_HANDLES_ITSELF with its reason), and to check that no
   * screen and no server-side caller of createContentDocument sends it.
   */
  it("leaves alone exactly this written-out list", () => {
    expect([...CREATE_SERVER_FIELDS].sort()).toEqual([
      "Slug",
      "approvedForNews",
      "archivedAt",
      "articleAudio",
      "createdAt",
      "deepReview",
      "deletionReason",
      "deletionRequestedBy",
      "draftWriter",
      "forgeGrade",
      "forgeMeta",
      "forgeReadyNotifyTrigger",
      "formerAddresses",
      "listenAudio",
      "movedToBlogsAt",
      "publishedBlogId",
      "publishedToBlogs",
      "rejectedAt",
      "reviewNotes",
      "reviewedAt",
      "reviewedBy",
      "scheduledPublishCompletedAt",
      "scheduledPublishDate",
      "slug",
      "socialCaptionGeneratedAt",
      "socialCaptionTrigger",
      "softDeleteExpiresAt",
      "softDeletedAt",
      "softDeletedReason",
      "updatedBy",
    ]);
  });

  it("handles itself exactly this written-out list", () => {
    expect([...CREATE_HANDLES_ITSELF.keys()].sort()).toEqual([
      "Live",
      "Published At",
      "Status",
      "blogUrl",
      "consent",
      "contentStatus",
      "createdBy",
      "curatedSubpagePath",
      "interview",
      "originRef",
      "provenance",
      "publicUrl",
      "publishedAt",
      "publishedUrl",
      "slugPageUrl",
      "sourceRecordingId",
      "transcription",
      "type",
      "updatedAt",
    ]);
  });

  it("leaves alone the review, publish, slug, schedule and delete fields", () => {
    expect(CREATE_SERVER_FIELDS).toEqual(
      expect.arrayContaining([
        "slug",
        "Slug",
        "approvedForNews",
        "reviewedAt",
        "reviewedBy",
        "reviewNotes",
        "publishedToBlogs",
        "publishedBlogId",
        "movedToBlogsAt",
        "createdAt",
        "updatedBy",
        "deepReview",
        "draftWriter",
        "articleAudio",
        "listenAudio",
        ...SCHEDULE_AND_DELETE_FIELDS,
        ...REJECT_ARCHIVE_AND_DELETE_STAMPS,
      ]),
    );
  });

  it("handles the address fields itself, since the route refuses them by name", () => {
    for (const field of PIECE_ADDRESS_FIELDS) {
      expect(CREATE_HANDLES_ITSELF.has(field), field).toBe(true);
    }
  });
});

describe("withoutServerFields and serverFieldsSentIn", () => {
  it("returns a copy without the left-alone fields and does not change the data", () => {
    const data = { Title: "T", slug: "a", reviewedBy: "x", archivedAt: null };
    const kept = withoutServerFields(data);
    expect(kept).toEqual({ Title: "T" });
    expect(data).toEqual({ Title: "T", slug: "a", reviewedBy: "x", archivedAt: null });
  });

  it("names the fields sent with a value, and not the ones sent as null", () => {
    expect(
      serverFieldsSentIn({ Title: "T", slug: "a", reviewedBy: "x", archivedAt: null }),
    ).toEqual(["reviewedBy", "slug"]);
  });

  it("keeps approvedForNews sent as false, and leaves out any other value of it", () => {
    expect(withoutServerFields({ approvedForNews: false })).toEqual({ approvedForNews: false });
    expect(serverFieldsSentIn({ approvedForNews: false })).toEqual([]);
    expect(withoutServerFields({ approvedForNews: true })).toEqual({});
    expect(serverFieldsSentIn({ approvedForNews: true })).toEqual(["approvedForNews"]);
  });

  it("does not read a field named like an Object member as listed", () => {
    expect(withoutServerFields({ constructor: "kept", toString: "kept" })).toEqual({
      constructor: "kept",
      toString: "kept",
    });
    expect(CREATE_HANDLES_ITSELF.has("constructor")).toBe(false);
  });
});
