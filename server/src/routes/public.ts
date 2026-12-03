import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { Announcement } from "../models/Announcement.js";
import { announcementVisibilityConditions, compareAnnouncements } from "../utils/announcementFeed.js";
import { athanTime } from "../utils/iqamaRules.js";
import { effectiveClassStatus, localParts, nextClassSession, type ScheduledAnnouncement } from "../utils/classSchedule.js";
import { Event } from "../models/Event.js";
import { EventAttendance } from "../models/EventAttendance.js";
import { HalalPlace } from "../models/HalalPlace.js";
import { BusinessConsent } from "../models/BusinessConsent.js";
import { consentBusiness, consentSignSchema, signConsent } from "../services/businessConsent.js";
import { consentText, consentVisibleCondition, hashConsentToken } from "../utils/consent.js";
import { BusinessCategory } from "../models/BusinessCategory.js";
import { Mosque } from "../models/Mosque.js";
import { MosquePrayerTime } from "../models/MosquePrayerTime.js";
import { Notification } from "../models/Notification.js";
import { PushRegistration } from "../models/PushRegistration.js";
import { QuizQuestion } from "../models/QuizQuestion.js";
import { QuizSeen } from "../models/QuizSeen.js";
import { asyncHandler, HttpError } from "../utils/http.js";
import { dateOnlySchema, langSchema, normalizeLang, objectIdSchema } from "../utils/validation.js";
import { toJson, toJsonList } from "../utils/serialize.js";
import { removeExpiredAnnouncements } from "../services/announcementMaintenance.js";
import { communityFeedQuerySchema, communityMosqueFilter, exactCaseInsensitiveRegex } from "../utils/community.js";

export const publicRouter = Router();

type Lang = "en" | "ru" | "lt";
type LocalizedStringLike = string | Partial<Record<Lang, string>>;
type LocalizedOptionsLike = string[] | Partial<Record<Lang, string[]>>;

export function localizedText(value: LocalizedStringLike | undefined, lang: Lang) {
  if (!value) return "";
  if (typeof value === "string") return value;
  return value[lang] || value.en || "";
}

function localizedOptions(value: LocalizedOptionsLike | undefined, lang: Lang) {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  return value[lang] || value.en || [];
}

export function serializeAnnouncement(doc: unknown, lang: Lang, now = new Date()) {
  const { lastReminderKey: _internal, ...item } = toJson(doc) as Record<string, unknown>;
  const { excerpt, category, detailTags, ...rest } = item;
  const localizedExcerpt = excerpt ? localizedText(excerpt as LocalizedStringLike, lang) : "";
  const localizedCategory = category ? localizedText(category as LocalizedStringLike, lang) : "";
  const localizedTags = Array.isArray(detailTags)
    ? detailTags.map((tag) => localizedText(tag as LocalizedStringLike, lang)).filter(Boolean)
    : [];
  const base = {
    ...rest,
    kind: (item.kind as string | undefined) ?? "general",
    title: localizedText(item.title as LocalizedStringLike, lang),
    descriptionHtml: localizedText(item.descriptionHtml as LocalizedStringLike, lang),
    // TV fields are omitted when empty so the TV can use its own fallbacks.
    ...(localizedExcerpt ? { excerpt: localizedExcerpt } : {}),
    ...(localizedCategory ? { category: localizedCategory } : {}),
    ...(localizedTags.length ? { detailTags: localizedTags } : {}),
    lang
  };
  if (base.kind !== "class") {
    const { classStatus: _status, cancelledDates: _cancelled, ...general } = base as Record<string, unknown>;
    return general;
  }
  const scheduled = item as unknown as ScheduledAnnouncement;
  const today = localParts(now).date;
  return {
    ...base,
    classStatus: effectiveClassStatus(scheduled, today),
    cancelledDates: (scheduled.cancelledDates ?? []).filter((cancelled) => cancelled.date >= today).map((cancelled) => cancelled.date),
    nextSession: nextClassSession(scheduled, now)
  };
}

/** Published, inside its visibility window, not a past event, not a finished course. */
function publicAnnouncementFilter(now: Date) {
  return { status: "published", ...activeClassFilter(now), $and: announcementVisibilityConditions(now) };
}

/** Courses that are cancelled or past their last day are no longer shown in the app. */
function activeClassFilter(now: Date) {
  const today = localParts(now).date;
  return {
    $nor: [
      { kind: "class", classStatus: "ended" },
      { kind: "class", "classSchedule.endDate": { $lt: today } }
    ]
  };
}

type PublicCategory = { id: string; name: LocalizedStringLike; section: "food" | "other"; sortOrder: number };

