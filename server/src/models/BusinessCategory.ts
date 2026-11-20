import mongoose, { Schema } from "mongoose";
import type { LocalizedString } from "./Announcement.js";
import { legacyPlaceTypes, type BusinessSection, type LegacyPlaceType } from "../utils/business.js";

export interface BusinessCategoryDocument {
  name: LocalizedString;
  /** App tab: "food" (fixed set, from the old place types) or "other" (admin-created services). */
  section: BusinessSection;
  /** Set only on the built-in Food categories; maps back to the old HalalPlace.category value. */
  legacyKey?: LegacyPlaceType;
  sortOrder: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const localizedNameSchema = new Schema<LocalizedString>(
  {
    en: { type: String, required: true, trim: true },
    ru: { type: String, required: true, trim: true },
    lt: { type: String, required: true, trim: true }
  },
  { _id: false }
);

const businessCategorySchema = new Schema<BusinessCategoryDocument>(
  {
    name: { type: localizedNameSchema, required: true },
    section: { type: String, enum: ["food", "other"], required: true, index: true },
    legacyKey: { type: String, enum: legacyPlaceTypes },
    sortOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true, index: true }
  },
  { timestamps: true }
);

businessCategorySchema.index({ legacyKey: 1 }, { unique: true, partialFilterExpression: { legacyKey: { $type: "string" } } });

export const BusinessCategory = mongoose.model<BusinessCategoryDocument>("BusinessCategory", businessCategorySchema);
