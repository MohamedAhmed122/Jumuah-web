import { Router } from "express";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { z } from "zod";
import { AdminUser } from "../models/AdminUser.js";
import { Announcement } from "../models/Announcement.js";
import { Event } from "../models/Event.js";
import { EventAttendance } from "../models/EventAttendance.js";
import { HalalPlace } from "../models/HalalPlace.js";
import { Mosque } from "../models/Mosque.js";
import { MosquePrayerTime } from "../models/MosquePrayerTime.js";
import { Notification } from "../models/Notification.js";
import { PushRegistration } from "../models/PushRegistration.js";
import { QuizQuestion } from "../models/QuizQuestion.js";
import { requireAdmin, signAdminToken, type AdminRequest } from "../middleware/auth.js";
import { upload, uploadUrl } from "../services/uploads.js";
import { sendAnnouncementPush, sendNotificationPush } from "../services/push.js";
import { removeExpiredAnnouncements } from "../services/announcementMaintenance.js";
import { asyncHandler, HttpError } from "../utils/http.js";
import { dateOnlySchema, hhmmSchema, langSchema, objectIdSchema, prayerTimesSchema } from "../utils/validation.js";
import { toJson, toJsonList } from "../utils/serialize.js";

export const adminRouter = Router();

const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().optional(),
  lang: langSchema.optional(),
  category: z.string().optional(),
  foodCategory: z.string().optional(),
  country: z.string().optional(),
  city: z.string().optional(),
  status: z.string().optional(),
  mosqueId: objectIdSchema.optional(),
  from: dateOnlySchema.optional(),
  to: dateOnlySchema.optional()
});

const mosqueSchema = z.object({
  name: z.string().min(1),
  city: z.string().trim().min(1),
  address: z.string().min(1),
  phone: z.string().optional().or(z.literal("")),
  hours: z.string().optional().or(z.literal("")),
  image: z.string().optional().or(z.literal("")),
  descriptionHtml: z.string().optional().or(z.literal("")),
  lat: z.coerce.number(),
  lng: z.coerce.number(),
  jumuahTimes: z.object({ first: z.string().optional().or(z.literal("")), second: z.string().optional().or(z.literal("")) }).optional(),
  isActive: z.boolean().default(true),
  sortOrder: z.coerce.number().optional()
});

const prayerTimeSchema = z.object({
  mosqueId: objectIdSchema,
  date: dateOnlySchema,
  times: prayerTimesSchema
});

const prayerKeys = ["fajr", "dhuhr", "asr", "maghrib", "isha"] as const;
const optionalIqamaOffsetSchema = z.preprocess(
  (value) => value === "" || value == null ? undefined : value,
  z.coerce.number().int().min(0).max(180).optional()
);
const optionalIqamaTimeSchema = z.string().trim().optional().or(z.literal("")).refine(
  (value) => !value || /^([01]\d|2[0-3]):[0-5]\d$/.test(value),
  "Expected HH:mm"
);
const legacyIqamaOffsetsSchema = z.object({
  fajr: z.coerce.number().int().min(0).max(180),
  dhuhr: z.coerce.number().int().min(0).max(180),
  asr: z.coerce.number().int().min(0).max(180),
  maghrib: z.coerce.number().int().min(0).max(180),
  isha: z.coerce.number().int().min(0).max(180)
});
const iqamaOffsetsSchema = z.object({
  fajr: optionalIqamaOffsetSchema,
  dhuhr: optionalIqamaOffsetSchema,
  asr: optionalIqamaOffsetSchema,
  maghrib: optionalIqamaOffsetSchema,
  isha: optionalIqamaOffsetSchema
}).default({});
const iqamaTimesSchema = z.object({
  fajr: optionalIqamaTimeSchema,
  dhuhr: optionalIqamaTimeSchema,
  asr: optionalIqamaTimeSchema,
  maghrib: optionalIqamaTimeSchema,
  isha: optionalIqamaTimeSchema
}).default({});
const iqamaSettingsSchema = z.union([
  legacyIqamaOffsetsSchema.transform((iqamaOffsets) => ({ iqamaOffsets, iqamaTimes: {} })),
  z.object({
    iqamaOffsets: iqamaOffsetsSchema,
    iqamaTimes: iqamaTimesSchema
  }).superRefine((settings, context) => {
    for (const key of prayerKeys) {
      const hasOffset = settings.iqamaOffsets[key] != null;
      const hasTime = Boolean(settings.iqamaTimes[key]);
      if (!hasOffset && !hasTime) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Enter minutes after Athan or an exact IQama time",
          path: ["iqamaOffsets", key]
        });
      }
      if (hasOffset && hasTime) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Use either minutes after Athan or an exact IQama time, not both",
          path: ["iqamaTimes", key]
        });
      }
    }
  }).transform((settings) => ({
    iqamaOffsets: Object.fromEntries(
      prayerKeys
        .filter((key) => settings.iqamaOffsets[key] != null)
        .map((key) => [key, settings.iqamaOffsets[key]])
    ),
    iqamaTimes: Object.fromEntries(
      prayerKeys
        .filter((key) => settings.iqamaTimes[key])
        .map((key) => [key, settings.iqamaTimes[key]])
    )
  }))
]);

const jummahScheduleSchema = z.object({
  allFridays: z.boolean(),
  startDate: dateOnlySchema.optional().or(z.literal("")),
  endDate: dateOnlySchema.optional().or(z.literal("")),
  times: z.array(hhmmSchema).min(1).max(3)
}).superRefine((schedule, context) => {
  if (!schedule.allFridays && (!schedule.startDate || !schedule.endDate)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Start and end dates are required", path: ["startDate"] });
  }
  if (!schedule.allFridays && schedule.startDate && schedule.endDate && schedule.startDate > schedule.endDate) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Start date must be before end date", path: ["endDate"] });
  }
});