async function activeBusinessCategories(): Promise<PublicCategory[]> {
  const categories = await BusinessCategory.find({ isActive: true }).sort({ section: 1, sortOrder: 1, "name.en": 1 }).lean();
  return categories.map((category) => ({ id: String(category._id), name: category.name, section: category.section, sortOrder: category.sortOrder }));
}

function serializeHalalPlace(doc: unknown, lang: Lang, categories: PublicCategory[] = []) {
  const item = toJson(doc) as Record<string, unknown>;
  const ids = ((item.categoryIds as unknown[] | undefined) ?? []).map(String);
  const own = categories.filter((category) => ids.includes(category.id));
  const { ownerMosqueId: _owner, consentStatus: _consent, ...rest } = item;
  return {
    ...rest,
    categoryIds: own.map((category) => category.id),
    categories: own.map((category) => ({ id: category.id, name: localizedText(category.name, lang), section: category.section })),
    sections: (["food", "other"] as const).filter((section) => own.some((category) => category.section === section)),
    locationType: item.locationType ?? "shop",
    descriptionHtml: localizedText(item.descriptionHtml as LocalizedStringLike, lang)
  };
}

function serializeQuizQuestion(doc: Record<string, unknown>, lang: Lang) {
  return {
    id: String(doc._id),
    question: localizedText(doc.question as LocalizedStringLike, lang),
    options: localizedOptions(doc.options as LocalizedOptionsLike, lang),
    correctIndex: doc.correctIndex,
    explanation: localizedText(doc.explanation as LocalizedStringLike, lang),
    category: doc.category
  };
}

function serializeNotification(doc: unknown, lang: Lang) {
  const item = toJson(doc) as Record<string, unknown>;
  return {
    ...item,
    title: localizedText(item.title as LocalizedStringLike, lang),
    description: localizedText(item.description as LocalizedStringLike, lang),
    dismissible: item.isDismissLocked !== true,
    lang
  };
}

export async function serializeEvent(doc: unknown, lang: Lang, deviceId?: string) {
  const item = toJson(doc) as Record<string, unknown>;
  const eventId = String(item.id);
  const [attendeeCount, attendance] = await Promise.all([
    EventAttendance.countDocuments({ eventId, isActive: true }),
    deviceId ? EventAttendance.findOne({ eventId, deviceId, isActive: true }).select("_id") : null
  ]);
  return {
    ...item,
    title: localizedText(item.title as LocalizedStringLike, lang),
    descriptionHtml: localizedText(item.descriptionHtml as LocalizedStringLike, lang),
    attendeeCount,
    joined: Boolean(attendance),
    isFull: typeof item.capacity === "number" && attendeeCount >= item.capacity,
    lang
  };
}

function shuffle<T>(items: T[]) {
  return [...items].sort(() => Math.random() - 0.5);
}

publicRouter.get("/health", (_req, res) => {
  res.json({ ok: true, service: "jumuah-api" });
});

/** Old one-string descriptions are returned as-is; { en, ru, lt } ones in the requested language (English fallback). */
export function serializeMosque(mosque: Record<string, unknown>, lang: Lang) {
  const { descriptionHtml, donation, ...rest } = mosque;
  const note = (donation as { note?: LocalizedStringLike } | undefined)?.note;
  const localizedNote = note ? localizedText(note, lang) : "";
  return {
    ...rest,
    ...(descriptionHtml != null ? { descriptionHtml: localizedText(descriptionHtml as LocalizedStringLike, lang) } : {}),
    ...(donation ? { donation: { ...(donation as Record<string, unknown>), ...(localizedNote ? { note: localizedNote } : { note: undefined }) } } : {}),
    timezone: (mosque.timezone as string | undefined) || "Europe/Vilnius"
  };
}

publicRouter.get("/locations/mosques", asyncHandler(async (req, res) => {
  const query = z.object({ city: z.string().trim().min(1).optional(), lang: langSchema.optional() }).parse(req.query);
  const filter: Record<string, unknown> = { isActive: true };
  if (query.city) filter.city = exactCaseInsensitiveRegex(query.city);
  const mosques = await Mosque.find(filter).sort({ sortOrder: 1, name: 1 });
  const lang = normalizeLang(query.lang);
  res.json(toJsonList(mosques).map((mosque) => serializeMosque(mosque as Record<string, unknown>, lang)));
}));

/** Days without a fixed time (stored as "--:--" by older imports) omit that prayer instead of sending a placeholder. */
function withoutMissingTimes(row: Record<string, unknown>) {
  const times = Object.fromEntries(Object.entries((row.times ?? {}) as Record<string, string>).filter(([, value]) => athanTime(value)));
  return { ...row, times };
}

