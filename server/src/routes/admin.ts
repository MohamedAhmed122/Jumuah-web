import { Router } from "express";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { z } from "zod";
import { AdminUser } from "../models/AdminUser.js";
import { Announcement } from "../models/Announcement.js";
import { Event } from "../models/Event.js";
import { EventAttendance } from "../models/EventAttendance.js";
import { HalalPlace } from "../models/HalalPlace.js";
import { BusinessConsent } from "../models/BusinessConsent.js";
import { consentBusiness, consentRecordJson, consentSignSchema, signConsent } from "../services/businessConsent.js";
import { CONSENT_LINK_DAYS, consentText, hashConsentToken, newConsentToken } from "../utils/consent.js";
import { BusinessCategory } from "../models/BusinessCategory.js";
import { legacyCategory, legacyHours, type CategoryLike, type OpeningHours } from "../utils/business.js";
import { Mosque } from "../models/Mosque.js";
import { MosquePrayerTime } from "../models/MosquePrayerTime.js";
import { Notification } from "../models/Notification.js";
import { PushRegistration } from "../models/PushRegistration.js";
import { QuizQuestion } from "../models/QuizQuestion.js";
import { requireAdmin, requirePermission, requireRole, scopedMosqueId, signAdminToken, type AdminRequest } from "../middleware/auth.js";
import { effectivePermissions, mosquePermissions, staffRoles, type MosquePermission } from "../utils/permissions.js";
import { upload, uploadUrl } from "../services/uploads.js";
import { sendAnnouncementPush, sendNotificationPush } from "../services/push.js";
import { removeExpiredAnnouncements } from "../services/announcementMaintenance.js";
import { asyncHandler, HttpError } from "../utils/http.js";
import { classIsOver, classMeetsOn, effectiveClassStatus, isClassDay, localParts, nextClassSession, reminderDue, upcomingClassDays, weekdays, type ScheduledAnnouncement } from "../utils/classSchedule.js";
import { dateOnlySchema, hhmmSchema, langSchema, normalizeLang, objectIdSchema, prayerTimesSchema } from "../utils/validation.js";
import { toJson, toJsonList } from "../utils/serialize.js";
import { htmlText } from "../utils/announcementFeed.js";
import { mosqueChecklist, todaysPrayers, type OverviewInput } from "../utils/mosqueOverview.js";
import { khutbahLanguages, mosqueFacilities } from "../models/Mosque.js";
import { exactCaseInsensitiveRegex } from "../utils/community.js";
import { describeIqamaConflict, findIqamaConflict, type PrayerKey, type TimetableRow } from "../utils/iqamaRules.js";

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

function isTimeZone(value: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}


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
  times: z.array(hhmmSchema).min(1).max(3),
  // Optional IQama per Jummah time: iqamaTimes[i] belongs to times[i]. All or none.
  iqamaTimes: z.array(hhmmSchema.or(z.literal(""))).max(3).optional().nullable()
}).superRefine((schedule, context) => {
  const iqamaTimes = (schedule.iqamaTimes ?? []).filter(Boolean);
  if (iqamaTimes.length && (iqamaTimes.length !== schedule.times.length || schedule.iqamaTimes!.length !== schedule.times.length)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Give an IQama time for every Jummah time, or for none", path: ["iqamaTimes"] });
  }
  if (iqamaTimes.length === schedule.times.length) {
    schedule.times.forEach((time, index) => {
      const iqama = schedule.iqamaTimes?.[index];
      if (iqama && iqama <= time) {
        context.addIssue({ code: z.ZodIssueCode.custom, message: `IQama ${iqama} must be after the Jummah time ${time}`, path: ["iqamaTimes", index] });
      }
    });
  }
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

const httpUrlSchema = z.string().trim().max(300).refine((value) => /^https?:\/\/\S+\.\S+/i.test(value), "Use a full link starting with https://");
const optionalText = (schema: z.ZodTypeAny) => z.preprocess((value) => typeof value === "string" && !value.trim() ? undefined : value, schema.optional().nullable());
const hhmmStrict = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm");

/** A business: a halal food place or a Muslim-owned service. Category-dependent rules run in businessData(). */
const businessSchema = z.object({
  name: z.string().trim().min(1),
  categoryIds: z.array(objectIdSchema).min(1, "Choose at least one category").max(10),
  foodCategories: z.array(z.string().trim().min(1).max(60)).max(20).optional().default([]),
  averageMealCost: z.preprocess((value) => value === "" || value == null ? undefined : value, z.coerce.number().min(0).max(10000).optional()),
  promoCode: optionalText(z.string().trim().max(80)),
  discountPercent: z.preprocess((value) => value === "" || value == null ? undefined : value, z.coerce.number().min(0).max(100).optional()),
  locationType: z.enum(["shop", "mobile"]).default("shop"),
  address: optionalText(z.string().trim().min(1)),
  lat: z.preprocess((value) => value === "" || value == null ? undefined : value, z.coerce.number().min(-90).max(90).optional()),
  lng: z.preprocess((value) => value === "" || value == null ? undefined : value, z.coerce.number().min(-180).max(180).optional()),
  serviceCities: z.array(z.string().trim().min(1).max(60)).max(30).optional().default([]),
  serviceAllLithuania: z.boolean().default(false),
  phone: optionalText(z.string().trim().max(40)),
  website: optionalText(httpUrlSchema),
  instagram: optionalText(httpUrlSchema),
  facebook: optionalText(httpUrlSchema),
  whatsapp: optionalText(z.string().trim().regex(/^\+?[0-9][0-9 ()-]{5,19}$/, "Use a phone number, e.g. +370 600 00000")),
  hours: optionalText(z.string().trim().max(60)),
  openingHours: z.object(Object.fromEntries(weekdays.map((day) => [day, z.object({ open: hhmmStrict, close: hhmmStrict }).optional().nullable()])))
    .optional().nullable(),
  image: z.string().min(1, "Add a cover photo"),
  gallery: z.array(z.string().min(1)).max(6, "At most 6 extra photos").optional().default([]),
  descriptionHtml: trilingualStringSchema,
  country: z.string().trim().min(1).default("Lithuania"),
  city: z.string().trim().min(1),
  ownerMosqueId: optionalText(objectIdSchema),
  isActive: z.boolean().default(true),
  sortOrder: z.preprocess((value) => value === "" || value == null ? undefined : value, z.coerce.number().optional())
}).superRefine((place, context) => {
  if (place.locationType === "shop" && (!place.address || place.lat == null || place.lng == null)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Pick the shop address from the suggestions", path: ["address"] });
  }
  if (place.locationType === "mobile" && !place.serviceAllLithuania && !place.serviceCities.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Choose the cities the business serves", path: ["serviceCities"] });
  }
  for (const [day, range] of Object.entries(place.openingHours ?? {})) {
    if (range && range.open === range.close) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Opening and closing time can't be the same", path: ["openingHours", day] });
    }
  }
});

type BusinessCategoryIndex = Array<CategoryLike & { name: { en: string; ru: string; lt: string }; isActive: boolean }>;

async function loadBusinessCategories(): Promise<BusinessCategoryIndex> {
  const categories = await BusinessCategory.find({}).sort({ section: 1, sortOrder: 1, "name.en": 1 }).lean();
  return categories.map((category) => ({
    id: String(category._id),
    section: category.section,
    legacyKey: category.legacyKey,
    sortOrder: category.sortOrder,
    name: category.name,
    isActive: category.isActive
  }));
}

/** Normalizes a business against its categories: legacy fields for the shipped app, restaurant-only fields, location mode. */
function businessData(body: z.infer<typeof businessSchema>, categories: BusinessCategoryIndex) {
  const categoryIds = [...new Set(body.categoryIds)];
  const unknown = categoryIds.filter((id) => !categories.some((category) => category.id === id && category.isActive));
  if (unknown.length) throw new HttpError(400, "One of the chosen categories doesn't exist or was removed", "UNKNOWN_CATEGORY");
  const isRestaurant = categories.some((category) => categoryIds.includes(category.id) && category.legacyKey === "restaurant");
  // Tags (stored as foodCategories, e.g. "Pizza", "Kebab") apply to restaurants and fast food.
  const hasFoodTags = categories.some((category) => categoryIds.includes(category.id) && (category.legacyKey === "restaurant" || category.legacyKey === "fast_food"));
  const openingHours = body.openingHours
    ? Object.fromEntries(Object.entries(body.openingHours).filter(([, range]) => range)) as OpeningHours
    : undefined;
  const hasHours = openingHours && Object.keys(openingHours).length > 0;
  const shop = body.locationType === "shop";
  // Drop repeated cities (case-insensitive), keeping the first spelling.
  const serviceCities = body.serviceCities.filter((city, index) => body.serviceCities.findIndex((other) => other.toLocaleLowerCase() === city.toLocaleLowerCase()) === index);
  return {
    ...body,
    categoryIds,
    category: legacyCategory(categoryIds, categories),
    foodCategories: hasFoodTags ? body.foodCategories.filter((item, index) => body.foodCategories.findIndex((other) => other.toLocaleLowerCase() === item.toLocaleLowerCase()) === index) : [],
    averageMealCost: isRestaurant ? body.averageMealCost : undefined,
    address: shop ? body.address ?? undefined : body.address || undefined,
    lat: shop || body.address ? body.lat : undefined,
    lng: shop || body.address ? body.lng : undefined,
    serviceCities: serviceCities.length && !body.serviceAllLithuania ? serviceCities : undefined,
    serviceAllLithuania: body.serviceAllLithuania || undefined,
    openingHours: hasHours ? openingHours : undefined,
    // The shipped app reads the old one-line "HH:mm-HH:mm" hours.
    hours: hasHours ? legacyHours(openingHours) : body.hours ?? undefined,
    gallery: body.gallery.length ? body.gallery : undefined,
    promoCode: body.promoCode ?? undefined,
    phone: body.phone ?? undefined,
    website: body.website ?? undefined,
    instagram: body.instagram ?? undefined,
    facebook: body.facebook ?? undefined,
    whatsapp: body.whatsapp ?? undefined,
    ownerMosqueId: body.ownerMosqueId ?? undefined
  };
}

const clearableBusinessFields = [
  "category", "averageMealCost", "promoCode", "discountPercent", "address", "lat", "lng", "serviceCities", "serviceAllLithuania",
  "phone", "website", "instagram", "facebook", "whatsapp", "hours", "openingHours", "gallery", "ownerMosqueId", "sortOrder"
];

/** $set for given values, $unset for cleared optional fields (Mongoose ignores undefined in updates). */
function setAndUnset(data: Record<string, unknown>, clearable: readonly string[]) {
  const $set: Record<string, unknown> = {};
  const $unset: Record<string, ""> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined) $set[key] = value;
    else if (clearable.includes(key)) $unset[key] = "";
  }
  return Object.keys($unset).length ? { $set, $unset } : { $set };
}