const localizedStringSchema = z.object({
  en: z.string().min(1),
  ru: z.string().min(1)
});

const trilingualStringSchema = z.object({
  en: z.string().min(1),
  ru: z.string().min(1),
  lt: z.string().min(1)
});

const notificationScreenSchema = z.enum(["main", "community", "settings", "notifications"]);
const notificationWeekdaySchema = z.enum(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]);
const notificationSchema = z.object({
  title: trilingualStringSchema,
  description: trilingualStringSchema,
  mosqueIds: z.array(objectIdSchema).min(1),
  screen: notificationScreenSchema.optional().or(z.literal("")),
  startsAt: z.coerce.date().optional().nullable(),
  endsAt: z.coerce.date().optional().nullable(),
  isDismissLocked: z.boolean().default(false),
  repeatEnabled: z.boolean().default(false),
  repeatDays: z.array(notificationWeekdaySchema).default([]),
  repeatTime: hhmmSchema.optional().or(z.literal("")),
  timezone: z.string().default("Europe/Vilnius"),
  isActive: z.boolean().default(true)
}).superRefine((notification, context) => {
  if (Boolean(notification.startsAt) !== Boolean(notification.endsAt)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Notification period requires both start and end", path: ["endsAt"] });
  }
  if (notification.startsAt && notification.endsAt && notification.endsAt <= notification.startsAt) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "End must be after start", path: ["endsAt"] });
  }
  if (notification.isDismissLocked && (!notification.screen || !notification.startsAt || !notification.endsAt)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Locked messages require a screen and notification period", path: ["isDismissLocked"] });
  }
  if (notification.repeatEnabled && (!notification.startsAt || !notification.endsAt || !notification.repeatTime || notification.repeatDays.length === 0)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Repeating notifications require a period, time and weekday", path: ["repeatEnabled"] });
  }
});

function notificationData(body: z.infer<typeof notificationSchema>) {
  return {
    ...body,
    screen: body.screen || undefined,
    startsAt: body.startsAt || undefined,
    endsAt: body.endsAt || undefined,
    repeatDays: body.repeatEnabled ? body.repeatDays : [],
    repeatTime: body.repeatEnabled ? body.repeatTime : undefined,
    timezone: "Europe/Vilnius"
  };
}

async function recordNotificationDelivery(notification: InstanceType<typeof Notification>) {
  const recipients = await sendNotificationPush(notification);
  const sentAt = new Date();
  notification.firstSentAt ??= sentAt;
  notification.lastSentAt = sentAt;
  notification.sendCount += 1;
  await notification.save();
  return recipients;
}

const halalPlaceSchema = z.object({
  name: z.string().min(1),
  category: z.enum(["restaurant", "grocery", "fast_food", "supermarket_halal"]),
  foodCategories: z.array(z.string().trim().min(1).max(60)).max(20).optional().default([]),
  averageMealCost: z.preprocess((value) => value === "" || value == null ? undefined : value, z.coerce.number().min(0).max(10000).optional()),
  promoCode: z.string().trim().max(80).optional().or(z.literal("")),
  discountPercent: z.preprocess((value) => value === "" || value == null ? undefined : value, z.coerce.number().min(0).max(100).optional()),
  address: z.string().min(1),
  phone: z.string().optional().or(z.literal("")),
  hours: z.string().optional().or(z.literal("")),
  image: z.string().min(1),
  descriptionHtml: trilingualStringSchema,
  lat: z.coerce.number(),
  lng: z.coerce.number(),
  country: z.string().trim().min(1).default("Lithuania"),
  city: z.string().trim().min(1),
  isActive: z.boolean().default(true),
  sortOrder: z.coerce.number().optional()
}).transform((place) => ({
  ...place,
  foodCategories: place.category === "restaurant"
    ? [...new Map(place.foodCategories.map((category) => [category.toLocaleLowerCase(), category])).values()]
    : [],
  averageMealCost: place.category === "restaurant" ? place.averageMealCost : undefined,
  promoCode: place.promoCode || undefined
}));

const localizedOptionsSchema = z.object({
  en: z.array(z.string().min(1)).length(4),
  ru: z.array(z.string().min(1)).length(4)
});

const announcementSchema = z.object({
  title: trilingualStringSchema,
  image: z.string().min(1),
  descriptionHtml: trilingualStringSchema,
  mosqueIds: z.array(objectIdSchema).min(1),
  date: z.coerce.date(),
  eventDate: z.coerce.date().optional().nullable(),
  endDate: z.coerce.date().optional().nullable(),
  locationType: z.enum(["mosque", "outside"]),
  locationMosqueId: objectIdSchema.optional().or(z.literal("")),
  outsideLocation: z.object({
    address: z.string().min(1),
    lat: z.coerce.number(),
    lng: z.coerce.number()
  }).optional().nullable(),
  status: z.enum(["draft", "published"]).default("draft"),
  sendPushOnPublish: z.boolean().default(false),
  hideAfterEndDate: z.boolean().default(false),
  deleteAfterEndDate: z.boolean().default(false),
  isPinned: z.boolean().default(false)
}).superRefine((announcement, context) => {
  if (announcement.locationType === "mosque" && !announcement.locationMosqueId) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Select the event mosque", path: ["locationMosqueId"] });
  }
  if (announcement.locationType === "outside" && !announcement.outsideLocation) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Select an outside location", path: ["outsideLocation"] });
  }
  if ((announcement.hideAfterEndDate || announcement.deleteAfterEndDate) && !announcement.endDate) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "End date is required for expiry", path: ["endDate"] });
  }
  if (announcement.eventDate && announcement.endDate && announcement.endDate < announcement.eventDate) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "End date must be after the event date", path: ["endDate"] });
  }
});