publicRouter.get("/locations/mosques/:id/prayer-times", asyncHandler(async (req, res) => {
  const params = z.object({ id: objectIdSchema }).parse(req.params);
  const query = z.object({ from: dateOnlySchema, to: dateOnlySchema }).parse(req.query);
  const items = await MosquePrayerTime.find({
    mosqueId: params.id,
    date: { $gte: query.from, $lte: query.to }
  }).sort({ date: 1 });
  res.json(toJsonList(items).map(withoutMissingTimes));
}));

publicRouter.get("/locations/halal", asyncHandler(async (req, res) => {
  const query = z.object({
    lang: langSchema.optional(),
    category: z.enum(["restaurant", "grocery", "fast_food", "supermarket_halal"]).optional(),
    foodCategory: z.string().trim().min(1).optional(),
    country: z.string().trim().min(1).optional(),
    city: z.string().trim().min(1).optional(),
    // New app: "food" tab, "other" tab, or everything. Without it the old (Food-only) response is kept.
    section: z.enum(["food", "other", "all"]).optional(),
    categoryId: objectIdSchema.optional()
  }).parse(req.query);
  const categories = await activeBusinessCategories();
  const conditions: Record<string, unknown>[] = [{ isActive: true }, consentVisibleCondition()];
  const inSection = (section: "food" | "other") => ({
    categoryIds: { $in: categories.filter((category) => category.section === section).map((category) => new mongoose.Types.ObjectId(category.id)) }
  });
  if (query.section === "food" || query.section === "other") conditions.push(inSection(query.section));
  if (!query.section && !query.categoryId) {
    // Shipped app: only map-able Food places, exactly as before.
    conditions.push({ $or: [inSection("food"), { category: { $exists: true } }] }, { lat: { $ne: null } }, { lng: { $ne: null } });
  }
  if (query.categoryId) conditions.push({ categoryIds: new mongoose.Types.ObjectId(query.categoryId) });
  if (query.category) conditions.push({ category: query.category });
  if (query.foodCategory) conditions.push({ foodCategories: query.foodCategory });
  if (query.country) conditions.push({ country: query.country });
  if (query.city) conditions.push({ $or: [{ city: query.city }, { serviceCities: query.city }, { serviceAllLithuania: true }] });
  const places = await HalalPlace.find({ $and: conditions }).sort({ sortOrder: 1, name: 1 });
  const lang = normalizeLang(query.lang);
  res.json(places.map((place) => serializeHalalPlace(place, lang, categories)));
}));

publicRouter.get("/locations/business-categories", asyncHandler(async (req, res) => {
  const query = z.object({ lang: langSchema.optional(), section: z.enum(["food", "other"]).optional() }).parse(req.query);
  const lang = normalizeLang(query.lang);
  const categories = (await activeBusinessCategories()).filter((category) => !query.section || category.section === query.section);
  const counts = await HalalPlace.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
    { $match: { isActive: true, ...consentVisibleCondition() } },
    { $unwind: "$categoryIds" },
    { $group: { _id: "$categoryIds", count: { $sum: 1 } } }
  ]);
  const countById = new Map(counts.map((entry) => [String(entry._id), entry.count]));
  res.json(categories.map((category) => ({
    id: category.id,
    name: localizedText(category.name, lang),
    section: category.section,
    businessCount: countById.get(category.id) ?? 0
  })));
}));

publicRouter.get("/locations/halal/categories", asyncHandler(async (_req, res) => {
  const categories = await HalalPlace.distinct("foodCategories", {
    isActive: true,
    category: { $in: ["restaurant", "fast_food"] },
    ...consentVisibleCondition()
  });
  res.json(categories.filter(Boolean).sort((a, b) => a.localeCompare(b)));
}));

// --- Business owner consent (signing link) -------------------------------------
// The admin panel creates a private link; the owner opens it at /sign/:token and signs.

const consentTokenParams = z.object({ token: z.string().min(20).max(100) });

async function openConsentLink(token: string) {
  const link = await BusinessConsent.findOne({ tokenHash: hashConsentToken(token), status: "pending" });
  if (!link) throw new HttpError(404, "This link is not valid any more. It may have been used already.", "CONSENT_LINK_INVALID");
  if (!link.expiresAt || link.expiresAt < new Date()) throw new HttpError(410, "This link has expired. Ask for a new one.", "CONSENT_LINK_EXPIRED");
  const place = await HalalPlace.findOne({ _id: link.businessId, isActive: true });
  if (!place) throw new HttpError(404, "This business is no longer listed.", "CONSENT_LINK_INVALID");
  return { link, place };
}