// --- Mosque profile validation ------------------------------------------------

const localizedOptional = z.object({ en: z.string().default(""), ru: z.string().default(""), lt: z.string().default("") })
  .superRefine((value, context) => {
    const filled = (["en", "ru", "lt"] as const).filter((lang) => htmlText(value[lang]));
    if (filled.length && filled.length < 3) {
      for (const lang of ["en", "ru", "lt"] as const) {
        if (!htmlText(value[lang])) context.addIssue({ code: z.ZodIssueCode.custom, message: "Fill in all three languages, or leave all empty", path: [lang] });
      }
    }
  })
  .transform((value) => (htmlText(value.en) || htmlText(value.ru) || htmlText(value.lt) ? value : undefined));

const mosqueSchema = z.object({
  name: z.string().trim().min(1),
  city: z.string().trim().min(1),
  address: z.string().trim().min(1),
  lat: z.coerce.number(),
  lng: z.coerce.number(),
  image: optionalText(z.string()),
  // Old records hold one string; it's accepted and kept as-is until the description is edited in 3 languages.
  descriptionHtml: z.union([z.string(), localizedOptional]).optional().nullable(),
  phone: optionalText(z.string().trim().max(40)),
  email: optionalText(z.string().trim().email("Use a valid email address")),
  website: optionalText(httpUrlSchema),
  instagram: optionalText(httpUrlSchema),
  facebook: optionalText(httpUrlSchema),
  hours: optionalText(z.string().trim().max(60)),
  openingHours: z.object(Object.fromEntries(weekdays.map((day) => [day, z.object({ open: hhmmStrict, close: hhmmStrict }).optional().nullable()])))
    .optional().nullable(),
  facilities: z.array(z.enum(mosqueFacilities)).max(20).optional().default([]),
  khutbahLanguages: z.array(z.enum(khutbahLanguages)).max(10).optional().default([]),
  donation: z.object({
    iban: optionalText(z.string().trim().transform((value) => value.replace(/\s+/g, "").toUpperCase()).pipe(z.string().regex(/^[A-Z]{2}\d{2}[A-Z0-9]{8,30}$/, "Use a valid IBAN, e.g. LT12 1000 0111 0100 1000"))),
    recipient: optionalText(z.string().trim().max(120)),
    paymentUrl: optionalText(httpUrlSchema),
    note: localizedOptional.optional().nullable()
  }).optional().nullable(),
  timezone: z.preprocess(
    (value) => typeof value === "string" && value.trim() ? value.trim() : "Europe/Vilnius",
    z.string().refine(isTimeZone, "Use an IANA timezone such as Europe/Vilnius")
  ),
  isActive: z.boolean().default(true),
  sortOrder: z.preprocess((value) => value === "" || value == null ? undefined : value, z.coerce.number().optional())
}).superRefine((mosque, context) => {
  if (mosque.donation && (mosque.donation.iban || mosque.donation.paymentUrl) && !mosque.donation.recipient && mosque.donation.iban) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Add the account holder (recipient) for the IBAN", path: ["donation", "recipient"] });
  }
  for (const [day, range] of Object.entries(mosque.openingHours ?? {})) {
    if (range && range.open === range.close) context.addIssue({ code: z.ZodIssueCode.custom, message: "Opening and closing time can't be the same", path: ["openingHours", day] });
  }
});

/** Normalizes a mosque profile: drops empty optional parts and derives the old one-line hours. */
function mosqueData(body: z.infer<typeof mosqueSchema>) {
  const openingHours = body.openingHours
    ? Object.fromEntries(Object.entries(body.openingHours).filter(([, range]) => range)) as OpeningHours
    : undefined;
  const hasHours = openingHours && Object.keys(openingHours).length > 0;
  const donation = body.donation && (body.donation.iban || body.donation.paymentUrl || body.donation.note)
    ? Object.fromEntries(Object.entries(body.donation).filter(([, value]) => value != null && value !== "")) as Record<string, unknown>
    : undefined;
  const description = typeof body.descriptionHtml === "string" ? (htmlText(body.descriptionHtml) ? body.descriptionHtml : undefined) : body.descriptionHtml ?? undefined;
  return {
    ...body,
    image: body.image ?? undefined,
    descriptionHtml: description,
    phone: body.phone ?? undefined,
    email: body.email ?? undefined,
    website: body.website ?? undefined,
    instagram: body.instagram ?? undefined,
    facebook: body.facebook ?? undefined,
    openingHours: hasHours ? openingHours : undefined,
    hours: hasHours ? legacyHours(openingHours) : body.hours ?? undefined,
    facilities: body.facilities.length ? [...new Set(body.facilities)] : undefined,
    khutbahLanguages: body.khutbahLanguages.length ? [...new Set(body.khutbahLanguages)] : undefined,
    donation
  };
}

const clearableMosqueFields = [
  "image", "descriptionHtml", "phone", "email", "website", "instagram", "facebook", "hours", "openingHours",
  "facilities", "khutbahLanguages", "donation", "sortOrder"
];

const localizedOptionsSchema = z.object({
  en: z.array(z.string().min(1)).length(4),
  ru: z.array(z.string().min(1)).length(4)
});

/** An optional localized text: empty in all languages = absent; otherwise all three are required. */
function optionalTrilingual(max: number, label: string) {
  return z.object({ en: z.string().default(""), ru: z.string().default(""), lt: z.string().default("") })
    .transform((value) => ({ en: value.en.trim(), ru: value.ru.trim(), lt: value.lt.trim() }))
    .superRefine((value, context) => {
      if (!value.en && !value.ru && !value.lt) return;
      for (const lang of ["en", "ru", "lt"] as const) {
        if (!value[lang]) context.addIssue({ code: z.ZodIssueCode.custom, message: `${label}: fill in all three languages`, path: [lang] });
        else if (value[lang].length > max) context.addIssue({ code: z.ZodIssueCode.custom, message: `${label}: at most ${max} characters`, path: [lang] });
      }
    })
    .transform((value) => value.en || value.ru || value.lt ? value : undefined);
}

const announcementSchema = z.object({
  kind: z.enum(["general", "class"]).default("general"),
  title: trilingualStringSchema,
  image: z.string().min(1),
  descriptionHtml: trilingualStringSchema,
  mosqueIds: z.array(objectIdSchema).min(1),
  date: z.coerce.date().optional(),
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
  isPinned: z.boolean().default(false),
  excerpt: optionalTrilingual(300, "Excerpt").optional().nullable(),
  category: optionalTrilingual(24, "Category").optional().nullable(),
  detailTags: z.array(z.object({ en: z.string(), ru: z.string(), lt: z.string() })).optional().nullable(),
  displayOrder: z.preprocess((value) => value === "" || value == null ? undefined : value, z.coerce.number().int().min(0).max(100000).optional()),
  visibleFrom: z.coerce.date().optional().nullable(),
  visibleUntil: z.coerce.date().optional().nullable(),
  reminderTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm").optional().nullable().or(z.literal("")),
  classSchedule: z.object({
    days: z.array(z.enum(weekdays)).min(1, "Pick at least one day"),
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm"),
    endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm").optional().or(z.literal("")),
    startDate: dateOnlySchema,
    endDate: dateOnlySchema.optional().or(z.literal(""))
  }).optional().nullable()
}).superRefine((announcement, context) => {
  if (announcement.locationType === "mosque" && !announcement.locationMosqueId) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Select the event mosque", path: ["locationMosqueId"] });
  }
  if (announcement.locationType === "outside" && !announcement.outsideLocation) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Select an outside location", path: ["outsideLocation"] });
  }
  for (const lang of ["en", "ru", "lt"] as const) {
    if (!htmlText(announcement.descriptionHtml[lang]) && !announcement.excerpt?.[lang]?.trim()) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: `Write the ${lang.toUpperCase()} description (or a short summary)`, path: ["descriptionHtml", lang] });
    }
  }
  const tags = (announcement.detailTags ?? []).filter((tag) => tag.en.trim() || tag.ru.trim() || tag.lt.trim());
  if (tags.length > 4) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Use at most 4 detail tags", path: ["detailTags"] });
  }
  tags.forEach((tag, index) => {
    for (const lang of ["en", "ru", "lt"] as const) {
      const value = tag[lang].trim();
      if (!value) context.addIssue({ code: z.ZodIssueCode.custom, message: `Detail tag ${index + 1}: fill in all three languages`, path: ["detailTags", index, lang] });
      else if (value.length > 30) context.addIssue({ code: z.ZodIssueCode.custom, message: `Detail tag ${index + 1}: at most 30 characters`, path: ["detailTags", index, lang] });
    }
  });
  if (announcement.visibleFrom && announcement.visibleUntil && announcement.visibleUntil <= announcement.visibleFrom) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "\"Visible until\" must be after \"Visible from\"", path: ["visibleUntil"] });
  }
  if (announcement.kind === "class") {
    const schedule = announcement.classSchedule;
    if (!schedule) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "A class needs its weekly schedule", path: ["classSchedule"] });
      return;
    }
    if (schedule.endTime && schedule.endTime <= schedule.startTime) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "The class must end after it starts", path: ["classSchedule", "endTime"] });
    }
    if (schedule.endDate && schedule.endDate < schedule.startDate) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "The last day must be after the first day", path: ["classSchedule", "endDate"] });
    }
    if (announcement.reminderTime && announcement.reminderTime >= schedule.startTime) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "The reminder must be before the class starts", path: ["reminderTime"] });
    }
    return;
  }
  if ((announcement.hideAfterEndDate || announcement.deleteAfterEndDate) && !announcement.endDate) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "End date is required for expiry", path: ["endDate"] });
  }
  if (announcement.eventDate && announcement.endDate && announcement.endDate < announcement.eventDate) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "End date must be after the event date", path: ["endDate"] });
  }
  if (announcement.reminderTime && !announcement.eventDate) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "A reminder needs the date of the event", path: ["reminderTime"] });
  }
});