function announcementData(body: z.infer<typeof announcementSchema>) {
  return {
    ...body,
    eventDate: body.eventDate || undefined,
    endDate: body.endDate || undefined,
    locationMosqueId: body.locationType === "mosque" ? body.locationMosqueId : undefined,
    outsideLocation: body.locationType === "outside" ? body.outsideLocation : undefined,
    hideAfterEndDate: body.deleteAfterEndDate ? false : body.hideAfterEndDate
  };
}

const eventSchema = z.object({
  title: trilingualStringSchema,
  image: z.string().min(1),
  descriptionHtml: trilingualStringSchema,
  mosqueIds: z.array(objectIdSchema).min(1),
  eventDate: z.coerce.date(),
  endDate: z.coerce.date().optional().nullable(),
  locationType: z.enum(["mosque", "outside"]),
  locationMosqueId: objectIdSchema.optional().or(z.literal("")),
  outsideLocation: z.object({
    address: z.string().min(1),
    lat: z.coerce.number(),
    lng: z.coerce.number()
  }).optional().nullable(),
  status: z.enum(["draft", "published", "cancelled"]).default("draft"),
  registrationEnabled: z.boolean().default(true),
  capacity: z.preprocess((value) => value === "" || value == null ? undefined : value, z.coerce.number().int().min(1).optional()),
  isPinned: z.boolean().default(false)
}).superRefine((event, context) => {
  if (event.locationType === "mosque" && !event.locationMosqueId) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Select the event mosque", path: ["locationMosqueId"] });
  }
  if (event.locationType === "outside" && !event.outsideLocation) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Select an outside location", path: ["outsideLocation"] });
  }
  if (event.endDate && event.endDate < event.eventDate) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "End date must be after the event date", path: ["endDate"] });
  }
});

function eventData(body: z.infer<typeof eventSchema>) {
  return {
    ...body,
    endDate: body.endDate || undefined,
    locationMosqueId: body.locationType === "mosque" ? body.locationMosqueId : undefined,
    outsideLocation: body.locationType === "outside" ? body.outsideLocation : undefined,
    capacity: body.capacity || undefined
  };
}

const quizSchema = z.object({
  question: localizedStringSchema,
  options: localizedOptionsSchema,
  correctIndex: z.coerce.number().int().min(0).max(3),
  explanation: localizedStringSchema,
  category: z.enum(["aqeedah", "fiqh", "seerah", "quran", "hadith"]),
  isActive: z.boolean().default(true)
});

const individualImportTypeSchema = z.enum([
  "mosques", "prayer-times", "iqama-times", "jummah-times", "announcements", "events", "notifications", "halal-places", "quiz-questions"
]);
const importTypeSchema = z.union([individualImportTypeSchema, z.literal("all")]);
const importRowSchema = z.record(z.string(), z.unknown());

function importText(row: Record<string, unknown>, key: string) {
  const value = row[key];
  return value == null ? "" : String(value).trim();
}

function importOptionalNumber(row: Record<string, unknown>, key: string) {
  const value = importText(row, key);
  return value === "" ? undefined : Number(value);
}

function importBoolean(row: Record<string, unknown>, key: string, fallback: boolean) {
  const value = importText(row, key).toLowerCase();
  if (!value) return fallback;
  if (["true", "1", "yes", "y"].includes(value)) return true;
  if (["false", "0", "no", "n"].includes(value)) return false;
  return row[key];
}

function importList(row: Record<string, unknown>, key: string) {
  return importText(row, key).split("|").map((value) => value.trim()).filter(Boolean);
}

function importCity(row: Record<string, unknown>) {
  const city = importText(row, "city");
  if (city) return city;
  const address = importText(row, "address").toLocaleLowerCase();
  const knownCities = ["Vilnius", "Kaunas", "Klaipėda", "Šiauliai", "Panevėžys", "Alytus", "Marijampolė"];
  return knownCities.find((name) => address.includes(name.toLocaleLowerCase())) ?? "Unknown";
}

function importRequiredMosque(
  row: Record<string, unknown>,
  key: string,
  mosquesByName: Map<string, string>
) {
  const name = importText(row, key);
  const id = mosquesByName.get(name.toLocaleLowerCase());
  if (!id) throw new Error(`${key}: Mosque "${name}" was not found`);
  return id;
}

function importMosqueIds(row: Record<string, unknown>, mosquesByName: Map<string, string>) {
  const names = importList(row, "mosqueNames");
  if (!names.length) throw new Error("mosqueNames: Enter at least one mosque name");
  return names.map((name) => {
    const id = mosquesByName.get(name.toLocaleLowerCase());
    if (!id) throw new Error(`mosqueNames: Mosque "${name}" was not found`);
    return id;
  });
}