publicRouter.get("/consent/:token", asyncHandler(async (req, res) => {
  const { token } = consentTokenParams.parse(req.params);
  const { lang } = z.object({ lang: langSchema.optional() }).parse(req.query);
  const { link, place } = await openConsentLink(token);
  const business = consentBusiness(place);
  res.json({
    business: { ...business, image: place.image },
    text: consentText(business, normalizeLang(lang)),
    expiresAt: link.expiresAt
  });
}));

publicRouter.post("/consent/:token", asyncHandler(async (req, res) => {
  const { token } = consentTokenParams.parse(req.params);
  const body = consentSignSchema.parse(req.body);
  const { link, place } = await openConsentLink(token);
  const record = await signConsent({ place, body, method: "link", link, ip: req.ip, userAgent: req.get("user-agent") });
  if (!record) throw new HttpError(409, "This link has just been used.", "CONSENT_LINK_INVALID");
  res.json({ signed: true, businessName: place.name, signedAt: record.signedAt });
}));

publicRouter.get("/community/announcements", asyncHandler(async (req, res) => {
  const query = communityFeedQuerySchema.parse(req.query);
  const lang = normalizeLang(query.lang);
  const now = new Date();
  await removeExpiredAnnouncements();
  const announcements = (await Announcement.find({
    mosqueIds: communityMosqueFilter(query.mosqueIds),
    ...publicAnnouncementFilter(now)
  })).sort(compareAnnouncements);
  res.json(announcements.map((announcement) => serializeAnnouncement(announcement, lang)));
}));

publicRouter.get("/community/announcements/:id", asyncHandler(async (req, res) => {
  const { id } = z.object({ id: objectIdSchema }).parse(req.params);
  const query = z.object({ mosqueId: objectIdSchema, lang: langSchema.optional() }).parse(req.query);
  const lang = normalizeLang(query.lang);
  await removeExpiredAnnouncements();
  const announcement = await Announcement.findOne({
    _id: id,
    mosqueIds: query.mosqueId,
    ...publicAnnouncementFilter(new Date())
  });
  if (!announcement) throw new HttpError(404, "Announcement not found");
  res.json(serializeAnnouncement(announcement, lang));
}));

publicRouter.get("/community/events", asyncHandler(async (req, res) => {
  const query = communityFeedQuerySchema.parse(req.query);
  const now = new Date();
  const events = await Event.find({
    status: "published",
    mosqueIds: communityMosqueFilter(query.mosqueIds),
    $or: [
      { endDate: { $gt: now } },
      { endDate: { $exists: false }, eventDate: { $gte: now } }
    ]
  }).sort({ isPinned: -1, eventDate: 1, createdAt: -1 });
  res.json(await Promise.all(events.map((event) => serializeEvent(event, normalizeLang(query.lang), query.deviceId))));
}));

publicRouter.get("/community/events/:id", asyncHandler(async (req, res) => {
  const { id } = z.object({ id: objectIdSchema }).parse(req.params);
  const query = z.object({
    mosqueId: objectIdSchema,
    lang: langSchema.optional(),
    deviceId: z.string().min(1).optional()
  }).parse(req.query);
  const event = await Event.findOne({
    _id: id,
    status: "published",
    mosqueIds: query.mosqueId
  });
  if (!event) throw new HttpError(404, "Event not found");
  res.json(await serializeEvent(event, normalizeLang(query.lang), query.deviceId));
}));

