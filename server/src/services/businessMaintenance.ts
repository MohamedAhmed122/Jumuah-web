import { BusinessCategory } from "../models/BusinessCategory.js";
import { HalalPlace } from "../models/HalalPlace.js";
import type { LegacyPlaceType } from "../utils/business.js";

/** The fixed Food tab categories, created from the old place types. Admins may rename them. */
export const foodCategorySeeds: Array<{ legacyKey: LegacyPlaceType; name: { en: string; ru: string; lt: string } }> = [
  { legacyKey: "restaurant", name: { en: "Restaurant", ru: "Ресторан", lt: "Restoranas" } },
  { legacyKey: "fast_food", name: { en: "Fast food", ru: "Фастфуд", lt: "Greitas maistas" } },
  { legacyKey: "grocery", name: { en: "Grocery", ru: "Продукты", lt: "Maisto prekės" } },
  { legacyKey: "supermarket_halal", name: { en: "Halal supermarket", ru: "Халяль супермаркет", lt: "Halal prekybos centras" } }
];

/**
 * Upgrade approved by the user: make sure the 4 Food categories exist (matched by
 * legacyKey, never by name, so renames are kept) and link each existing place that has
 * no categories yet to the one matching its old place type. Idempotent and additive:
 * it never overwrites categories an admin has chosen and never removes the old field.
 */
export async function upgradeBusinessCategories() {
  const idByKey = new Map<string, unknown>();
  for (const [index, seed] of foodCategorySeeds.entries()) {
    const category = await BusinessCategory.findOneAndUpdate(
      { legacyKey: seed.legacyKey },
      { $setOnInsert: { name: seed.name, section: "food", legacyKey: seed.legacyKey, sortOrder: index, isActive: true } },
      { upsert: true, new: true }
    );
    idByKey.set(seed.legacyKey, category._id);
  }
  let linked = 0;
  for (const [legacyKey, categoryId] of idByKey) {
    const result = await HalalPlace.updateMany(
      { category: legacyKey, $or: [{ categoryIds: { $exists: false } }, { categoryIds: { $size: 0 } }] },
      { $set: { categoryIds: [categoryId] } },
      { timestamps: false }
    );
    linked += result.modifiedCount;
  }
  return { linked };
}