function parseImportRow(
  type: z.infer<typeof individualImportTypeSchema>,
  row: Record<string, unknown>,
  mosquesByName: Map<string, string>
) {
  if (type === "mosques") {
    return mosqueSchema.parse({
      name: importText(row, "name"),
      city: importCity(row),
      address: importText(row, "address"),
      phone: importText(row, "phone"),
      hours: importText(row, "hours"),
      image: importText(row, "image"),
      descriptionHtml: importText(row, "descriptionHtml"),
      lat: importText(row, "lat"),
      lng: importText(row, "lng"),
      sortOrder: importOptionalNumber(row, "sortOrder"),
      isActive: importBoolean(row, "isActive", true)
    });
  }
  if (type === "halal-places") {
    return halalPlaceSchema.parse({
      name: importText(row, "name"),
      category: importText(row, "category"),
      foodCategories: importList(row, "foodCategories"),
      averageMealCost: importOptionalNumber(row, "averageMealCost"),
      promoCode: importText(row, "promoCode"),
      discountPercent: importOptionalNumber(row, "discountPercent"),
      address: importText(row, "address"),
      phone: importText(row, "phone"),
      hours: importText(row, "hours"),
      image: importText(row, "image"),
      descriptionHtml: {
        en: importText(row, "descriptionHtml_en"),
        ru: importText(row, "descriptionHtml_ru"),
        lt: importText(row, "descriptionHtml_lt")
      },
      lat: importText(row, "lat"),
      lng: importText(row, "lng"),
      country: importText(row, "country") || "Lithuania",
      city: importText(row, "city"),
      sortOrder: importOptionalNumber(row, "sortOrder"),
      isActive: importBoolean(row, "isActive", true)
    });
  }
  if (type === "iqama-times") {
    const mosqueId = importRequiredMosque(row, "mosqueName", mosquesByName);
    const settings = iqamaSettingsSchema.parse({
      iqamaOffsets: Object.fromEntries(prayerKeys.map((key) => [key, importText(row, `${key}Offset`)])),
      iqamaTimes: Object.fromEntries(prayerKeys.map((key) => [key, importText(row, `${key}Time`)]))
    });
    return { mosqueId, ...settings };
  }
  if (type === "prayer-times") {
    return prayerTimeSchema.parse({
      mosqueId: importRequiredMosque(row, "mosqueName", mosquesByName),
      date: importText(row, "date"),
      times: Object.fromEntries(prayerKeys.map((key) => [key, importText(row, key)]))
    });
  }
  if (type === "jummah-times") {
    return {
      mosqueId: importRequiredMosque(row, "mosqueName", mosquesByName),
      jummahSchedule: jummahScheduleSchema.parse({
        allFridays: importBoolean(row, "allFridays", true),
        startDate: importText(row, "startDate"),
        endDate: importText(row, "endDate"),
        times: importList(row, "times")
      })
    };
  }
  if (type === "announcements" || type === "events") {
    const locationType = importText(row, "locationType");
    const common = {
      title: { en: importText(row, "title_en"), ru: importText(row, "title_ru"), lt: importText(row, "title_lt") },
      image: importText(row, "image"),
      descriptionHtml: {
        en: importText(row, "descriptionHtml_en"),
        ru: importText(row, "descriptionHtml_ru"),
        lt: importText(row, "descriptionHtml_lt")
      },
      mosqueIds: importMosqueIds(row, mosquesByName),
      endDate: importText(row, "endDate") || undefined,
      locationType,
      locationMosqueId: locationType === "mosque"
        ? importRequiredMosque(row, "locationMosqueName", mosquesByName)
        : undefined,
      outsideLocation: locationType === "outside" ? {
        address: importText(row, "outsideAddress"),
        lat: importText(row, "outsideLat"),
        lng: importText(row, "outsideLng")
      } : undefined,
      status: importText(row, "status"),
      isPinned: importBoolean(row, "isPinned", false)
    };
    if (type === "announcements") {
      return announcementData(announcementSchema.parse({
        ...common,
        date: importText(row, "date"),
        eventDate: importText(row, "eventDate") || undefined,
        sendPushOnPublish: importBoolean(row, "sendPushOnPublish", false),
        hideAfterEndDate: importBoolean(row, "hideAfterEndDate", false),
        deleteAfterEndDate: importBoolean(row, "deleteAfterEndDate", false)
      }));
    }
    return eventData(eventSchema.parse({
      ...common,
      eventDate: importText(row, "eventDate"),
      registrationEnabled: importBoolean(row, "registrationEnabled", true),
      capacity: importOptionalNumber(row, "capacity")
    }));
  }
  if (type === "notifications") {
    return notificationData(notificationSchema.parse({
      title: { en: importText(row, "title_en"), ru: importText(row, "title_ru"), lt: importText(row, "title_lt") },
      description: { en: importText(row, "description_en"), ru: importText(row, "description_ru"), lt: importText(row, "description_lt") },
      mosqueIds: importMosqueIds(row, mosquesByName),
      screen: importText(row, "screen"),
      startsAt: importText(row, "startsAt") || undefined,
      endsAt: importText(row, "endsAt") || undefined,
      isDismissLocked: importBoolean(row, "isDismissLocked", false),
      repeatEnabled: importBoolean(row, "repeatEnabled", false),
      repeatDays: importList(row, "repeatDays").map((day) => day.toLowerCase()),
      repeatTime: importText(row, "repeatTime"),
      isActive: importBoolean(row, "isActive", true)
    }));
  }
  return quizSchema.parse({
    question: { en: importText(row, "question_en"), ru: importText(row, "question_ru") },
    options: {
      en: [1, 2, 3, 4].map((index) => importText(row, `option${index}_en`)),
      ru: [1, 2, 3, 4].map((index) => importText(row, `option${index}_ru`))
    },
    correctIndex: importText(row, "correctIndex"),
    explanation: { en: importText(row, "explanation_en"), ru: importText(row, "explanation_ru") },
    category: importText(row, "category"),
    isActive: importBoolean(row, "isActive", true)
  });
}

async function paged(model: any, filter: Record<string, unknown>, req: AdminRequest, sort: Record<string, 1 | -1> = { createdAt: -1 }, omit: string[] = []) {
  const query = pageQuery.parse(req.query);
  const skip = (query.page - 1) * query.pageSize;
  const [items, total] = await Promise.all([
    model.find(filter).sort(sort).skip(skip).limit(query.pageSize),
    model.countDocuments(filter)
  ]);
  return { items: toJsonList(items, omit), total, page: query.page, pageSize: query.pageSize };
}

