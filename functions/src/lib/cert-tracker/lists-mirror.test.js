/**
 * The Cert Tracker Page keeps its own copy of the server's fixed lists
 * (#2436, T3), in frontend/src/pages/admin/certTracker/trackerModel.js. This
 * test holds the two together. It lives on the server side because the
 * functions job's CI filter already covers frontend/src/, while the frontend
 * job's filter does not cover this folder, so a change to either file runs it.
 */
import { describe, expect, it } from "vitest";
import * as browser from "../../../../frontend/src/pages/admin/certTracker/trackerModel.js";
import * as server from "./lists.js";
import { compareRows } from "./deadlines.js";

const plain = (value) => JSON.parse(JSON.stringify(value));

describe("the browser copy of the Cert Tracker lists", () => {
  it.each([
    "KINDS",
    "STATUSES",
    "OPEN_STATUSES",
    "START_STATUSES",
    "SAVE_TRANSITIONS",
    "OBTAINED_VIA",
    "SOURCE_KINDS",
    "VOUCHER_STATUSES",
    "DEADLINE_KINDS",
    "RECORD_DATE_FIELDS",
    "CONTENT_HOOKS",
  ])("%s matches lists.js", (name) => {
    expect(plain(browser[name])).toEqual(plain(server[name]));
  });

  it("has the server's own number for every limit it keeps", () => {
    expect(Object.keys(browser.LIMITS).length).toBeGreaterThan(0);
    expect(plain(server.LIMITS)).toMatchObject(plain(browser.LIMITS));
  });

  it("has the same portal check step and urgent days", () => {
    expect(browser.PORTAL_CHECK_STEP_DAYS).toBe(server.PORTAL_CHECK_STEP_DAYS);
    expect(browser.URGENT_DAYS).toBe(server.URGENT_DAYS);
  });

  it("asks for the same lowest role as the server", () => {
    expect(browser.TRACKER_MIN_ROLE).toBe(server.TRACKER_ROLE);
  });

  it("has a word on screen for every value of each list", () => {
    for (const s of server.STATUSES) expect(browser.STATUS_LABELS[s]).toBeTruthy();
    for (const k of server.KINDS) expect(browser.KIND_LABELS[k]).toBeTruthy();
    for (const o of server.OBTAINED_VIA) expect(browser.OBTAINED_LABELS[o]).toBeTruthy();
    for (const s of server.SOURCE_KINDS) expect(browser.SOURCE_LABELS[s]).toBeTruthy();
    for (const s of server.VOUCHER_STATUSES) expect(browser.VOUCHER_STATUS_LABELS[s]).toBeTruthy();
    for (const h of server.CONTENT_HOOKS) expect(browser.HOOK_LABELS[h]).toBeTruthy();
  });

  it("sorts rows the way the server's list does", () => {
    const rows = [
      { id: "c", name: "C", status: "holding", vouchers: [], nearestDeadline: null, hasPortalCheck: false },
      {
        id: "b",
        name: "B",
        status: "holding",
        vouchers: [{ status: "live", portalCheckDate: "2026-01-20" }],
        nearestDeadline: null,
        hasPortalCheck: true,
      },
      { id: "a", name: "A", status: "studying", vouchers: [], nearestDeadline: { date: "2026-02-01" } },
      { id: "d", name: "D", status: "scheduled", vouchers: [], nearestDeadline: { date: "2026-01-15" } },
    ];
    const order = (cmp) => [...rows].sort(cmp).map((r) => r.id);
    expect(order(browser.compareRows)).toEqual(order(compareRows));
    expect(order(browser.compareRows)).toEqual(["d", "a", "b", "c"]);
  });
});