function announcementData(body: z.infer<typeof announcementSchema>) {
  const detailTags = (body.detailTags ?? [])
    .map((tag) => ({ en: tag.en.trim(), ru: tag.ru.trim(), lt: tag.lt.trim() }))
    .filter((tag) => tag.en || tag.ru || tag.lt);
  const base = {
    ...body,
    excerpt: body.excerpt || undefined,
    category: body.category || undefined,
    detailTags: detailTags.length ? detailTags : undefined,
    displayOrder: body.displayOrder,
    visibleFrom: body.visibleFrom || undefined,
    visibleUntil: body.visibleUntil || undefined,
    locationMosqueId: body.locationType === "mosque" ? body.locationMosqueId : undefined,
    outsideLocation: body.locationType === "outside" ? body.outsideLocation : undefined
  };
  if (body.kind === "class" && body.classSchedule) {
    // A class is managed by its schedule and status, never by the expiry dates of one-time announcements.
    return {
      ...base,
      eventDate: undefined,
      endDate: undefined,
      hideAfterEndDate: false,
      deleteAfterEndDate: false,
      reminderTime: body.reminderTime || undefined,
      classSchedule: {
        ...body.classSchedule,
        days: weekdays.filter((day) => body.classSchedule?.days.includes(day)),
        endTime: body.classSchedule.endTime || undefined,
        endDate: body.classSchedule.endDate || undefined
      }
    };
  }
  return {
    ...base,
    eventDate: body.eventDate || undefined,
    endDate: body.endDate || undefined,
    hideAfterEndDate: body.deleteAfterEndDate ? false : body.hideAfterEndDate,
    reminderTime: body.reminderTime || undefined,
    classSchedule: undefined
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

function importLocalized(row: Record<string, unknown>, key: string) {
  return { en: importText(row, `${key}_en`), ru: importText(row, `${key}_ru`), lt: importText(row, `${key}_lt`) };
}

/** detailTags_en / _ru / _lt hold "|"-separated tags in the same order. */
function importDetailTags(row: Record<string, unknown>) {
  const split = (lang: string) => importText(row, `detailTags_${lang}`).split("|").map((tag) => tag.trim());
  const [en, ru, lt] = [split("en"), split("ru"), split("lt")];
  return Array.from({ length: Math.max(en.length, ru.length, lt.length) }, (_value, index) => ({ en: en[index] ?? "", ru: ru[index] ?? "", lt: lt[index] ?? "" }));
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
  mosquesByName: Map<string, string>,
  businessCategories: BusinessCategoryIndex = []
) {
  if (type === "mosques") {
    const localized = importLocalized(row, "descriptionHtml");
    return mosqueData(mosqueSchema.parse({
      name: importText(row, "name"),
      city: importCity(row),
      address: importText(row, "address"),
      phone: importText(row, "phone"),
      email: importText(row, "email"),
      website: importText(row, "website"),
      instagram: importText(row, "instagram"),
      facebook: importText(row, "facebook"),
      hours: importText(row, "hours"),
      image: importText(row, "image"),
      // descriptionHtml_en/_ru/_lt, or the old single descriptionHtml column.
      descriptionHtml: localized.en || localized.ru || localized.lt ? localized : importText(row, "descriptionHtml"),
      facilities: importList(row, "facilities"),
      khutbahLanguages: importList(row, "khutbahLanguages"),
      donation: { iban: importText(row, "donationIban"), recipient: importText(row, "donationRecipient"), paymentUrl: importText(row, "donationUrl") },
      lat: importText(row, "lat"),
      lng: importText(row, "lng"),
      timezone: importText(row, "timezone"),
      sortOrder: importOptionalNumber(row, "sortOrder"),
      isActive: importBoolean(row, "isActive", true)
    }));
  }
  if (type === "halal-places") {
    // "categories": "|"-separated category names in any language; the old "category" column still works.
    const names = importList(row, "categories").map((name) => name.toLocaleLowerCase());
    const legacy = importText(row, "category");
    const categoryIds = businessCategories
      .filter((category) => (legacy && category.legacyKey === legacy) || names.some((name) => Object.values(category.name).some((value) => value.toLocaleLowerCase() === name)))
      .map((category) => category.id);
    if (names.length + (legacy ? 1 : 0) > categoryIds.length) throw new Error(`Unknown category in "${[legacy, ...importList(row, "categories")].filter(Boolean).join("|")}"`);
    const owner = importText(row, "ownerMosqueName");
    return businessData(businessSchema.parse({
      name: importText(row, "name"),
      categoryIds,
      foodCategories: importList(row, "foodCategories"),
      averageMealCost: importOptionalNumber(row, "averageMealCost"),
      promoCode: importText(row, "promoCode"),
      discountPercent: importOptionalNumber(row, "discountPercent"),
      locationType: importText(row, "locationType") || "shop",
      address: importText(row, "address"),
      lat: importText(row, "lat"),
      lng: importText(row, "lng"),
      serviceCities: importList(row, "serviceCities"),
      serviceAllLithuania: importBoolean(row, "serviceAllLithuania", false),
      phone: importText(row, "phone"),
      website: importText(row, "website"),
      instagram: importText(row, "instagram"),
      facebook: importText(row, "facebook"),
      whatsapp: importText(row, "whatsapp"),
      hours: importText(row, "hours"),
      image: importText(row, "image"),
      gallery: importList(row, "gallery"),
      descriptionHtml: {
        en: importText(row, "descriptionHtml_en"),
        ru: importText(row, "descriptionHtml_ru"),
        lt: importText(row, "descriptionHtml_lt")
      },
      country: importText(row, "country") || "Lithuania",
      city: importText(row, "city"),
      ownerMosqueId: owner ? importRequiredMosque(row, "ownerMosqueName", mosquesByName) : undefined,
      sortOrder: importOptionalNumber(row, "sortOrder"),
      isActive: importBoolean(row, "isActive", true)
    }), businessCategories);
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
        times: importList(row, "times"),
        iqamaTimes: importList(row, "iqamaTimes")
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
        deleteAfterEndDate: importBoolean(row, "deleteAfterEndDate", false),
        excerpt: importLocalized(row, "excerpt"),
        category: importLocalized(row, "category"),
        detailTags: importDetailTags(row),
        displayOrder: importOptionalNumber(row, "displayOrder"),
        visibleFrom: importText(row, "visibleFrom") || undefined,
        visibleUntil: importText(row, "visibleUntil") || undefined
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

// ---------------------------------------------------------------------------
// Mosque scoping helpers. Main admins are never scoped; managers and assistants
// only ever see records that belong to their single mosque.
// ---------------------------------------------------------------------------

const idParams = z.object({ id: objectIdSchema });

/** Items targeting exactly one mosque, and that mosque is the given one. Shared multi-mosque items stay admin-only. */
function exclusiveAudienceFilter(mosqueId: string) {
  return { mosqueIds: { $size: 1, $all: [new mongoose.Types.ObjectId(mosqueId)] } };
}

function audienceScope(req: AdminRequest) {
  const mine = scopedMosqueId(req);
  return mine ? exclusiveAudienceFilter(mine) : {};
}

function prayerTimeScope(req: AdminRequest) {
  const mine = scopedMosqueId(req);
  return mine ? { mosqueId: mine } : {};
}

/** Forces a non-admin's audience to their own mosque and rejects locations at other mosques. */
function scopeAudience<T extends { mosqueIds: string[]; locationType?: string; locationMosqueId?: string }>(req: AdminRequest, data: T): T {
  const mine = scopedMosqueId(req);
  if (!mine) return data;
  if (data.locationType === "mosque" && data.locationMosqueId && data.locationMosqueId !== mine) {
    throw new HttpError(403, "Location must be your mosque");
  }
  return { ...data, mosqueIds: [mine] };
}

function assertOwnMosque(req: AdminRequest, mosqueId: string) {
  const mine = scopedMosqueId(req);
  if (mine && mine !== mosqueId) throw new HttpError(404, "Mosque not found");
}

const userOmit = ["passwordHash"];

// ---------------------------------------------------------------------------
// Unauthenticated
// ---------------------------------------------------------------------------

adminRouter.post("/auth/login", asyncHandler(async (req, res) => {
  const body = z.object({ email: z.string().email(), password: z.string().min(1) }).parse(req.body);
  const user = await AdminUser.findOne({ email: body.email.toLowerCase(), isActive: true });
  if (!user || !(await bcrypt.compare(body.password, user.passwordHash))) throw new HttpError(401, "Invalid email or password");
  if (user.role !== "admin" && !(user.mosqueId && await Mosque.exists({ _id: user.mosqueId, isActive: true }))) {
    throw new HttpError(403, "Mosque is not active");
  }
  user.lastLoginAt = new Date();
  await user.save();
  res.json({
    token: signAdminToken({ id: String(user._id), role: user.role }),
    user: {
      ...toJson(user, ["passwordHash", "createdBy", "isActive", "lastLoginAt", "createdAt", "updatedAt"]),
      permissions: effectivePermissions(user.role, user.permissions)
    }
  });
}));

// ---------------------------------------------------------------------------
// Any active staff account (admin, manager, assistant). Every route below must
// apply mosque scoping and, where relevant, a permission guard.
// ---------------------------------------------------------------------------

adminRouter.use(requireAdmin);

adminRouter.get("/me", asyncHandler(async (req: AdminRequest, res) => {
  const admin = req.admin!;
  const mosque = admin.mosqueId ? await Mosque.findById(admin.mosqueId).select("name") : null;
  res.json({
    id: admin.id,
    email: admin.email,
    role: admin.role,
    mosqueId: admin.mosqueId ?? null,
    mosqueName: mosque?.name ?? null,
    permissions: admin.permissions
  });
}));

adminRouter.get("/dashboard", asyncHandler(async (req: AdminRequest, res) => {
  const mine = scopedMosqueId(req);
  if (mine) {
    const audience = exclusiveAudienceFilter(mine);
    const can = (permission: MosquePermission) => req.admin!.permissions.includes(permission);
    // Only counts for features this user can access.
    const counts: Record<string, Promise<number>> = {};
    if (can("announcements")) counts.announcements = Announcement.countDocuments({ ...audience, status: "published" });
    if (can("events")) counts.events = Event.countDocuments({ ...audience, status: "published" });
    if (can("notifications")) counts.notifications = Notification.countDocuments({ ...audience, isActive: true });
    if (can("businesses")) counts.businesses = HalalPlace.countDocuments({ ownerMosqueId: new mongoose.Types.ObjectId(mine), isActive: true });
    if (can("prayer-times")) counts.prayerTimes = MosquePrayerTime.countDocuments({ mosqueId: mine });
    if (req.admin!.role === "manager") counts.assistants = AdminUser.countDocuments({ mosqueId: mine, role: "assistant", isActive: true });
    const entries = await Promise.all(Object.entries(counts).map(async ([key, count]) => [key, await count] as const));
    return res.json(Object.fromEntries(entries));
  }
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

// --- Staff accounts --------------------------------------------------------
// Admins manage every account. Managers manage only assistants of their own mosque.

const permissionsSchema = z.array(z.enum(mosquePermissions)).default([]);

function userScope(req: AdminRequest) {
  return req.admin!.role === "manager" ? { role: "assistant", mosqueId: req.admin!.mosqueId } : {};
}

async function assertMosqueExists(mosqueId: string | undefined) {
  if (!mosqueId) throw new HttpError(400, "A mosque is required for manager and assistant accounts");
  if (!(await Mosque.exists({ _id: mosqueId, isActive: true }))) throw new HttpError(400, "Mosque not found");
}

adminRouter.get("/users", requireRole("admin", "manager"), asyncHandler(async (req: AdminRequest, res) => {
  const query = z.object({ search: z.string().optional(), role: z.enum(staffRoles).optional(), mosqueId: objectIdSchema.optional() }).parse(req.query);
  const filter: Record<string, unknown> = { ...textSearch(query.search, ["email"]) };
  if (query.role) filter.role = query.role;
  if (query.mosqueId) filter.mosqueId = query.mosqueId;
  res.json(await paged(AdminUser, { ...filter, ...userScope(req) }, req, { createdAt: -1 }, userOmit));
}));

adminRouter.post("/users", requireRole("admin", "manager"), asyncHandler(async (req: AdminRequest, res) => {
  const body = z.object({
    email: z.string().email(),
    password: z.string().min(8),
    role: z.enum(staffRoles).default("admin"),
    mosqueId: objectIdSchema.optional().or(z.literal("")),
    permissions: permissionsSchema,
    isActive: z.boolean().default(true)
  }).parse(req.body);
  const isManager = req.admin!.role === "manager";
  const role = isManager ? "assistant" : body.role;
  const mosqueId = isManager ? req.admin!.mosqueId : role === "admin" ? undefined : body.mosqueId || undefined;
  if (role !== "admin") await assertMosqueExists(mosqueId);
  const user = await AdminUser.create({
    email: body.email.toLowerCase(),
    passwordHash: await bcrypt.hash(body.password, 12),
    role,
    mosqueId,
    permissions: role === "assistant" ? body.permissions : [],
    isActive: body.isActive,
    createdBy: req.admin!.id
  });
  res.status(201).json(toJson(user, userOmit));
}));

adminRouter.get("/users/:id", requireRole("admin", "manager"), asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  const user = await AdminUser.findOne({ _id: id, ...userScope(req) });
  if (!user) throw new HttpError(404, "User not found");
  res.json(toJson(user, userOmit));
}));

adminRouter.put("/users/:id", requireRole("admin", "manager"), asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  const body = z.object({
    email: z.string().email().optional(),
    password: z.string().min(8).optional().or(z.literal("")),
    role: z.enum(staffRoles).optional(),
    mosqueId: objectIdSchema.optional().or(z.literal("")).nullable(),
    permissions: z.array(z.enum(mosquePermissions)).optional(),
    isActive: z.boolean().optional()
  }).parse(req.body);
  const user = await AdminUser.findOne({ _id: id, ...userScope(req) });
  if (!user) throw new HttpError(404, "User not found");

  const isManager = req.admin!.role === "manager";
  const role = isManager ? "assistant" : body.role ?? user.role;
  const previousRole = user.role;
  const previousMosqueId = user.mosqueId ? String(user.mosqueId) : undefined;
  if (previousRole === "admin" && (role !== "admin" || body.isActive === false)) await ensureAnotherActiveAdmin(id, req.admin!.id);

  if (body.email) user.email = body.email.toLowerCase();
  if (body.password) user.passwordHash = await bcrypt.hash(body.password, 12);
  if (body.isActive !== undefined) user.isActive = body.isActive;
  user.role = role;
  if (role === "admin") {
    user.mosqueId = undefined;
  } else if (!isManager && body.mosqueId !== undefined) {
    user.mosqueId = body.mosqueId ? new mongoose.Types.ObjectId(body.mosqueId) : undefined;
  }
  if (role !== "admin") {
    const mosqueId = user.mosqueId ? String(user.mosqueId) : undefined;
    // Only (re)assignments must target an active mosque; staff of a deactivated mosque stay editable.
    if (mosqueId !== previousMosqueId || previousRole === "admin") await assertMosqueExists(mosqueId);
    else if (!mosqueId) throw new HttpError(400, "A mosque is required for manager and assistant accounts");
  }
  if (role !== "assistant") user.permissions = [];
  else if (body.permissions) user.permissions = body.permissions;
  await user.save();
  res.json(toJson(user, userOmit));
}));

adminRouter.delete("/users/:id", requireRole("admin", "manager"), asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  const user = await AdminUser.findOne({ _id: id, ...userScope(req) });
  if (!user) throw new HttpError(404, "User not found");
  if (user.role === "admin") await ensureAnotherActiveAdmin(id, req.admin!.id);
  user.isActive = false;
  await user.save();
  res.json(toJson(user, userOmit));
}));

// --- Mosques (read is open to all staff; their pickers depend on it) --------

adminRouter.get("/mosques", asyncHandler(async (req: AdminRequest, res) => {
  const query = pageQuery.parse(req.query);
  const mine = scopedMosqueId(req);
  const { active, health } = z.object({ active: z.enum(["true", "false"]).optional(), health: z.enum(["true"]).optional() }).parse(req.query);
  const filter: Record<string, unknown> = { ...textSearch(query.search, ["name", "address", "city"]) };
  if (query.city) filter.city = query.city;
  if (active) filter.isActive = active === "true";
  if (mine) filter._id = mine;
  const result = await paged(Mosque, filter, req, { sortOrder: 1, name: 1 });
  if (!health) return res.json(result);
  // Batched setup status for the list cards (one query each, not one per mosque).
  const ids = result.items.map((item: Record<string, unknown>) => new mongoose.Types.ObjectId(String(item.id)));
  const [timetables, managers] = await Promise.all([
    MosquePrayerTime.aggregate<{ _id: mongoose.Types.ObjectId; last: string }>([{ $match: { mosqueId: { $in: ids } } }, { $group: { _id: "$mosqueId", last: { $max: "$date" } } }]),
    mine ? Promise.resolve([]) : AdminUser.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([{ $match: { mosqueId: { $in: ids }, role: "manager", isActive: true } }, { $group: { _id: "$mosqueId", count: { $sum: 1 } } }])
  ]);
  const lastById = new Map(timetables.map((entry) => [String(entry._id), entry.last]));
  const managersById = new Map(managers.map((entry) => [String(entry._id), entry.count]));
  res.json({
    ...result,
    items: result.items.map((item: Record<string, unknown>) => {
      const today = localParts(new Date(), (item.timezone as string) || "Europe/Vilnius").date;
      const checklist = mosqueChecklist({
        today,
        isActive: item.isActive !== false,
        hasImage: Boolean(item.image),
        todayTimes: {},
        lastTimetableDate: lastById.get(String(item.id)),
        iqamaOffsets: item.iqamaOffsets as OverviewInput["iqamaOffsets"],
        iqamaTimes: item.iqamaTimes as OverviewInput["iqamaTimes"],
        jummahSchedule: item.jummahSchedule as OverviewInput["jummahSchedule"],
        managerCount: mine ? undefined : managersById.get(String(item.id)) ?? 0
      });
      return { ...item, health: { lastTimetableDate: lastById.get(String(item.id)) ?? null, managerCount: managersById.get(String(item.id)) ?? 0, checklist } };
    })
  });
}));

/** Today's prayer times as the app shows them, plus the setup checklist. Open to any staff of the mosque. */
adminRouter.get("/mosques/:id/overview", asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  assertOwnMosque(req, id);
  const mosque = await Mosque.findById(id).lean();
  if (!mosque) throw new HttpError(404, "Mosque not found");
  const timezone = mosque.timezone || "Europe/Vilnius";
  const today = localParts(new Date(), timezone).date;
  const seesTeam = req.admin!.role !== "assistant";
  const [todayRow, lastRow, managerCount, assistantCount, content] = await Promise.all([
    MosquePrayerTime.findOne({ mosqueId: id, date: today }).lean(),
    MosquePrayerTime.findOne({ mosqueId: id }).sort({ date: -1 }).select("date").lean(),
    AdminUser.countDocuments({ mosqueId: id, role: "manager", isActive: true }),
    AdminUser.countDocuments({ mosqueId: id, role: "assistant", isActive: true }),
    Promise.all([
      Announcement.countDocuments({ ...exclusiveAudienceFilter(id), status: "published" }),
      Event.countDocuments({ ...exclusiveAudienceFilter(id), status: "published", eventDate: { $gte: new Date() } }),
      Notification.countDocuments({ ...exclusiveAudienceFilter(id), isActive: true })
    ])
  ]);
  const input: OverviewInput = {
    today,
    isActive: mosque.isActive !== false,
    hasImage: Boolean(mosque.image),
    todayTimes: todayRow?.times,
    lastTimetableDate: lastRow?.date,
    iqamaOffsets: mosque.iqamaOffsets as OverviewInput["iqamaOffsets"],
    iqamaTimes: mosque.iqamaTimes as OverviewInput["iqamaTimes"],
    jummahSchedule: mosque.jummahSchedule as OverviewInput["jummahSchedule"],
    managerCount: req.admin!.role === "admin" ? managerCount : undefined
  };
  res.json({
    mosqueId: id,
    today,
    timezone,
    prayers: todaysPrayers(input),
    jummah: mosque.jummahSchedule ?? null,
    checklist: mosqueChecklist(input),
    team: seesTeam ? { managers: managerCount, assistants: assistantCount } : undefined,
    content: { announcements: content[0], upcomingEvents: content[1], notifications: content[2] }
  });
}));