function textSearch(search?: string, fields: string[] = ["name"]) {
  return search ? { $or: fields.map((field) => ({ [field]: new RegExp(search, "i") })) } : {};
}

async function ensureAnotherActiveAdmin(targetId: string, actorId?: string) {
  if (targetId !== actorId) return;
  const count = await AdminUser.countDocuments({ isActive: true, role: "admin", _id: { $ne: targetId } });
  if (count === 0) throw new HttpError(400, "Another active admin must exist before changing your own account");
}

adminRouter.post("/auth/login", asyncHandler(async (req, res) => {
  const body = z.object({ email: z.string().email(), password: z.string().min(1) }).parse(req.body);
  const user = await AdminUser.findOne({ email: body.email.toLowerCase(), isActive: true });
  if (!user || !(await bcrypt.compare(body.password, user.passwordHash))) throw new HttpError(401, "Invalid email or password");
  user.lastLoginAt = new Date();
  await user.save();
  res.json({ token: signAdminToken({ id: String(user._id), role: user.role }), user: toJson(user, ["passwordHash", "createdBy", "isActive", "lastLoginAt", "createdAt", "updatedAt"]) });
}));

adminRouter.use(requireAdmin);

adminRouter.get("/dashboard", asyncHandler(async (_req, res) => {
  const [mosques, halalPlaces, announcements, events, quizQuestions, pushDevices, adminUsers] = await Promise.all([
    Mosque.countDocuments({ isActive: true }),
    HalalPlace.countDocuments({ isActive: true }),
    Announcement.countDocuments({ status: "published" }),
    Event.countDocuments({ status: "published" }),
    QuizQuestion.countDocuments({ isActive: true }),
    PushRegistration.countDocuments({ isActive: true }),
    AdminUser.countDocuments({ isActive: true })
  ]);
  res.json({ mosques, halalPlaces, announcements, events, quizQuestions, pushDevices, adminUsers });
}));

adminRouter.post("/uploads", upload.single("file"), (req, res) => {
  if (!req.file) return res.status(400).json({ message: "File is required" });
  res.json({ url: uploadUrl(req.file.filename) });
});

adminRouter.get("/users", asyncHandler(async (req, res) => {
  const query = pageQuery.parse(req.query);
  res.json(await paged(AdminUser, textSearch(query.search, ["email"]), req as AdminRequest, { createdAt: -1 }, ["passwordHash"]));
}));

adminRouter.post("/users", asyncHandler(async (req: AdminRequest, res) => {
  const body = z.object({
    email: z.string().email(),
    password: z.string().min(8),
    role: z.literal("admin").default("admin"),
    isActive: z.boolean().default(true)
  }).parse(req.body);
  const passwordHash = await bcrypt.hash(body.password, 12);
  const user = await AdminUser.create({ email: body.email.toLowerCase(), passwordHash, role: "admin", isActive: body.isActive, createdBy: req.admin?.id });
  res.status(201).json(toJson(user, ["passwordHash"]));
}));

adminRouter.get("/users/:id", asyncHandler(async (req, res) => {
  const { id } = z.object({ id: objectIdSchema }).parse(req.params);
  const user = await AdminUser.findById(id);
  if (!user) throw new HttpError(404, "Admin user not found");
  res.json(toJson(user, ["passwordHash"]));
}));

adminRouter.put("/users/:id", asyncHandler(async (req: AdminRequest, res) => {
  const { id } = z.object({ id: objectIdSchema }).parse(req.params);
  const body = z.object({
    email: z.string().email().optional(),
    password: z.string().min(8).optional().or(z.literal("")),
    role: z.literal("admin").optional(),
    isActive: z.boolean().optional()
  }).parse(req.body);
  if (body.isActive === false) await ensureAnotherActiveAdmin(id, req.admin?.id);
  const update: Record<string, unknown> = { ...body, email: body.email?.toLowerCase() };
  delete update.password;
  if (body.password) update.passwordHash = await bcrypt.hash(body.password, 12);
  const user = await AdminUser.findByIdAndUpdate(id, update, { new: true, runValidators: true });
  if (!user) throw new HttpError(404, "Admin user not found");
  res.json(toJson(user, ["passwordHash"]));
}));

adminRouter.delete("/users/:id", asyncHandler(async (req: AdminRequest, res) => {
  const { id } = z.object({ id: objectIdSchema }).parse(req.params);
  await ensureAnotherActiveAdmin(id, req.admin?.id);
  const user = await AdminUser.findByIdAndUpdate(id, { isActive: false }, { new: true });
  if (!user) throw new HttpError(404, "Admin user not found");
  res.json(toJson(user, ["passwordHash"]));
}));

