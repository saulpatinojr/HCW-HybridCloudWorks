/**
 * The list of writable content fields (content-writable-fields.js), and the
 * guards that stop it drifting from the lists beside it: the protected
 * names, the interview schema, the Drafts fields and the agent key's rules.
 */
import { describe, expect, it } from "vitest";
import {
  CREATE_HANDLED_FIELDS,
  CREATE_STORED_PROTECTED_FIELDS,
  FIELD_LIST_ROUTES,
  KNOWN_FIELD_NAMES,
  UNDECIDED_FIELDS,
  WRITABLE_FIELD_GROUPS,
  isHandledField,
  writableFieldsFor,
} from "./content-writable-fields.js";
import {
  FORBIDDEN_CONTENT_UPDATE_KEYS,
  INTERVIEW_UPDATE_FIELDS,
  PIECE_ADDRESS_FIELDS,
  SCHEDULE_AND_DELETE_FIELDS,
  validateAndNormalizeUpdateContentItemUpdates,
} from "./content-update-validation.js";
import { DRAFT_FIELDS } from "./drafts.js";
import { POLICY } from "../agent-content/admin-access.js";

const create = writableFieldsFor("create");
const update = writableFieldsFor("update");

describe("the list itself", () => {
  it("has a reason and at least one field in every group", () => {
    for (const entry of WRITABLE_FIELD_GROUPS) {
      expect(entry.reason.length, entry.id).toBeGreaterThan(20);
      expect(entry.fields.length, entry.id).toBeGreaterThan(0);
      expect(entry.routes.length, entry.id).toBeGreaterThan(0);
      for (const route of entry.routes) expect(FIELD_LIST_ROUTES).toContain(route);
    }
  });

  // The interview group is the interview schema's own list, taken whole, so
  // it repeats `title` and `tags`; every other group names a field once.
  it("names each group once, and a field once outside the interview group", () => {
    const ids = WRITABLE_FIELD_GROUPS.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const route of FIELD_LIST_ROUTES) {
      const fields = WRITABLE_FIELD_GROUPS.filter(
        (entry) => entry.routes.includes(route) && entry.id !== "interview",
      ).flatMap((entry) => entry.fields);
      expect(new Set(fields).size, route).toBe(fields.length);
    }
  });

  it("is frozen, so a caller cannot widen it at run time", () => {
    expect(Object.isFrozen(WRITABLE_FIELD_GROUPS)).toBe(true);
    expect(Object.isFrozen(WRITABLE_FIELD_GROUPS[0].fields)).toBe(true);
  });

  it("answers an empty list for a route it does not know", () => {
    expect(writableFieldsFor("delete").size).toBe(0);
    expect(isHandledField("delete", "id")).toBe(false);
  });

  it("holds no field name with a dot, which a save reads as a path", () => {
    for (const name of KNOWN_FIELD_NAMES) expect(name).not.toContain(".");
  });
});

describe("what the screens send is inside the list", () => {
  it("covers the create payload of the create screen", () => {
    // frontend/src/components/admin/submit-urls/persistStage.js
    // buildContentCreatePayload, with its three helper halves.
    const sent = [
      "url", "sourceUrl", "kbArticleUrls", "CD Url", "source", "contentStatus",
      "inspectTrigger", "storageCollection", "type", "publishTarget", "kind", "ideaOrigin",
      "cloudProvider", "Cloud Provider", "landingProvider", "targetLandingZone",
      "Title", "title", "Summary", "summary", "Content", "content", "postContent",
      "keyTopics", "topic", "imagePromptSeed", "imagePromptDetails", "summaryPrompt",
      "detailsPrompt", "Published At", "heroImageUrl", "contentImageUrl", "altCoverImage",
      "secondaryImageUrls", "aiImageUrls", "frameworkSourceUrls", "officialSources",
      "frameworkKnowledgePrompt", "frameworkDiagramPrompt", "frameworkImagePrompt",
      "frameworkConceptSeeds", "Live", "approvedForBlog",
    ];
    expect(sent.filter((name) => !create.has(name))).toEqual([]);
  });

  it("covers what the review boards, the review header and the blog sidebar save", () => {
    const sent = [
      // ArchitectureReviewBoard.jsx initialBlueprintForm
      "title", "summary", "promise", "topic", "cloudProvider", "category", "complexity", "tags",
      "overviewHtml", "diagramUrl", "howItWorks", "keyServices", "practices", "outcome",
      "whenNotToUse", "finopsCostTraps", "landingZonePreset", "interactiveLabId",
      "technicalSpecs", "costAnalysis", "terraformCode", "deploymentSteps", "hotspots",
      "diagramXml",
      // FrameworkReviewBoard.jsx initialFrameworkForm
      "featured", "docLink", "commandExample", "keyPillars", "frameworkConcepts", "patterns",
      "architectureRecommendation", "frameworkSourceUrls", "frameworkKnowledgePrompt",
      "frameworkDiagramPrompt", "frameworkImagePrompt", "maturityScores",
      // ReviewPage.jsx TaxonomyEditor; blog-review/useBlogReviewActions.js
      "kind", "ideaOrigin", "Cloud Provider", "keyTopics",
    ];
    expect(sent.filter((name) => !update.has(name))).toEqual([]);
  });

  it("covers every interview field the save checks against the schema", () => {
    expect(INTERVIEW_UPDATE_FIELDS.filter((name) => !update.has(name))).toEqual([]);
  });

  it("covers the second spelling the save writes beside a field it was sent", () => {
    const written = validateAndNormalizeUpdateContentItemUpdates({
      title: "A title",
      summary: "A summary",
      tags: ["one"],
      cloudProvider: "azure",
    });
    expect(Object.keys(written).filter((name) => !update.has(name))).toEqual([]);
  });
});

