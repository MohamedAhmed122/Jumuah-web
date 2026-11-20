import mongoose, { Schema } from "mongoose";
import type { LocalizedString } from "./Announcement.js";
import { weekdays } from "../utils/classSchedule.js";
import type { OpeningHours } from "../utils/business.js";

export const mosqueFacilities = ["parking", "sisters-area", "wudu", "wheelchair", "library", "kids-area", "funeral-services", "classes"] as const;
export const khutbahLanguages = ["ar", "lt", "en", "ru", "tr"] as const;

export interface MosqueDocument {
  name: string;
  city: string;
  address: string;
  phone?: string;
  hours?: string;
  image?: string;
  /** Older records hold one string; new ones hold { en, ru, lt }. */
  descriptionHtml?: string | LocalizedString;
  email?: string;
  website?: string;
  instagram?: string;
  facebook?: string;
  facilities?: Array<(typeof mosqueFacilities)[number]>;
  khutbahLanguages?: Array<(typeof khutbahLanguages)[number]>;
  donation?: { iban?: string; recipient?: string; paymentUrl?: string; note?: LocalizedString };
  /** Weekly opening hours; `hours` keeps the old one-line "HH:mm-HH:mm" derived from it. */
  openingHours?: OpeningHours;
  lat: number;
  lng: number;
  jumuahTimes?: {
    first?: string;
    second?: string;
  };
  iqamaOffsets?: {
    fajr?: number;
    dhuhr?: number;
    asr?: number;
    maghrib?: number;
    isha?: number;
  };
  iqamaTimes?: {
    fajr?: string;
    dhuhr?: string;
    asr?: string;
    maghrib?: string;
    isha?: string;
  };
  jummahSchedule?: {
    allFridays: boolean;
    startDate?: string;
    endDate?: string;
    times: string[];
    /** iqamaTimes[i] is the IQama for times[i]. */
    iqamaTimes?: string[];
  };
  /** IANA timezone; old records without it are served as Europe/Vilnius. */
  timezone?: string;
  isActive: boolean;
  sortOrder?: number;
  createdAt: Date;
  updatedAt: Date;
}

const iqamaOffsetsSchema = new Schema(
  {
    fajr: { type: Number, min: 0, max: 180 },
    dhuhr: { type: Number, min: 0, max: 180 },
    asr: { type: Number, min: 0, max: 180 },
    maghrib: { type: Number, min: 0, max: 180 },
    isha: { type: Number, min: 0, max: 180 }
  },
  { _id: false }
);

const iqamaTimesSchema = new Schema(
  {
    fajr: { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    dhuhr: { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    asr: { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    maghrib: { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    isha: { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/ }
  },
  { _id: false }
);

const jummahScheduleSchema = new Schema(
  {
    allFridays: { type: Boolean, required: true },
    startDate: String,
    endDate: String,
    times: {
      type: [String],
      required: true,
      validate: {
        validator: (times: string[]) => times.length >= 1 && times.length <= 3,
        message: "Jummah schedule requires one to three times"
      }
    },
    iqamaTimes: { type: [String], default: undefined }
  },
  { _id: false }
);

const dayRangeSchema = new Schema({ open: { type: String, required: true }, close: { type: String, required: true } }, { _id: false });
const openingHoursSchema = new Schema(
  Object.fromEntries(weekdays.map((day) => [day, { type: dayRangeSchema, default: undefined }])),
  { _id: false }
);
const localizedNoteSchema = new Schema({ en: String, ru: String, lt: String }, { _id: false });
const donationSchema = new Schema(
  { iban: String, recipient: String, paymentUrl: String, note: { type: localizedNoteSchema, default: undefined } },
  { _id: false }
);

const mosqueSchema = new Schema<MosqueDocument>(
  {
    name: { type: String, required: true, trim: true },
    city: { type: String, required: true, trim: true, index: true },
    address: { type: String, required: true, trim: true },
    phone: String,
    hours: String,
    image: String,
    descriptionHtml: Schema.Types.Mixed,
    email: String,
    website: String,
    instagram: String,
    facebook: String,
    facilities: { type: [{ type: String, enum: mosqueFacilities }], default: undefined },
    khutbahLanguages: { type: [{ type: String, enum: khutbahLanguages }], default: undefined },
    donation: { type: donationSchema, default: undefined },
    openingHours: { type: openingHoursSchema, default: undefined },
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    jumuahTimes: {
      first: String,
      second: String
    },
    iqamaOffsets: { type: iqamaOffsetsSchema, default: undefined },
    iqamaTimes: { type: iqamaTimesSchema, default: undefined },
    jummahSchedule: { type: jummahScheduleSchema, default: undefined },
    timezone: { type: String, default: "Europe/Vilnius" },
    isActive: { type: Boolean, default: true, index: true },
    sortOrder: { type: Number, default: 0 }
  },
  { timestamps: true }
);

export const Mosque = mongoose.model<MosqueDocument>("Mosque", mosqueSchema);