function crudRoutes(path: string, model: any, schema: z.ZodTypeAny, searchFields: string[], sort: Record<string, 1 | -1> = { createdAt: -1 }) {
  adminRouter.get(path, asyncHandler(async (req, res) => {
    const query = pageQuery.parse(req.query);
    const filter: Record<string, unknown> = { ...textSearch(query.search, searchFields) };
    if (query.category) filter.category = query.category;
    if (query.foodCategory) filter.foodCategories = query.foodCategory;
    if (query.country) filter.country = query.country;
    if (query.city) filter.city = query.city;
    if (query.status) filter.status = query.status;
    if (query.mosqueId) filter.mosqueId = query.mosqueId;
    if (query.from || query.to) filter.date = { ...(query.from ? { $gte: query.from } : {}), ...(query.to ? { $lte: query.to } : {}) };
    res.json(await paged(model, filter, req as AdminRequest, sort));
  }));

  adminRouter.post(path, asyncHandler(async (req, res) => {
    const item = await model.create(schema.parse(req.body));
    if (model === Announcement && item.status === "published" && item.sendPushOnPublish) {
      await sendAnnouncementPush(item);
      item.pushSentAt = new Date();
      await item.save();
    }
    res.status(201).json(toJson(item));
  }));

  adminRouter.get(`${path}/:id`, asyncHandler(async (req, res) => {
    const { id } = z.object({ id: objectIdSchema }).parse(req.params);
    const item = await model.findById(id);
    if (!item) throw new HttpError(404, "Item not found");
    res.json(toJson(item));
  }));

  adminRouter.put(`${path}/:id`, asyncHandler(async (req, res) => {
    const { id } = z.object({ id: objectIdSchema }).parse(req.params);
    const previous = model === Announcement ? await model.findById(id) : null;
    const item = await model.findByIdAndUpdate(id, schema.parse(req.body), { new: true, runValidators: true });
    if (!item) throw new HttpError(404, "Item not found");
    if (model === Announcement && previous?.status !== "published" && item.status === "published" && item.sendPushOnPublish && !item.pushSentAt) {
      await sendAnnouncementPush(item);
      item.pushSentAt = new Date();
      await item.save();
    }
    res.json(toJson(item));
  }));

  adminRouter.delete(`${path}/:id`, asyncHandler(async (req, res) => {
    const { id } = z.object({ id: objectIdSchema }).parse(req.params);
    const inactiveField = [Mosque, HalalPlace, QuizQuestion].includes(model) ? "isActive" : null;
    const item = inactiveField ? await model.findByIdAndUpdate(id, { [inactiveField]: false }, { new: true }) : await model.findByIdAndDelete(id);
    if (!item) throw new HttpError(404, "Item not found");
    res.json(toJson(item));
  }));
}

crudRoutes("/mosques", Mosque, mosqueSchema, ["name", "address"], { sortOrder: 1, name: 1 });
crudRoutes("/mosque-prayer-times", MosquePrayerTime, prayerTimeSchema, ["date"], { date: 1 });
crudRoutes("/halal-places", HalalPlace, halalPlaceSchema, ["name", "address", "city", "descriptionHtml.en", "descriptionHtml.ru", "descriptionHtml.lt"], { sortOrder: 1, name: 1 });
crudRoutes("/quiz-questions", QuizQuestion, quizSchema, ["question.en", "question.ru", "explanation.en", "explanation.ru"], { createdAt: -1 });

adminRouter.get("/announcements", asyncHandler(async (req, res) => {
  await removeExpiredAnnouncements();
  const query = pageQuery.parse(req.query);
  const filter: Record<string, unknown> = { ...textSearch(query.search, ["title.en", "title.ru", "title.lt"]) };
  if (query.status) filter.status = query.status;
  if (query.mosqueId) filter.mosqueIds = query.mosqueId;
  res.json(await paged(Announcement, filter, req as AdminRequest, { isPinned: -1, createdAt: -1 }));
}));

adminRouter.post("/announcements", asyncHandler(async (req, res) => {
  const item = await Announcement.create(announcementData(announcementSchema.parse(req.body)));
  if (item.status === "published" && item.sendPushOnPublish) {
    await sendAnnouncementPush(item);
    item.pushSentAt = new Date();
    await item.save();
  }
  res.status(201).json(toJson(item));
}));

adminRouter.put("/announcements/:id", asyncHandler(async (req, res) => {
  const { id } = z.object({ id: objectIdSchema }).parse(req.params);
  const previous = await Announcement.findById(id);
  if (!previous) throw new HttpError(404, "Announcement not found");
  const item = await Announcement.findByIdAndUpdate(
    id,
    announcementData(announcementSchema.parse(req.body)),
    { new: true, runValidators: true }
  );
  if (!item) throw new HttpError(404, "Announcement not found");
  if (item.status === "published" && item.sendPushOnPublish && !item.pushSentAt) {
    await sendAnnouncementPush(item);
    item.pushSentAt = new Date();
    await item.save();
  }
  res.json(toJson(item));
}));

adminRouter.delete("/announcements/:id", asyncHandler(async (req, res) => {
  const { id } = z.object({ id: objectIdSchema }).parse(req.params);
  const item = await Announcement.findByIdAndDelete(id);
  if (!item) throw new HttpError(404, "Announcement not found");
  res.json(toJson(item));
}));

async function eventWithAttendeeCount(event: unknown) {
  const item = toJson(event) as Record<string, unknown>;
  const attendeeCount = await EventAttendance.countDocuments({ eventId: item.id, isActive: true });
  return { ...item, attendeeCount };
}

adminRouter.get("/events", asyncHandler(async (req, res) => {
  const query = pageQuery.parse(req.query);
  const filter: Record<string, unknown> = { ...textSearch(query.search, ["title.en", "title.ru", "title.lt"]) };
  if (query.status) filter.status = query.status;
  if (query.mosqueId) filter.mosqueIds = query.mosqueId;
  const skip = (query.page - 1) * query.pageSize;
  const [items, total] = await Promise.all([
    Event.find(filter).sort({ isPinned: -1, eventDate: 1, createdAt: -1 }).skip(skip).limit(query.pageSize),
    Event.countDocuments(filter)
  ]);
  res.json({ items: await Promise.all(items.map(eventWithAttendeeCount)), total, page: query.page, pageSize: query.pageSize });
}));

adminRouter.post("/events", asyncHandler(async (req, res) => {
  const item = await Event.create(eventData(eventSchema.parse(req.body)));
  res.status(201).json(await eventWithAttendeeCount(item));
}));

adminRouter.get("/events/:id", asyncHandler(async (req, res) => {
  const { id } = z.object({ id: objectIdSchema }).parse(req.params);
  const item = await Event.findById(id);
  if (!item) throw new HttpError(404, "Event not found");
  res.json(await eventWithAttendeeCount(item));
}));