publicRouter.post("/community/events/:id/join", asyncHandler(async (req, res) => {
  const { id } = z.object({ id: objectIdSchema }).parse(req.params);
  const body = z.object({
    deviceId: z.string().min(1),
    lang: langSchema.default("en"),
    mosqueId: objectIdSchema.optional()
  }).parse(req.body);
  const now = new Date();
  const event = await Event.findOne({
    _id: id,
    status: "published",
    ...(body.mosqueId ? { mosqueIds: body.mosqueId } : {})
  });
  if (!event) throw new HttpError(404, "Event not found");
  if (!event.registrationEnabled) throw new HttpError(400, "Event registration is closed");
  if ((event.endDate ?? event.eventDate) <= now) throw new HttpError(400, "Event has ended");

  const attendeeCount = await EventAttendance.countDocuments({ eventId: event._id, isActive: true });
  const existing = await EventAttendance.findOne({ eventId: event._id, deviceId: body.deviceId });
  if (!existing?.isActive && event.capacity && attendeeCount >= event.capacity) throw new HttpError(400, "Event is full");

  const attendance = await EventAttendance.findOneAndUpdate(
    { eventId: event._id, deviceId: body.deviceId },
    { $set: { lang: body.lang, isActive: true, joinedAt: now }, $unset: { cancelledAt: "" } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  const nextCount = existing?.isActive ? attendeeCount : attendeeCount + 1;
  res.json({ ok: true, joined: true, attendeeCount: nextCount, attendance: toJson(attendance) });
}));

publicRouter.post("/community/events/:id/leave", asyncHandler(async (req, res) => {
  const { id } = z.object({ id: objectIdSchema }).parse(req.params);
  const body = z.object({ deviceId: z.string().min(1) }).parse(req.body);
  await EventAttendance.findOneAndUpdate(
    { eventId: id, deviceId: body.deviceId },
    { isActive: false, cancelledAt: new Date() },
    { new: true }
  );
  const attendeeCount = await EventAttendance.countDocuments({ eventId: id, isActive: true });
  res.json({ ok: true, joined: false, attendeeCount });
}));

publicRouter.get("/community/notifications", asyncHandler(async (req, res) => {
  const query = z.object({
    mosqueId: objectIdSchema,
    screen: z.enum(["main", "community", "settings", "notifications"]).optional(),
    lang: langSchema.optional()
  }).parse(req.query);
  const now = new Date();
  const filter: Record<string, unknown> = {
    isActive: true,
    mosqueIds: query.mosqueId,
    $and: [
      { $or: [{ startsAt: { $exists: false } }, { startsAt: { $lte: now } }] },
      { $or: [{ endsAt: { $exists: false } }, { endsAt: { $gt: now } }] }
    ]
  };
  if (query.screen) filter.screen = query.screen;
  const notifications = await Notification.find(filter).sort({ createdAt: -1 });
  res.json(notifications.map((notification) => serializeNotification(notification, normalizeLang(query.lang))));
}));

publicRouter.get("/community/notifications/:id", asyncHandler(async (req, res) => {
  const { id } = z.object({ id: objectIdSchema }).parse(req.params);
  const query = z.object({ mosqueId: objectIdSchema, lang: langSchema.optional() }).parse(req.query);
  const notification = await Notification.findOne({ _id: id, isActive: true, mosqueIds: query.mosqueId });
  if (!notification) throw new HttpError(404, "Notification not found");
  res.json(serializeNotification(notification, normalizeLang(query.lang)));
}));

publicRouter.get("/quiz/daily", asyncHandler(async (req, res) => {
  const query = z.object({
    lang: langSchema.default("en"),
    deviceId: z.string().min(1).optional()
  }).parse(req.query);

  const chooseQuestions = async (days: number) => {
    const excludedIds = query.deviceId
      ? await QuizSeen.find({ deviceId: query.deviceId, seenAt: { $gte: new Date(Date.now() - days * 86400000) } }).distinct("questionId")
      : [];
    return QuizQuestion.find({ isActive: true, _id: { $nin: excludedIds } }).limit(200).lean();
  };

  let questions = await chooseQuestions(30);
  if (questions.length < 20) questions = await chooseQuestions(7);
  if (questions.length < 20) {
    questions = await QuizQuestion.find({ isActive: true }).limit(200).lean();
  }
  questions = shuffle(questions).slice(0, 20);

  if (query.deviceId && questions.length > 0) {
    await QuizSeen.insertMany(
      questions.map((question) => ({ deviceId: query.deviceId, questionId: question._id, seenAt: new Date() })),
      { ordered: false }
    ).catch(() => undefined);
  }

  res.json(questions.map((question) => serializeQuizQuestion(question, query.lang)));
}));

publicRouter.post("/push/register", asyncHandler(async (req, res) => {
  const body = z.object({
    token: z.string().min(1),
    deviceId: z.string().min(1),
    lang: langSchema,
    mosqueId: objectIdSchema.optional(),
    mosqueIds: z.array(objectIdSchema).optional()
  }).parse(req.body);

  const mosqueIds = body.mosqueIds?.length ? body.mosqueIds : body.mosqueId ? [body.mosqueId] : [];

  await PushRegistration.findOneAndUpdate(
    { deviceId: body.deviceId },
    { token: body.token, deviceId: body.deviceId, lang: body.lang, mosqueIds, isActive: true },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  res.json({ ok: true });
}));

publicRouter.use((req, _res, next) => {
  if (req.params.id && !mongoose.isValidObjectId(req.params.id)) next(new HttpError(400, "Invalid id"));
  else next();
});
