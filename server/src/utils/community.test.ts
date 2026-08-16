import assert from "node:assert/strict";
import test from "node:test";
import { communityFeedQuerySchema, communityMosqueFilter, exactCaseInsensitiveRegex, MAX_COMMUNITY_MOSQUE_IDS } from "./community.js";
import { localizedText, serializeAnnouncement, serializeEvent } from "../routes/public.js";
import { EventAttendance } from "../models/EventAttendance.js";

const id = (value: number) => value.toString(16).padStart(24, "0");

test("accepts the backward-compatible single-mosque query", () => {
  assert.deepEqual(communityFeedQuerySchema.parse({ mosqueId: id(1), lang: "lt" }), {
    mosqueIds: [id(1)], lang: "lt", deviceId: undefined
  });
});

test("accepts multiple mosques and eliminates repeated selection IDs", () => {
  assert.deepEqual(communityFeedQuerySchema.parse({ mosqueIds: `${id(1)},${id(2)},${id(1)}` }).mosqueIds, [id(1), id(2)]);
});

test("rejects missing, empty, invalid, ambiguous, and oversized selections", () => {
  assert.equal(communityFeedQuerySchema.safeParse({}).success, false);
  assert.equal(communityFeedQuerySchema.safeParse({ mosqueIds: "" }).success, false);
  assert.equal(communityFeedQuerySchema.safeParse({ mosqueIds: `${id(1)},invalid` }).success, false);
  assert.equal(communityFeedQuerySchema.safeParse({ mosqueId: id(1), mosqueIds: id(2) }).success, false);
  const tooMany = Array.from({ length: MAX_COMMUNITY_MOSQUE_IDS + 1 }, (_, index) => id(index + 1)).join(",");
  assert.equal(communityFeedQuerySchema.safeParse({ mosqueIds: tooMany }).success, false);
});

test("validates and preserves the device-specific event query", () => {
  const result = communityFeedQuerySchema.parse({ mosqueIds: id(1), deviceId: "device-123", lang: "lt" });
  assert.equal(result.deviceId, "device-123");
  assert.equal(result.lang, "lt");
  assert.equal(communityFeedQuerySchema.safeParse({ mosqueIds: id(1), deviceId: " " }).success, false);
});

test("matches city values case-insensitively and exactly", () => {
  const regex = exactCaseInsensitiveRegex("Vilnius");
  assert.equal(regex.test("vilnius"), true);
  assert.equal(regex.test("Vilnius district"), false);
  assert.equal(exactCaseInsensitiveRegex("City (North)").test("city (north)"), true);
});

test("uses Lithuanian localization with English fallback", () => {
  assert.equal(localizedText({ en: "English", lt: "Lietuvių" }, "lt"), "Lietuvių");
  assert.equal(localizedText({ en: "English" }, "lt"), "English");
});

test("builds one any-selected-mosque database predicate for multi-assigned feed items", () => {
  assert.deepEqual(communityMosqueFilter([id(1), id(2)]), { $in: [id(1), id(2)] });
  const item = serializeAnnouncement({
    _id: id(3), mosqueIds: [id(1), id(2)], title: { en: "Fallback" }, descriptionHtml: { en: "Body" }
  }, "lt");
  assert.equal((item as Record<string, unknown>).id, id(3));
  assert.equal(item.title, "Fallback");
});

test("preserves device-specific joined state and event registration fields", async () => {
  const originalCount = EventAttendance.countDocuments;
  const originalFindOne = EventAttendance.findOne;
  (EventAttendance as unknown as { countDocuments: () => Promise<number> }).countDocuments = async () => 4;
  (EventAttendance as unknown as { findOne: () => { select: () => Promise<object> } }).findOne = () => ({ select: async () => ({ _id: id(9) }) });
  try {
    const item = await serializeEvent({
      _id: id(4), title: { en: "Event", lt: "Renginys" }, descriptionHtml: { en: "Body" },
      capacity: 4, registrationEnabled: true, status: "published", mosqueIds: [id(1), id(2)],
      eventDate: new Date("2026-09-01T10:00:00.000Z"), locationType: "mosque", locationMosqueId: id(1)
    }, "lt", "device-123");
    assert.equal(item.title, "Renginys");
    assert.equal(item.joined, true);
    assert.equal(item.attendeeCount, 4);
    assert.equal(item.isFull, true);
    assert.equal((item as Record<string, unknown>).registrationEnabled, true);
  } finally {
    EventAttendance.countDocuments = originalCount;
    EventAttendance.findOne = originalFindOne;
  }
});