adminRouter.put("/events/:id", asyncHandler(async (req, res) => {
  const { id } = z.object({ id: objectIdSchema }).parse(req.params);
  const item = await Event.findByIdAndUpdate(
    id,
    eventData(eventSchema.parse(req.body)),
    { new: true, runValidators: true }
  );
  if (!item) throw new HttpError(404, "Event not found");
  res.json(await eventWithAttendeeCount(item));
}));

adminRouter.delete("/events/:id", asyncHandler(async (req, res) => {
  const { id } = z.object({ id: objectIdSchema }).parse(req.params);
  const item = await Event.findByIdAndDelete(id);
  if (!item) throw new HttpError(404, "Event not found");
  await EventAttendance.updateMany({ eventId: id }, { isActive: false, cancelledAt: new Date() });
  res.json(toJson(item));
}));

adminRouter.get("/events/:id/attendees", asyncHandler(async (req, res) => {
  const { id } = z.object({ id: objectIdSchema }).parse(req.params);
  const query = pageQuery.parse(req.query);
  const skip = (query.page - 1) * query.pageSize;
  const filter = { eventId: id, isActive: true };
  const [items, total] = await Promise.all([
    EventAttendance.find(filter).sort({ joinedAt: -1 }).skip(skip).limit(query.pageSize),
    EventAttendance.countDocuments(filter)
  ]);
  res.json({ items: toJsonList(items), total, page: query.page, pageSize: query.pageSize });
}));

adminRouter.get("/notifications", asyncHandler(async (req, res) => {
  const query = pageQuery.parse(req.query);
  const filter: Record<string, unknown> = { ...textSearch(query.search, ["title.en", "title.ru", "title.lt", "description.en", "description.ru", "description.lt"]) };
  if (query.mosqueId) filter.mosqueIds = query.mosqueId;
  res.json(await paged(Notification, filter, req as AdminRequest, { createdAt: -1 }));
}));

adminRouter.post("/notifications", asyncHandler(async (req, res) => {
  const notification = await Notification.create(notificationData(notificationSchema.parse(req.body)));
  let recipients = 0;
  if (!notification.repeatEnabled) recipients = await recordNotificationDelivery(notification);
  res.status(201).json({ notification: toJson(notification), recipients });
}));

adminRouter.put("/notifications/:id", asyncHandler(async (req, res) => {
  const { id } = z.object({ id: objectIdSchema }).parse(req.params);
  const notification = await Notification.findByIdAndUpdate(
    id,
    notificationData(notificationSchema.parse(req.body)),
    { new: true, runValidators: true }
  );
  if (!notification) throw new HttpError(404, "Notification not found");
  res.json(toJson(notification));
}));

adminRouter.post("/notifications/:id/resend", asyncHandler(async (req, res) => {
  const { id } = z.object({ id: objectIdSchema }).parse(req.params);
  const notification = await Notification.findById(id);
  if (!notification) throw new HttpError(404, "Notification not found");
  const recipients = await recordNotificationDelivery(notification);
  res.json({ notification: toJson(notification), recipients });
}));

adminRouter.get("/mosques/:id/iqama-offsets", asyncHandler(async (req, res) => {
  const { id } = z.object({ id: objectIdSchema }).parse(req.params);
  const mosque = await Mosque.findById(id).select("iqamaOffsets iqamaTimes");
  if (!mosque) throw new HttpError(404, "Mosque not found");
  res.json({ mosqueId: id, iqamaOffsets: mosque.iqamaOffsets ?? null, iqamaTimes: mosque.iqamaTimes ?? null });
}));

adminRouter.put("/mosques/:id/iqama-offsets", asyncHandler(async (req, res) => {
  const { id } = z.object({ id: objectIdSchema }).parse(req.params);
  const { iqamaOffsets, iqamaTimes } = iqamaSettingsSchema.parse(req.body);
  const mosque = await Mosque.findByIdAndUpdate(
    id,
    { $set: { iqamaOffsets, iqamaTimes } },
    { new: true, runValidators: true }
  ).select("iqamaOffsets iqamaTimes");
  if (!mosque) throw new HttpError(404, "Mosque not found");
  res.json({ mosqueId: id, iqamaOffsets: mosque.iqamaOffsets ?? null, iqamaTimes: mosque.iqamaTimes ?? null });
}));

adminRouter.get("/mosques/:id/jummah-times", asyncHandler(async (req, res) => {
  const { id } = z.object({ id: objectIdSchema }).parse(req.params);
  const mosque = await Mosque.findById(id).select("jummahSchedule jumuahTimes");
  if (!mosque) throw new HttpError(404, "Mosque not found");
  const legacyTimes = [mosque.jumuahTimes?.first, mosque.jumuahTimes?.second].filter(Boolean) as string[];
  res.json({
    mosqueId: id,
    jummahSchedule: mosque.jummahSchedule ?? (legacyTimes.length ? { allFridays: true, times: legacyTimes } : null)
  });
}));

adminRouter.put("/mosques/:id/jummah-times", asyncHandler(async (req, res) => {
  const { id } = z.object({ id: objectIdSchema }).parse(req.params);
  const body = jummahScheduleSchema.parse(req.body);
  const jummahSchedule = {
    allFridays: body.allFridays,
    times: body.times,
    ...(body.allFridays ? {} : { startDate: body.startDate, endDate: body.endDate })
  };
  const mosque = await Mosque.findByIdAndUpdate(
    id,
    { $set: { jummahSchedule } },
    { new: true, runValidators: true }
  ).select("jummahSchedule");
  if (!mosque) throw new HttpError(404, "Mosque not found");
  res.json({ mosqueId: id, jummahSchedule: mosque.jummahSchedule });
}));