adminRouter.get("/mosques/:id", asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  assertOwnMosque(req, id);
  const mosque = await Mosque.findById(id);
  if (!mosque) throw new HttpError(404, "Mosque not found");
  res.json(toJson(mosque));
}));

adminRouter.put("/mosques/:id", requirePermission("mosque-profile"), asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  assertOwnMosque(req, id);
  const data: Partial<ReturnType<typeof mosqueData>> = mosqueData(mosqueSchema.parse(req.body));
  const update = setAndUnset(data, clearableMosqueFields) as { $set: Record<string, unknown>; $unset?: Record<string, ""> };
  if (scopedMosqueId(req)) {
    // Activation and ordering are global concerns reserved for main admins.
    delete update.$set.isActive;
    delete update.$set.sortOrder;
    delete update.$unset?.sortOrder;
  }
  const mosque = await Mosque.findByIdAndUpdate(id, update, { new: true, runValidators: true });
  if (!mosque) throw new HttpError(404, "Mosque not found");
  res.json(toJson(mosque));
}));

// --- Prayer, IQama and Jummah times -----------------------------------------

/**
 * Exact IQama times must fall between their Athan and the next prayer's Athan on every
 * timetable day from today on. Checks the state after a change (new IQama times and/or
 * new timetable rows) and rejects it with the first day that breaks the rule.
 */
