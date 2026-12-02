import mongoose, { Schema } from "mongoose";
import { weekdays, type ClassSchedule, type ClassStatus } from "../utils/classSchedule.js";

export type LocalizedString = {
  en: string;
  ru: string;
  lt: string;
};

export type AnnouncementKind = "general" | "class";

export interface AnnouncementDocument {
  kind: AnnouncementKind;
  title: LocalizedString;
  image: string;
  descriptionHtml: LocalizedString;
  mosqueIds: mongoose.Types.ObjectId[];
  date: Date;
  eventDate?: Date;
  endDate?: Date;
  locationType: "mosque" | "outside";
  locationMosqueId?: mongoose.Types.ObjectId;
  outsideLocation?: {
    address: string;
    lat: number;
    lng: number;
  };
  status: "draft" | "published";
  sendPushOnPublish: boolean;
  hideAfterEndDate: boolean;
  deleteAfterEndDate: boolean;
  isPinned: boolean;
  pushSentAt?: Date;
  /** Short plain-text summary (≤300 chars), used by the TV and push instead of stripped HTML. */
  excerpt?: LocalizedString;
  /** TV pill label, ≤24 chars, e.g. "Education". */
  category?: LocalizedString;
  /** Up to 4 TV detail chips, ≤30 chars each, e.g. "Saturdays", "Classroom 2". */
  detailTags?: LocalizedString[];
  /** Lower sorts first after pinned items; missing sorts last. */
  displayOrder?: number;
  /** Visibility window for the public feed; either side may be open. */
  visibleFrom?: Date;
  visibleUntil?: Date;
  /** "HH:mm" morning reminder on the day (class days, or the eventDate day for general). */
  reminderTime?: string;
  /** Local date ("YYYY-MM-DD") of the last reminder sent; internal, never public. */
  lastReminderKey?: string;
  classSchedule?: ClassSchedule;
  classStatus: ClassStatus;
  /** "YYYY-MM-DD": a paused class is back on this date. Empty = until further notice. */
  pausedUntil?: string;
  cancelledDates: Array<{ date: string; cancelledAt: Date }>;
  createdAt: Date;
  updatedAt: Date;
}

const localizedStringSchema = new Schema<LocalizedString>(
  {
    en: { type: String, default: "" },
    ru: { type: String, default: "" },
    lt: { type: String, default: "" }
  },
  { _id: false }
);

const outsideLocationSchema = new Schema(
  {
    address: { type: String, required: true, trim: true },
    lat: { type: Number, required: true },
    lng: { type: Number, required: true }
  },
  { _id: false }
);

const classScheduleSchema = new Schema<ClassSchedule>(
  {
    days: [{ type: String, enum: weekdays, required: true }],
    startTime: { type: String, required: true },
    endTime: String,
    startDate: { type: String, required: true },
    endDate: String
  },
  { _id: false }
);

const cancelledDateSchema = new Schema(
  {
    date: { type: String, required: true },
    cancelledAt: { type: Date, default: Date.now }
  },
  { _id: false }
);

const announcementSchema = new Schema<AnnouncementDocument>(
  {
    kind: { type: String, enum: ["general", "class"], default: "general", index: true },
    title: { type: localizedStringSchema, required: true },
    image: { type: String, required: true },
    descriptionHtml: { type: localizedStringSchema, required: true },
    mosqueIds: [{ type: Schema.Types.ObjectId, ref: "Mosque", required: true }],
    date: { type: Date, required: true, default: Date.now },
    eventDate: Date,
    endDate: Date,
    locationType: { type: String, enum: ["mosque", "outside"], required: true },
    locationMosqueId: { type: Schema.Types.ObjectId, ref: "Mosque" },
    outsideLocation: { type: outsideLocationSchema, default: undefined },
    status: { type: String, enum: ["draft", "published"], default: "draft", index: true },
    sendPushOnPublish: { type: Boolean, default: false },
    hideAfterEndDate: { type: Boolean, default: false },
    deleteAfterEndDate: { type: Boolean, default: false },
    isPinned: { type: Boolean, default: false, index: true },
    pushSentAt: Date,
    excerpt: { type: localizedStringSchema, default: undefined },
    category: { type: localizedStringSchema, default: undefined },
    detailTags: { type: [localizedStringSchema], default: undefined },
    displayOrder: Number,
    visibleFrom: Date,
    visibleUntil: Date,
    reminderTime: String,
    lastReminderKey: String,
    classSchedule: { type: classScheduleSchema, default: undefined },
    classStatus: { type: String, enum: ["active", "paused", "ended"], default: "active" },
    pausedUntil: String,
    cancelledDates: { type: [cancelledDateSchema], default: [] }
  },
  { timestamps: true }
);

announcementSchema.index({ mosqueIds: 1, status: 1, isPinned: -1, createdAt: -1 });
announcementSchema.index({ status: 1, reminderTime: 1 });
announcementSchema.index({ deleteAfterEndDate: 1, endDate: 1 });
announcementSchema.index({ "title.en": 1 });
announcementSchema.index({ "title.ru": 1 });
announcementSchema.index({ "title.lt": 1 });

export const Announcement = mongoose.model<AnnouncementDocument>("Announcement", announcementSchema);