describe("the protected names and the list cannot drift apart", () => {
  it("lets a save write no protected name", () => {
    const both = [...FORBIDDEN_CONTENT_UPDATE_KEYS].filter((name) => update.has(name));
    expect(both).toEqual([]);
  });

  // A name added to FORBIDDEN_CONTENT_UPDATE_KEYS fails here until someone
  // decides what a CREATE does with it: writable (in a create group), dropped
  // or overwritten (CREATE_HANDLED_FIELDS), or still stored as sent and to be
  // closed by enforcing (CREATE_STORED_PROTECTED_FIELDS).
  it("has a decision for a create on every protected name", () => {
    const decided = (name) =>
      create.has(name) ||
      CREATE_HANDLED_FIELDS.includes(name) ||
      CREATE_STORED_PROTECTED_FIELDS.includes(name);
    expect([...FORBIDDEN_CONTENT_UPDATE_KEYS].filter((name) => !decided(name))).toEqual([]);
  });

  it("gives each protected name one decision for a create, not two", () => {
    for (const name of FORBIDDEN_CONTENT_UPDATE_KEYS) {
      const decisions = [
        create.has(name),
        CREATE_HANDLED_FIELDS.includes(name),
        CREATE_STORED_PROTECTED_FIELDS.includes(name),
      ].filter(Boolean);
      expect(decisions.length, name).toBe(1);
    }
  });

  it("lists as stored-as-sent only names that are protected on a save", () => {
    for (const name of CREATE_STORED_PROTECTED_FIELDS) {
      expect(FORBIDDEN_CONTENT_UPDATE_KEYS.has(name), name).toBe(true);
    }
  });

  it("counts the address, schedule and delete fields as handled on a create", () => {
    for (const name of [...PIECE_ADDRESS_FIELDS, ...SCHEDULE_AND_DELETE_FIELDS]) {
      expect(isHandledField("create", name), name).toBe(true);
      expect(create.has(name), name).toBe(false);
    }
  });
});

describe("the Drafts fields have a decision here", () => {
  // The Drafts routes hold their own list (drafts.js). A field added there
  // fails here until it is writable on a save or listed as undecided.
  it("has every draft field either writable on a save or listed as undecided", () => {
    const undecided = UNDECIDED_FIELDS.filter((entry) => entry.route === "update").map(
      (entry) => entry.field,
    );
    const missing = DRAFT_FIELDS.filter((name) => !update.has(name) && !undecided.includes(name));
    expect(missing).toEqual([]);
  });

  it("keeps an undecided field outside the list on its route, with a reason", () => {
    for (const entry of UNDECIDED_FIELDS) {
      expect(writableFieldsFor(entry.route).has(entry.field), entry.field).toBe(false);
      expect(entry.why.length, entry.field).toBeGreaterThan(10);
    }
  });
});

describe("an agent key's rules stay inside the list", () => {
  // The key's own tools write drafts through the Drafts routes. On the two
  // routes here its policy (agent-content/admin-access.js POLICY) limits the
  // VALUE of a few fields. Each field such a rule names must be writable, or
  // enforcing the list would refuse a write the policy allows.
  const bodyRulesOf = (route) =>
    POLICY.filter((row) => row.route === route).flatMap((row) => row.body ?? []);

  it("finds both routes in the policy, so a renamed row cannot pass by matching nothing", () => {
    expect(POLICY.some((row) => row.route === "createContentItem")).toBe(true);
    expect(POLICY.some((row) => row.route === "updateContentItem")).toBe(true);
  });

  it("finds the create row and its rules in the policy", () => {
    expect(bodyRulesOf("createContentItem").length).toBeGreaterThan(0);
  });

  it("has every field a create rule names in the create list", () => {
    const named = bodyRulesOf("createContentItem").map((rule) => rule.field.replace(/^data\./, ""));
    expect(named.filter((name) => !create.has(name))).toEqual([]);
  });

  it("has no body rule on a save for the list to disagree with", () => {
    expect(bodyRulesOf("updateContentItem")).toEqual([]);
  });
});
