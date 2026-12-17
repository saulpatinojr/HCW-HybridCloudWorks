/**
 * The Events page keeps its own copy of the server's fixed lists (#2228), in
 * frontend/src/pages/admin/events/eventsModel.js. This test holds the two
 * together. It lives on the server side because the functions job's CI filter
 * already covers frontend/src/, as the Session Catalog's mirror test says.
 */
import { describe, expect, it } from "vitest";
import * as browser from "../../../../frontend/src/pages/admin/events/eventsModel.js";
import * as server from "./lists.js";

describe("the browser copy of the Events lists", () => {
  it.each(["EVENT_STATUSES", "TRIP_TYPES", "PAYERS", "APPROVAL_STATUSES", "COST_LINES"])(
    "%s matches lists.js",
    (name) => {
      expect([...browser[name]]).toEqual([...server[name]]);
    },
  );

  it("names a label for every choice", () => {
    for (const status of server.EVENT_STATUSES) expect(browser.STATUS_LABELS[status]).toBeTruthy();
    for (const payer of server.PAYERS) expect(browser.PAYER_LABELS[payer]).toBeTruthy();
    for (const approval of server.APPROVAL_STATUSES) expect(browser.APPROVAL_LABELS[approval]).toBeTruthy();
    for (const type of server.TRIP_TYPES) expect(browser.TRIP_LABELS[type]).toBeTruthy();
    for (const line of server.COST_LINES) expect(browser.COST_LINE_LABELS[line]).toBeTruthy();
  });

  it("asks for the same lowest role as the server", () => {
    expect(browser.EVENTS_MIN_ROLE).toBe(server.EVENTS_ROLE);
  });
});