async function assertIqamaFits(mosqueId: string, change: { iqamaTimes?: Partial<Record<PrayerKey, string>>; rows?: TimetableRow[] }) {
  const stored = change.iqamaTimes ? null : await Mosque.findById(mosqueId).select("iqamaTimes").lean();
  const iqamaTimes = (change.iqamaTimes ?? stored?.iqamaTimes ?? {}) as Partial<Record<PrayerKey, string>>;
  if (!Object.values(iqamaTimes).some(Boolean)) return;
  const today = localParts(new Date()).date;
  const timetable = await MosquePrayerTime.find({ mosqueId, date: { $gte: today } }).select("date times").lean();
  const byDate = new Map<string, TimetableRow["times"]>(timetable.map((row) => [row.date, row.times]));
  for (const row of change.rows ?? []) if (row.date >= today) byDate.set(row.date, row.times);
  const conflict = findIqamaConflict(iqamaTimes, [...byDate].map(([date, times]) => ({ date, times })));
  if (conflict) throw new HttpError(400, describeIqamaConflict(conflict), "IQAMA_OUT_OF_RANGE");
}

adminRouter.get("/mosque-prayer-times", requirePermission("prayer-times"), asyncHandler(async (req: AdminRequest, res) => {
  const query = pageQuery.parse(req.query);
  const filter: Record<string, unknown> = { ...textSearch(query.search, ["date"]) };
  if (query.mosqueId) filter.mosqueId = query.mosqueId;
  if (query.from || query.to) filter.date = { ...(query.from ? { $gte: query.from } : {}), ...(query.to ? { $lte: query.to } : {}) };
  res.json(await paged(MosquePrayerTime, { ...filter, ...prayerTimeScope(req) }, req, { date: 1 }));
}));

adminRouter.post("/mosque-prayer-times", requirePermission("prayer-times"), asyncHandler(async (req: AdminRequest, res) => {
  const data = prayerTimeSchema.parse(req.body);
  assertOwnMosque(req, data.mosqueId);
  await assertIqamaFits(data.mosqueId, { rows: [data] });
  res.status(201).json(toJson(await MosquePrayerTime.create(data)));
}));

adminRouter.get("/mosque-prayer-times/:id", requirePermission("prayer-times"), asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  const item = await MosquePrayerTime.findOne({ _id: id, ...prayerTimeScope(req) });
  if (!item) throw new HttpError(404, "Item not found");
  res.json(toJson(item));
}));

adminRouter.put("/mosque-prayer-times/:id", requirePermission("prayer-times"), asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  const data = prayerTimeSchema.parse(req.body);
  assertOwnMosque(req, data.mosqueId);
  await assertIqamaFits(data.mosqueId, { rows: [data] });
  const item = await MosquePrayerTime.findOneAndUpdate({ _id: id, ...prayerTimeScope(req) }, data, { new: true, runValidators: true });
  if (!item) throw new HttpError(404, "Item not found");
  res.json(toJson(item));
}));

adminRouter.delete("/mosque-prayer-times/:id", requirePermission("prayer-times"), asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  const item = await MosquePrayerTime.findOneAndDelete({ _id: id, ...prayerTimeScope(req) });
  if (!item) throw new HttpError(404, "Item not found");
  res.json(toJson(item));
}));

adminRouter.post("/mosques/:id/prayer-times/import", requirePermission("prayer-times"), asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  assertOwnMosque(req, id);
  const body = z.object({
    items: z.array(z.object({ date: dateOnlySchema, times: prayerTimesSchema }))
  }).parse(req.body);
  await assertIqamaFits(id, { rows: body.items });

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

adminRouter.get("/mosques/:id/iqama-offsets", requirePermission("iqama-times"), asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  assertOwnMosque(req, id);
  const mosque = await Mosque.findById(id).select("iqamaOffsets iqamaTimes");
  if (!mosque) throw new HttpError(404, "Mosque not found");
  res.json({ mosqueId: id, iqamaOffsets: mosque.iqamaOffsets ?? null, iqamaTimes: mosque.iqamaTimes ?? null });
}));

adminRouter.put("/mosques/:id/iqama-offsets", requirePermission("iqama-times"), asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  assertOwnMosque(req, id);
  const { iqamaOffsets, iqamaTimes } = iqamaSettingsSchema.parse(req.body);
  await assertIqamaFits(id, { iqamaTimes });
  const mosque = await Mosque.findByIdAndUpdate(
    id,
    { $set: { iqamaOffsets, iqamaTimes } },
    { new: true, runValidators: true }
  ).select("iqamaOffsets iqamaTimes");
  if (!mosque) throw new HttpError(404, "Mosque not found");
  res.json({ mosqueId: id, iqamaOffsets: mosque.iqamaOffsets ?? null, iqamaTimes: mosque.iqamaTimes ?? null });
}));

adminRouter.get("/mosques/:id/jummah-times", requirePermission("jummah-times"), asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  assertOwnMosque(req, id);
  const mosque = await Mosque.findById(id).select("jummahSchedule jumuahTimes");
  if (!mosque) throw new HttpError(404, "Mosque not found");
  const legacyTimes = [mosque.jumuahTimes?.first, mosque.jumuahTimes?.second].filter(Boolean) as string[];
  res.json({
    mosqueId: id,
    jummahSchedule: mosque.jummahSchedule ?? (legacyTimes.length ? { allFridays: true, times: legacyTimes } : null)
  });
}));

