import mongoose, { Schema } from "mongoose";
import type { LocalizedString } from "./Announcement.js";
import { weekdays } from "../utils/classSchedule.js";
import type { ConsentStatus } from "../utils/consent.js";
import { legacyPlaceTypes, type LegacyPlaceType, type OpeningHours } from "../utils/business.js";

/**
 * A business listed in the app: a halal food place (Food tab) or a Muslim-owned service
 * such as a mechanic or barber (Others tab). The collection keeps its historical name.
 */
export interface HalalPlaceDocument {
  name: string;
  /** BusinessCategory ids; the categories' sections decide the app tab(s). */
  categoryIds: mongoose.Types.ObjectId[];
  /** Legacy single place type, derived from the Food categories and kept for the shipped app. */
  category?: LegacyPlaceType;
  /** Restaurant cuisines, e.g. "Kebab". */
  foodCategories?: string[];
  averageMealCost?: number;
  promoCode?: string;
  discountPercent?: number;
  /** "shop": has an address customers visit. "mobile": comes to the customer, no fixed address. */
  locationType: "shop" | "mobile";
  address?: string;
  lat?: number;
  lng?: number;
  /** Cities served (mobile services, or shops that also deliver/visit). */
  serviceCities?: string[];
  serviceAllLithuania?: boolean;
  phone?: string;
  website?: string;
  instagram?: string;
  facebook?: string;
  whatsapp?: string;
  /** Legacy "HH:mm-HH:mm", derived from openingHours when those are set. */
  hours?: string;
  openingHours?: OpeningHours;
  image: string;
  /** Up to 6 extra photos. */
  gallery?: string[];
  descriptionHtml: string | LocalizedString;
  country: string;
  city: string;
  /** Mosque whose manager added the business; managers only see their mosque's businesses. */
  ownerMosqueId?: mongoose.Types.ObjectId;
  /**
   * Owner consent. Only businesses created after consent was introduced have it: "pending"
   * and "withdrawn" keep them out of the app; a missing status (older data) stays visible.
   * No schema default on purpose, so CSV imports and seeds are not hidden.
   */
  consentStatus?: ConsentStatus;
  isActive: boolean;
  sortOrder?: number;
  createdAt: Date;
  updatedAt: Date;
}

const dayRangeSchema = new Schema({ open: { type: String, required: true }, close: { type: String, required: true } }, { _id: false });

const openingHoursSchema = new Schema(
  Object.fromEntries(weekdays.map((day) => [day, { type: dayRangeSchema, default: undefined }])),
  { _id: false }
);

const halalPlaceSchema = new Schema<HalalPlaceDocument>(
  {
    name: { type: String, required: true, trim: true },
    categoryIds: { type: [{ type: Schema.Types.ObjectId, ref: "BusinessCategory" }], default: [], index: true },
    category: { type: String, enum: legacyPlaceTypes, index: true },
    foodCategories: [{ type: String, trim: true }],
    averageMealCost: { type: Number, min: 0 },
    promoCode: { type: String, trim: true },
    discountPercent: { type: Number, min: 0, max: 100 },
    locationType: { type: String, enum: ["shop", "mobile"], default: "shop" },
    address: { type: String, trim: true },
    lat: Number,
    lng: Number,
    serviceCities: { type: [String], default: undefined },
    serviceAllLithuania: Boolean,
    phone: String,
    website: String,
    instagram: String,
    facebook: String,
    whatsapp: String,
    hours: String,
    openingHours: { type: openingHoursSchema, default: undefined },
    image: { type: String, required: true },
    gallery: { type: [String], default: undefined },
    descriptionHtml: { type: Schema.Types.Mixed, required: true },
    country: { type: String, required: true, trim: true, default: "Lithuania", index: true },
    city: { type: String, required: true, trim: true, index: true },
    ownerMosqueId: { type: Schema.Types.ObjectId, ref: "Mosque", index: true },
    consentStatus: { type: String, enum: ["pending", "signed", "withdrawn"], index: true },
    isActive: { type: Boolean, default: true, index: true },
    sortOrder: { type: Number, default: 0 }
  },
  { timestamps: true }
);

halalPlaceSchema.index({ foodCategories: 1 });
halalPlaceSchema.index({ serviceCities: 1 });

export const HalalPlace = mongoose.model<HalalPlaceDocument>("HalalPlace", halalPlaceSchema);
