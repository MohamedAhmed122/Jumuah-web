import assert from "node:assert/strict";
import test from "node:test";
import { businessSections, legacyCategory, legacyHours, type CategoryLike } from "./business.js";

const categories: CategoryLike[] = [
  { id: "rest", section: "food", legacyKey: "restaurant", sortOrder: 0 },
  { id: "fast", section: "food", legacyKey: "fast_food", sortOrder: 1 },
  { id: "groc", section: "food", legacyKey: "grocery", sortOrder: 2 },
  { id: "mech", section: "other", sortOrder: 0 },
  { id: "barb", section: "other", sortOrder: 1 }
];

test("derives the old place type from the first Food category", () => {
  assert.equal(legacyCategory(["groc", "rest"], categories), "restaurant");
  assert.equal(legacyCategory(["mech", "groc"], categories), "grocery");
  assert.equal(legacyCategory(["mech", "barb"], categories), undefined, "services have no old place type");
  assert.equal(legacyCategory([], categories), undefined);
});

test("puts a business in every tab its categories belong to", () => {
  assert.deepEqual(businessSections(["rest"], categories), ["food"]);
  assert.deepEqual(businessSections(["mech", "barb"], categories), ["other"]);
  assert.deepEqual(businessSections(["barb", "groc"], categories), ["food", "other"]);
  assert.deepEqual(businessSections(["missing"], categories), []);
});

test("summarises per-day hours as the old one-line hours", () => {
  assert.equal(legacyHours(undefined), undefined);
  assert.equal(legacyHours({}), undefined, "closed every day");
  assert.equal(legacyHours({
    monday: { open: "10:00", close: "22:00" },
    tuesday: { open: "10:00", close: "22:00" },
    friday: { open: "10:00", close: "02:00" },
    saturday: { open: "12:00", close: "02:00" }
  }), "10:00-22:00", "the range used on most open days");
  assert.equal(legacyHours({ sunday: { open: "18:00", close: "02:00" } }), "18:00-02:00", "after midnight is allowed");
});