adminRouter.put("/mosques/:id/jummah-times", requirePermission("jummah-times"), asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  assertOwnMosque(req, id);
  const body = jummahScheduleSchema.parse(req.body);
  const iqamaTimes = body.iqamaTimes?.filter(Boolean).length ? body.iqamaTimes : undefined;
  const jummahSchedule = {
    allFridays: body.allFridays,
    times: body.times,
    ...(iqamaTimes ? { iqamaTimes } : {}),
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

// --- Businesses (halal places and Muslim-owned services) ---------------------
// Main admins see every business; managers (and assistants with the permission) only
// the ones owned by their mosque. Existing places have no owner, so they stay admin-only.

function businessScope(req: AdminRequest) {
  const mine = scopedMosqueId(req);
  return mine ? { ownerMosqueId: new mongoose.Types.ObjectId(mine) } : {};
}

async function businessBody(req: AdminRequest) {
  const categories = await loadBusinessCategories();
  const data = businessData(businessSchema.parse(req.body), categories);
  const mine = scopedMosqueId(req);
  if (mine) return { ...data, ownerMosqueId: mine };
  if (data.ownerMosqueId) await assertMosqueExists(data.ownerMosqueId);
  return data;
}

adminRouter.get("/business-categories", requirePermission("businesses"), asyncHandler(async (req: AdminRequest, res) => {
  const { includeInactive } = z.object({ includeInactive: z.enum(["true", "false"]).optional() }).parse(req.query);
  const categories = await BusinessCategory.find(includeInactive === "true" && !scopedMosqueId(req) ? {} : { isActive: true })
    .sort({ section: 1, sortOrder: 1, "name.en": 1 });
  const counts = await HalalPlace.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
    { $match: { isActive: true, ...businessScope(req) } },
    { $unwind: "$categoryIds" },
    { $group: { _id: "$categoryIds", count: { $sum: 1 } } }
  ]);
  const countById = new Map(counts.map((entry) => [String(entry._id), entry.count]));
  res.json({ items: toJsonList(categories).map((category) => ({ ...category, businessCount: countById.get(String(category.id)) ?? 0 })) });
}));

adminRouter.get("/halal-places", requirePermission("businesses"), asyncHandler(async (req: AdminRequest, res) => {
  const query = pageQuery.extend({
    section: z.enum(["food", "other"]).optional(),
    categoryId: objectIdSchema.optional(),
    ownerMosqueId: objectIdSchema.optional(),
    active: z.enum(["true", "false"]).optional()
  }).parse(req.query);
  const conditions: Record<string, unknown>[] = [textSearch(query.search, ["name", "address", "city", "serviceCities", "descriptionHtml.en", "descriptionHtml.ru", "descriptionHtml.lt"])];
  if (query.section) {
    const ids = (await BusinessCategory.find({ section: query.section }).select("_id")).map((category) => category._id);
    conditions.push({ categoryIds: { $in: ids } });
  }
  if (query.categoryId) conditions.push({ categoryIds: new mongoose.Types.ObjectId(query.categoryId) });
  if (query.city) conditions.push({ $or: [{ city: query.city }, { serviceCities: query.city }, { serviceAllLithuania: true }] });
  if (query.ownerMosqueId && !scopedMosqueId(req)) conditions.push({ ownerMosqueId: new mongoose.Types.ObjectId(query.ownerMosqueId) });
  if (query.active) conditions.push({ isActive: query.active === "true" });
  const filter = { $and: [...conditions, businessScope(req)] };
  res.json(await paged(HalalPlace, filter, req, { sortOrder: 1, name: 1 }));
}));

adminRouter.post("/halal-places", requirePermission("businesses"), asyncHandler(async (req: AdminRequest, res) => {
  // New businesses stay out of the app until the owner signs consent.
  res.status(201).json(toJson(await HalalPlace.create({ ...await businessBody(req), consentStatus: "pending" })));
}));

adminRouter.get("/halal-places/:id", requirePermission("businesses"), asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  const item = await HalalPlace.findOne({ _id: id, ...businessScope(req) });
  if (!item) throw new HttpError(404, "Business not found");
  res.json(toJson(item));
}));

adminRouter.put("/halal-places/:id", requirePermission("businesses"), asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  const data = await businessBody(req);
  const item = await HalalPlace.findOneAndUpdate({ _id: id, ...businessScope(req) }, setAndUnset(data, clearableBusinessFields), { new: true, runValidators: true });
  if (!item) throw new HttpError(404, "Business not found");
  res.json(toJson(item));
}));

adminRouter.delete("/halal-places/:id", requirePermission("businesses"), asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  const item = await HalalPlace.findOneAndUpdate({ _id: id, ...businessScope(req) }, { isActive: false }, { new: true });
  if (!item) throw new HttpError(404, "Business not found");
  res.json(toJson(item));
}));

// Owner consent: sign in person here, or create a private link the owner signs at /sign/:token.

async function scopedBusiness(req: AdminRequest) {
  const { id } = idParams.parse(req.params);
  const place = await HalalPlace.findOne({ _id: id, ...businessScope(req) });
  if (!place) throw new HttpError(404, "Business not found");
  return place;
}

adminRouter.get("/halal-places/:id/consent", requirePermission("businesses"), asyncHandler(async (req: AdminRequest, res) => {
  const place = await scopedBusiness(req);
  const { lang } = z.object({ lang: langSchema.optional() }).parse(req.query);
  const [record, link] = await Promise.all([
    BusinessConsent.findOne({ businessId: place._id, status: { $in: ["signed", "withdrawn"] } }).sort({ signedAt: -1 }),
    BusinessConsent.findOne({ businessId: place._id, status: "pending", expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 })
  ]);
  res.json({
    status: place.consentStatus ?? null,
    record: record ? consentRecordJson(record, true) : null,
    openLink: link ? { createdAt: link.createdAt, expiresAt: link.expiresAt } : null,
    text: consentText(consentBusiness(place), normalizeLang(lang))
  });
}));

adminRouter.post("/halal-places/:id/consent/link", requirePermission("businesses"), asyncHandler(async (req: AdminRequest, res) => {
  const place = await scopedBusiness(req);
  if (!place.isActive) throw new HttpError(400, "Show this business again before asking for consent.");
  // A new link replaces any earlier one.
  await BusinessConsent.updateMany(
    { businessId: place._id, status: "pending" },
    { $set: { status: "cancelled" }, $unset: { tokenHash: 1, expiresAt: 1 } }
  );
  const token = newConsentToken();
  const expiresAt = new Date(Date.now() + CONSENT_LINK_DAYS * 24 * 60 * 60 * 1000);
  await BusinessConsent.create({ businessId: place._id, status: "pending", method: "link", tokenHash: hashConsentToken(token), expiresAt, createdBy: req.admin?.id });
  res.status(201).json({ token, expiresAt });
}));

adminRouter.post("/halal-places/:id/consent/sign", requirePermission("businesses"), asyncHandler(async (req: AdminRequest, res) => {
  const place = await scopedBusiness(req);
  const body = consentSignSchema.parse(req.body);
  const record = await signConsent({ place, body, method: "in_person", ip: req.ip, userAgent: req.get("user-agent"), adminId: req.admin?.id });
  res.status(201).json(consentRecordJson(record!, false));
}));

adminRouter.post("/halal-places/:id/consent/withdraw", requirePermission("businesses"), asyncHandler(async (req: AdminRequest, res) => {
  const place = await scopedBusiness(req);
  const record = await BusinessConsent.findOneAndUpdate(
    { businessId: place._id, status: "signed" },
    { $set: { status: "withdrawn", withdrawnAt: new Date(), withdrawnBy: req.admin?.id } },
    { sort: { signedAt: -1 }, new: true }
  );
  if (!record) throw new HttpError(400, "This business has no signed consent to withdraw.");
  await BusinessConsent.updateMany(
    { businessId: place._id, status: "pending" },
    { $set: { status: "cancelled" }, $unset: { tokenHash: 1, expiresAt: 1 } }
  );
  await HalalPlace.updateOne({ _id: place._id }, { $set: { consentStatus: "withdrawn" } });
  res.json({ status: "withdrawn" });
}));

// --- Announcements ------------------------------------------------------------

const clearableAnnouncementFields = [
  "eventDate", "endDate", "locationMosqueId", "outsideLocation", "reminderTime", "classSchedule",
  "excerpt", "category", "detailTags", "displayOrder", "visibleFrom", "visibleUntil"
] as const;

/** Mongoose ignores `undefined` in updates, so cleared optional fields are unset explicitly. */
function announcementUpdate(data: ReturnType<typeof announcementData>) {
  const $set: Record<string, unknown> = {};
  const $unset: Record<string, ""> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined) $set[key] = value;
    else if ((clearableAnnouncementFields as readonly string[]).includes(key)) $unset[key] = "";
  }
  return Object.keys($unset).length ? { $set, $unset } : { $set };
}

/** Users who were just notified don't also need today's reminder a few seconds later. */
function skipTodaysReminder(item: InstanceType<typeof Announcement>) {
  const due = reminderDue(item, new Date());
  if (due) item.lastReminderKey = due.key;
}

async function publishPushIfNeeded(item: InstanceType<typeof Announcement>) {
  if (item.status !== "published" || !item.sendPushOnPublish || item.pushSentAt) return 0;
  const recipients = await sendAnnouncementPush(item);
  item.pushSentAt = new Date();
  skipTodaysReminder(item);
  await item.save();
  return recipients;
}