adminRouter.post("/mosques/:id/prayer-times/import", asyncHandler(async (req, res) => {
  const { id } = z.object({ id: objectIdSchema }).parse(req.params);
  const body = z.object({
    items: z.array(z.object({ date: dateOnlySchema, times: prayerTimesSchema }))
  }).parse(req.body);

  let created = 0;
  let updated = 0;
  let unchanged = 0;
  for (const item of body.items) {
    const result = await MosquePrayerTime.updateOne(
      { mosqueId: id, date: item.date },
      { $set: { times: item.times } },
      { upsert: true }
    );
    if (result.upsertedCount) created += 1;
    else if (result.modifiedCount) updated += 1;
    else if (result.matchedCount) unchanged += 1;
  }
  res.json({ created, updated, unchanged, total: body.items.length });
}));

adminRouter.post("/quiz-questions/import", asyncHandler(async (req, res) => {
  const body = z.object({ items: z.array(quizSchema) }).parse(req.body);
  const items = await QuizQuestion.insertMany(body.items);
  res.status(201).json({ created: items.length });
}));

adminRouter.post("/import", asyncHandler(async (req, res) => {
  const body = z.object({
    type: importTypeSchema,
    rows: z.array(importRowSchema).min(1).max(2_000)
  }).parse(req.body);

  const mosques = await Mosque.find({}).select("_id name");
  const mosquesByName = new Map(mosques.map((mosque) => [mosque.name.toLocaleLowerCase(), String(mosque._id)]));
  const isCombinedImport = body.type === "all" || body.rows.some((row) => importText(row, "dataType") !== "");
  if (isCombinedImport) {
    for (const row of body.rows) {
      if (importText(row, "dataType") !== "mosques") continue;
      const name = importText(row, "name");
      if (name && !mosquesByName.has(name.toLocaleLowerCase())) {
        mosquesByName.set(name.toLocaleLowerCase(), String(new mongoose.Types.ObjectId()));
      }
    }
  }
  const parsed: Array<{ type: z.infer<typeof individualImportTypeSchema>; item: unknown }> = [];
  const errors: Array<{ row: number; message: string }> = [];
  body.rows.forEach((row, index) => {
    try {
      const rowType = isCombinedImport
        ? individualImportTypeSchema.parse(importText(row, "dataType"))
        : individualImportTypeSchema.parse(body.type);
      parsed.push({ type: rowType, item: parseImportRow(rowType, row, mosquesByName) });
    } catch (error) {
      const message = error instanceof z.ZodError
        ? error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")
        : error instanceof Error ? error.message : "Invalid row";
      errors.push({ row: index + 2, message });
    }
  });
  if (errors.length) return res.status(400).json({ message: "CSV validation failed", errors });

  let created = 0;
  let updated = 0;
  let unchanged = 0;
  parsed.sort((a, b) => Number(b.type === "mosques") - Number(a.type === "mosques"));
  for (const entry of parsed) {
    const type = entry.type;
    const item = entry.item as Record<string, unknown>;
    if (type === "iqama-times" || type === "jummah-times") {
      const { mosqueId, ...settings } = item;
      const result = await Mosque.updateOne({ _id: mosqueId }, { $set: settings }, { runValidators: true });
      if (result.modifiedCount) updated += 1;
      else unchanged += 1;
      continue;
    }
    if (type === "prayer-times") {
      const result = await MosquePrayerTime.updateOne(
        { mosqueId: item.mosqueId, date: item.date },
        { $set: { times: item.times } },
        { upsert: true, runValidators: true }
      );
      if (result.upsertedCount) created += 1;
      else if (result.modifiedCount) updated += 1;
      else unchanged += 1;
      continue;
    }
    const filter = type === "quiz-questions"
      ? { "question.en": (item.question as { en: string }).en }
      : type === "announcements"
        ? { "title.en": (item.title as { en: string }).en, date: item.date }
        : type === "events"
          ? { "title.en": (item.title as { en: string }).en, eventDate: item.eventDate }
          : type === "notifications"
            ? { "title.en": (item.title as { en: string }).en, startsAt: item.startsAt }
      : { name: item.name, address: item.address };
    const result = type === "mosques"
      ? await Mosque.updateOne(
          filter,
          { $set: item, $setOnInsert: { _id: mosquesByName.get(String(item.name).toLocaleLowerCase()) } },
          { upsert: true, runValidators: true }
        )
      : type === "halal-places"
        ? await HalalPlace.updateOne(filter, { $set: item }, { upsert: true, runValidators: true })
        : type === "announcements"
          ? await Announcement.updateOne(filter, { $set: item }, { upsert: true, runValidators: true })
          : type === "events"
            ? await Event.updateOne(filter, { $set: item }, { upsert: true, runValidators: true })
            : type === "notifications"
              ? await Notification.updateOne(filter, { $set: item }, { upsert: true, runValidators: true })
              : await QuizQuestion.updateOne(filter, { $set: item }, { upsert: true, runValidators: true });
    if (result.upsertedCount) created += 1;
    else if (result.modifiedCount) updated += 1;
    else unchanged += 1;
  }
  res.status(created ? 201 : 200).json({ created, updated, unchanged, total: parsed.length });
}));

adminRouter.get("/push-registrations", asyncHandler(async (req, res) => {
  const query = pageQuery.parse(req.query);
  const filter: Record<string, unknown> = { ...textSearch(query.search, ["deviceId", "token"]) };
  if (query.lang) filter.lang = query.lang;
  res.json(await paged(PushRegistration, filter, req as AdminRequest, { updatedAt: -1 }));
}));
