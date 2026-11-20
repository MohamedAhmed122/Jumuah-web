// Rules for businesses (halal places and Muslim-owned services).
import { weekdays, type Weekday } from "./classSchedule.js";

export const legacyPlaceTypes = ["restaurant", "grocery", "fast_food", "supermarket_halal"] as const;
export type LegacyPlaceType = (typeof legacyPlaceTypes)[number];
export type BusinessSection = "food" | "other";

/** One opening range per day; a missing day is closed. `close` earlier than `open` means after midnight. */
export type OpeningHours = Partial<Record<Weekday, { open: string; close: string }>>;

export type CategoryLike = { id: string; section: BusinessSection; legacyKey?: LegacyPlaceType; sortOrder?: number };

/**
 * The old single `category` field, still read by the shipped app (e.g. its butcher list).
 * Derived from the first Food category (by sort order) that maps to an old place type.
 */
export function legacyCategory(categoryIds: string[], categories: CategoryLike[]): LegacyPlaceType | undefined {
  return categories
    .filter((category) => categoryIds.includes(category.id) && category.section === "food" && category.legacyKey)
    .sort((left, right) => (left.sortOrder ?? 0) - (right.sortOrder ?? 0))[0]?.legacyKey;
}

/** The app tabs a business appears in. */
export function businessSections(categoryIds: string[], categories: CategoryLike[]): BusinessSection[] {
  const sections = new Set(categories.filter((category) => categoryIds.includes(category.id)).map((category) => category.section));
  return (["food", "other"] as const).filter((section) => sections.has(section));
}

/**
 * The old free-text `hours` ("HH:mm-HH:mm") for the shipped app: the range used on most open days.
 * Undefined when the business has no open day.
 */
export function legacyHours(openingHours: OpeningHours | undefined) {
  const counts = new Map<string, number>();
  for (const day of weekdays) {
    const range = openingHours?.[day];
    if (range) counts.set(`${range.open}-${range.close}`, (counts.get(`${range.open}-${range.close}`) ?? 0) + 1);
  }
  let best: string | undefined;
  for (const [range, count] of counts) if (!best || count > counts.get(best)!) best = range;
  return best;
}