adminRouter.get("/announcements", requirePermission("announcements"), asyncHandler(async (req: AdminRequest, res) => {
  await removeExpiredAnnouncements();
  const query = pageQuery.extend({ kind: z.enum(["general", "class"]).optional() }).parse(req.query);
  const filter: Record<string, unknown> = { ...textSearch(query.search, ["title.en", "title.ru", "title.lt"]) };
  if (query.status) filter.status = query.status;
  if (query.mosqueId) filter.mosqueIds = query.mosqueId;
  if (query.kind === "class") filter.kind = "class";
  if (query.kind === "general") filter.kind = { $ne: "class" };
  const result = await paged(Announcement, { ...filter, ...audienceScope(req) }, req, { isPinned: -1, createdAt: -1 }, ["lastReminderKey"]);
  res.json({ ...result, items: result.items.map((item: Record<string, unknown>) => withClassOverview(item)) });
}));

/** Adds what the admin panel shows for a class: real status, next session and the coming class days. */
function withClassOverview(item: Record<string, unknown>, now = new Date()) {
  const scheduled = item as unknown as ScheduledAnnouncement;
  if (item.kind !== "class" || !scheduled.classSchedule) return item;
  const today = localParts(now).date;
  const cancelled = new Set((scheduled.cancelledDates ?? []).map((entry) => entry.date));
  return {
    ...item,
    classStatus: classIsOver(scheduled, today) ? "ended" : effectiveClassStatus(scheduled, today),
    nextSession: nextClassSession(scheduled, now),
    upcomingDays: classIsOver(scheduled, today) ? [] : upcomingClassDays(scheduled.classSchedule, today, 10).map((date) => ({
      date,
      cancelled: cancelled.has(date),
      paused: !cancelled.has(date) && !classMeetsOn(scheduled, date, today)
    }))
  };
}

adminRouter.post("/announcements", requirePermission("announcements"), asyncHandler(async (req: AdminRequest, res) => {
  const item = await Announcement.create(scopeAudience(req, announcementData(announcementSchema.parse(req.body))));
  const recipients = await publishPushIfNeeded(item);
  res.status(201).json({ ...toJson(item), recipients });
}));

adminRouter.put("/announcements/:id", requirePermission("announcements"), asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  const existing = await Announcement.findOne({ _id: id, ...audienceScope(req) }).select("kind");
  if (!existing) throw new HttpError(404, "Announcement not found");
  const data = scopeAudience(req, announcementData(announcementSchema.parse(req.body)));
  if ((existing.kind ?? "general") !== data.kind) throw new HttpError(400, "The type of an announcement can't be changed", "KIND_LOCKED");
  const item = await Announcement.findOneAndUpdate({ _id: id, ...audienceScope(req) }, announcementUpdate(data), { new: true, runValidators: true });
  if (!item) throw new HttpError(404, "Announcement not found");
  const recipients = await publishPushIfNeeded(item);
  res.json({ ...toJson(item), recipients });
}));

adminRouter.delete("/announcements/:id", requirePermission("announcements"), asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  const item = await Announcement.findOneAndDelete({ _id: id, ...audienceScope(req) });
  if (!item) throw new HttpError(404, "Announcement not found");
  res.json(toJson(item));
}));

// Weekly class actions. Each change is pushed to users when the class is published.

async function findClass(req: AdminRequest) {
  const { id } = idParams.parse(req.params);
  const item = await Announcement.findOne({ _id: id, kind: "class", ...audienceScope(req) });
  if (!item || !item.classSchedule) throw new HttpError(404, "Class not found");
  return item;
}

async function notifyClassChange(item: InstanceType<typeof Announcement>, reason: Parameters<typeof sendAnnouncementPush>[1], date?: string) {
  if (item.status !== "published") return { announcement: withClassOverview(toJson(item) as Record<string, unknown>), recipients: 0 };
  const recipients = await sendAnnouncementPush(item, reason, { date });
  if (reason === "session-restored" || reason === "class-resumed") {
    skipTodaysReminder(item);
    await item.save();
  }
  return { announcement: withClassOverview(toJson(item) as Record<string, unknown>), recipients };
}

const classDateBody = z.object({ date: dateOnlySchema });

adminRouter.post("/announcements/:id/cancel-date", requirePermission("announcements"), asyncHandler(async (req: AdminRequest, res) => {
  const item = await findClass(req);
  const { date } = classDateBody.parse(req.body);
  const today = localParts(new Date()).date;
  if (date < today) throw new HttpError(400, "That day has already passed", "DATE_PASSED");
  if (!isClassDay(item.classSchedule!, date)) throw new HttpError(400, "The class doesn't meet on that day", "NOT_A_CLASS_DAY");
  if (item.cancelledDates.some((cancelled) => cancelled.date === date)) throw new HttpError(409, "That day is already cancelled", "ALREADY_CANCELLED");
  item.cancelledDates.push({ date, cancelledAt: new Date() });
  item.cancelledDates.sort((left, right) => left.date.localeCompare(right.date));
  await item.save();
  res.json(await notifyClassChange(item, "session-cancelled", date));
}));

adminRouter.post("/announcements/:id/restore-date", requirePermission("announcements"), asyncHandler(async (req: AdminRequest, res) => {
  const item = await findClass(req);
  const { date } = classDateBody.parse(req.body);
  if (date < localParts(new Date()).date) throw new HttpError(400, "That day has already passed", "DATE_PASSED");
  if (!item.cancelledDates.some((cancelled) => cancelled.date === date)) throw new HttpError(404, "That day isn't cancelled");
  item.cancelledDates = item.cancelledDates.filter((cancelled) => cancelled.date !== date);
  await item.save();
  res.json(await notifyClassChange(item, "session-restored", date));
}));

adminRouter.post("/announcements/:id/pause", requirePermission("announcements"), asyncHandler(async (req: AdminRequest, res) => {
  const item = await findClass(req);
  const { until } = z.object({ until: dateOnlySchema.optional().or(z.literal("")) }).parse(req.body);
  if (item.classStatus === "ended") throw new HttpError(400, "This course has already been cancelled", "CLASS_ENDED");
  if (until && until <= localParts(new Date()).date) throw new HttpError(400, "The return date must be in the future", "DATE_PASSED");
  item.classStatus = "paused";
  item.pausedUntil = until || undefined;
  await item.save();
  res.json(await notifyClassChange(item, "class-paused", until || undefined));
}));

adminRouter.post("/announcements/:id/resume", requirePermission("announcements"), asyncHandler(async (req: AdminRequest, res) => {
  const item = await findClass(req);
  if (item.classStatus === "active") throw new HttpError(400, "The class is already running", "CLASS_ACTIVE");
  item.classStatus = "active";
  item.pausedUntil = undefined;
  await item.save();
  res.json(await notifyClassChange(item, "class-resumed"));
}));

adminRouter.post("/announcements/:id/end", requirePermission("announcements"), asyncHandler(async (req: AdminRequest, res) => {
  const item = await findClass(req);
  if (item.classStatus === "ended") throw new HttpError(400, "This course has already been cancelled", "CLASS_ENDED");
  item.classStatus = "ended";
  item.pausedUntil = undefined;
  await item.save();
  res.json(await notifyClassChange(item, "class-ended"));
}));

// --- Events -------------------------------------------------------------------

async function eventWithAttendeeCount(event: unknown) {
  const item = toJson(event) as Record<string, unknown>;
  const attendeeCount = await EventAttendance.countDocuments({ eventId: item.id, isActive: true });
  return { ...item, attendeeCount };
}

adminRouter.get("/events", requirePermission("events"), asyncHandler(async (req: AdminRequest, res) => {
  const query = pageQuery.parse(req.query);
  const filter: Record<string, unknown> = { ...textSearch(query.search, ["title.en", "title.ru", "title.lt"]), ...audienceScope(req) };
  if (query.status) filter.status = query.status;
  if (query.mosqueId && !scopedMosqueId(req)) filter.mosqueIds = query.mosqueId;
  const skip = (query.page - 1) * query.pageSize;
  const [items, total] = await Promise.all([
    Event.find(filter).sort({ isPinned: -1, eventDate: 1, createdAt: -1 }).skip(skip).limit(query.pageSize),
    Event.countDocuments(filter)
  ]);
  res.json({ items: await Promise.all(items.map(eventWithAttendeeCount)), total, page: query.page, pageSize: query.pageSize });
}));

adminRouter.post("/events", requirePermission("events"), asyncHandler(async (req: AdminRequest, res) => {
  const item = await Event.create(scopeAudience(req, eventData(eventSchema.parse(req.body))));
  res.status(201).json(await eventWithAttendeeCount(item));
}));

adminRouter.get("/events/:id", requirePermission("events"), asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  const item = await Event.findOne({ _id: id, ...audienceScope(req) });
  if (!item) throw new HttpError(404, "Event not found");
  res.json(await eventWithAttendeeCount(item));
}));

adminRouter.put("/events/:id", requirePermission("events"), asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  const item = await Event.findOneAndUpdate(
    { _id: id, ...audienceScope(req) },
    scopeAudience(req, eventData(eventSchema.parse(req.body))),
    { new: true, runValidators: true }
  );
  if (!item) throw new HttpError(404, "Event not found");
  res.json(await eventWithAttendeeCount(item));
}));

adminRouter.delete("/events/:id", requirePermission("events"), asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  const item = await Event.findOneAndDelete({ _id: id, ...audienceScope(req) });
  if (!item) throw new HttpError(404, "Event not found");
  await EventAttendance.updateMany({ eventId: id }, { isActive: false, cancelledAt: new Date() });
  res.json(toJson(item));
}));

