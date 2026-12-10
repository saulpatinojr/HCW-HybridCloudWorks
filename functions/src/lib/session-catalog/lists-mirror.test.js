/**
 * The Session Catalog page keeps its own copy of the server's fixed lists
 * (#2161), in frontend/src/pages/admin/sessionCatalog/catalogModel.js. This
 * test holds the two together. It lives on the server side because the
 * functions job's CI filter already covers frontend/src/, while the frontend
 * job's filter does not cover this folder, so a change to either file runs it.
 */
import { describe, expect, it } from "vitest";
import * as browser from "../../../../frontend/src/pages/admin/sessionCatalog/catalogModel.js";
import * as server from "./lists.js";
import { CATALOG_ROLE } from "./model.js";

describe("the browser copy of the Session Catalog lists", () => {
  it.each(["STATUSES", "LEVELS", "FORMATS", "TRACKS", "INTERNAL_FIELDS"])(
    "%s matches lists.js",
    (name) => {
      expect([...browser[name]]).toEqual([...server[name]]);
    },
  );

  it("has the same 750 limit", () => {
    expect(browser.SHORT_750_MAX).toBe(server.SHORT_750_MAX);
  });

  it("asks for the same lowest role as the server", () => {
    expect(browser.CATALOG_MIN_ROLE).toBe(CATALOG_ROLE);
  });
});