adminRouter.get("/events/:id/attendees", requirePermission("events"), asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  if (!(await Event.exists({ _id: id, ...audienceScope(req) }))) throw new HttpError(404, "Event not found");
  const query = pageQuery.parse(req.query);
  const skip = (query.page - 1) * query.pageSize;
  const filter = { eventId: id, isActive: true };
  const [items, total] = await Promise.all([
    EventAttendance.find(filter).sort({ joinedAt: -1 }).skip(skip).limit(query.pageSize),
    EventAttendance.countDocuments(filter)
  ]);
  res.json({ items: toJsonList(items), total, page: query.page, pageSize: query.pageSize });
}));

// --- Notifications ------------------------------------------------------------

adminRouter.get("/notifications", requirePermission("notifications"), asyncHandler(async (req: AdminRequest, res) => {
  const query = pageQuery.parse(req.query);
  const filter: Record<string, unknown> = { ...textSearch(query.search, ["title.en", "title.ru", "title.lt", "description.en", "description.ru", "description.lt"]) };
  if (query.mosqueId) filter.mosqueIds = query.mosqueId;
  res.json(await paged(Notification, { ...filter, ...audienceScope(req) }, req, { createdAt: -1 }));
}));

adminRouter.post("/notifications", requirePermission("notifications"), asyncHandler(async (req: AdminRequest, res) => {
  const notification = await Notification.create(scopeAudience(req, notificationData(notificationSchema.parse(req.body))));
  let recipients = 0;
  if (!notification.repeatEnabled) recipients = await recordNotificationDelivery(notification);
  res.status(201).json({ notification: toJson(notification), recipients });
}));

adminRouter.put("/notifications/:id", requirePermission("notifications"), asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  const notification = await Notification.findOneAndUpdate(
    { _id: id, ...audienceScope(req) },
    scopeAudience(req, notificationData(notificationSchema.parse(req.body))),
    { new: true, runValidators: true }
  );
  if (!notification) throw new HttpError(404, "Notification not found");
  res.json(toJson(notification));
}));

adminRouter.post("/notifications/:id/resend", requirePermission("notifications"), asyncHandler(async (req: AdminRequest, res) => {
  const { id } = idParams.parse(req.params);
  const notification = await Notification.findOne({ _id: id, ...audienceScope(req) });
  if (!notification) throw new HttpError(404, "Notification not found");
  const recipients = await recordNotificationDelivery(notification);
  res.json({ notification: toJson(notification), recipients });
}));

// ---------------------------------------------------------------------------
// Main admin only. Anything registered below this line is unreachable for
// managers and assistants (default deny).
// ---------------------------------------------------------------------------

adminRouter.use(requireRole("admin"));

adminRouter.post("/mosques", asyncHandler(async (req, res) => {
  res.status(201).json(toJson(await Mosque.create(mosqueData(mosqueSchema.parse(req.body)))));
}));

adminRouter.post("/mosques/:id/reactivate", asyncHandler(async (req, res) => {
  const { id } = idParams.parse(req.params);
  const mosque = await Mosque.findByIdAndUpdate(id, { isActive: true }, { new: true });
  if (!mosque) throw new HttpError(404, "Mosque not found");
  res.json(toJson(mosque));
}));

adminRouter.delete("/mosques/:id", asyncHandler(async (req, res) => {
  const { id } = idParams.parse(req.params);
  const mosque = await Mosque.findByIdAndUpdate(id, { isActive: false }, { new: true });
  if (!mosque) throw new HttpError(404, "Mosque not found");
  res.json(toJson(mosque));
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
    res.json(await paged(model, filter, req as AdminRequest, sort));
  }));

  adminRouter.post(path, asyncHandler(async (req, res) => {
    res.status(201).json(toJson(await model.create(schema.parse(req.body))));
  }));

  adminRouter.get(`${path}/:id`, asyncHandler(async (req, res) => {
    const { id } = idParams.parse(req.params);
    const item = await model.findById(id);
    if (!item) throw new HttpError(404, "Item not found");
    res.json(toJson(item));
  }));

  adminRouter.put(`${path}/:id`, asyncHandler(async (req, res) => {
    const { id } = idParams.parse(req.params);
    const item = await model.findByIdAndUpdate(id, schema.parse(req.body), { new: true, runValidators: true });
    if (!item) throw new HttpError(404, "Item not found");
    res.json(toJson(item));
  }));

  // Halal places and quiz questions are soft-deleted.
  adminRouter.delete(`${path}/:id`, asyncHandler(async (req, res) => {
    const { id } = idParams.parse(req.params);
    const item = await model.findByIdAndUpdate(id, { isActive: false }, { new: true });
    if (!item) throw new HttpError(404, "Item not found");
    res.json(toJson(item));
  }));
}


// --- Business categories (create/edit/delete: main admin only) ---------------

const businessCategorySchema = z.object({
  name: trilingualStringSchema.transform((name) => ({ en: name.en.trim(), ru: name.ru.trim(), lt: name.lt.trim() })),
  sortOrder: z.preprocess((value) => value === "" || value == null ? undefined : value, z.coerce.number().int().optional())
});

/** Rejects a name already used by another active category (any language, ignoring case). */
async function assertUniqueCategoryName(name: { en: string; ru: string; lt: string }, exceptId?: string) {
  const existing = await BusinessCategory.findOne({
    isActive: true,
    ...(exceptId ? { _id: { $ne: exceptId } } : {}),
    $or: (["en", "ru", "lt"] as const).map((lang) => ({ [`name.${lang}`]: exactCaseInsensitiveRegex(name[lang]) }))
  });
  if (existing) throw new HttpError(409, `A category called "${existing.name.en}" already exists`, "DUPLICATE_CATEGORY");
}

adminRouter.post("/business-categories", asyncHandler(async (req, res) => {
  const body = businessCategorySchema.parse(req.body);
  await assertUniqueCategoryName(body.name);
  // The Food tab is a fixed set; every new category is a service in the "Others" tab, added at the end.
  const last = await BusinessCategory.findOne({ section: "other" }).sort({ sortOrder: -1 }).select("sortOrder");
  const category = await BusinessCategory.create({ ...body, section: "other", sortOrder: body.sortOrder ?? (last ? last.sortOrder + 1 : 0) });
  res.status(201).json(toJson(category));
}));

adminRouter.put("/business-categories/:id", asyncHandler(async (req, res) => {
  const { id } = idParams.parse(req.params);
  const body = businessCategorySchema.parse(req.body);
  await assertUniqueCategoryName(body.name, id);
  const category = await BusinessCategory.findByIdAndUpdate(
    id,
    { $set: { name: body.name, isActive: true, ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}) } },
    { new: true, runValidators: true }
  );
  if (!category) throw new HttpError(404, "Category not found");
  res.json(toJson(category));
}));

adminRouter.delete("/business-categories/:id", asyncHandler(async (req, res) => {
  const { id } = idParams.parse(req.params);
  const category = await BusinessCategory.findById(id);
  if (!category) throw new HttpError(404, "Category not found");
  if (category.section === "food") throw new HttpError(400, "Food categories are fixed and can't be deleted. You can rename them.", "FIXED_CATEGORY");
  const inUse = await HalalPlace.countDocuments({ categoryIds: category._id, isActive: true });
  if (inUse) throw new HttpError(409, `${inUse} active business(es) still use this category. Move them to another category first.`, "CATEGORY_IN_USE");
  category.isActive = false;
  await category.save();
  res.json(toJson(category));
}));
crudRoutes("/quiz-questions", QuizQuestion, quizSchema, ["question.en", "question.ru", "explanation.en", "explanation.ru"], { createdAt: -1 });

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
  const businessCategories = await loadBusinessCategories();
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
  const parsed: Array<{ type: z.infer<typeof individualImportTypeSchema>; item: unknown; row: number }> = [];
  const errors: Array<{ row: number; message: string }> = [];
  body.rows.forEach((row, index) => {
    try {
      const rowType = isCombinedImport
        ? individualImportTypeSchema.parse(importText(row, "dataType"))
        : individualImportTypeSchema.parse(body.type);
      parsed.push({ type: rowType, item: parseImportRow(rowType, row, mosquesByName, businessCategories), row: index + 2 });
    } catch (error) {
      const message = error instanceof z.ZodError
        ? error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")
        : error instanceof Error ? error.message : "Invalid row";
      errors.push({ row: index + 2, message });
    }
  });
  if (errors.length) return res.status(400).json({ message: "CSV validation failed", errors });

  // Check IQama times against timetables per mosque before anything is written.
  const iqamaChanges = new Map<string, { iqamaTimes?: Partial<Record<PrayerKey, string>>; rows: TimetableRow[]; firstRow: number }>();
  for (const entry of parsed) {
    if (entry.type !== "iqama-times" && entry.type !== "prayer-times") continue;
    const item = entry.item as { mosqueId: string; iqamaTimes?: Partial<Record<PrayerKey, string>>; date?: string; times?: TimetableRow["times"] };
    const change = iqamaChanges.get(item.mosqueId) ?? { rows: [], firstRow: entry.row };
    if (entry.type === "iqama-times") change.iqamaTimes = item.iqamaTimes ?? {};
    else change.rows.push({ date: item.date!, times: item.times! });
    iqamaChanges.set(item.mosqueId, change);
  }
  for (const [mosqueId, change] of iqamaChanges) {
    try {
      await assertIqamaFits(mosqueId, change);
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      const name = mosques.find((mosque) => String(mosque._id) === mosqueId)?.name ?? mosqueId;
      return res.status(400).json({ message: "CSV validation failed", errors: [{ row: change.firstRow, message: `${name}: ${error.message}` }] });
    }
  }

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
        ? await HalalPlace.updateOne(filter, setAndUnset(item, clearableBusinessFields), { upsert: true, runValidators: true })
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
