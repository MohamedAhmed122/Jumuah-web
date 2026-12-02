import assert from "node:assert/strict";
import test from "node:test";
import { classMeetsOn, effectiveClassStatus, localParts, nextClassSession, reminderDue, upcomingClassDays, weekdayOf, type ScheduledAnnouncement } from "./classSchedule.js";
import { announcementPushBody } from "../services/push.js";

// Vilnius is UTC+2 in winter: 2026-11-23 is a Monday.
const at = (local: string) => new Date(`${local}:00+02:00`);

const arabic = (overrides: Partial<ScheduledAnnouncement> = {}): ScheduledAnnouncement => ({
  kind: "class",
  status: "published",
  reminderTime: "08:00",
  classSchedule: { days: ["monday", "tuesday"], startTime: "17:30", endTime: "19:00", startDate: "2026-11-01" },
  classStatus: "active",
  cancelledDates: [],
  ...overrides
});

test("reads local Vilnius date, time and weekday", () => {
  assert.deepEqual(localParts(at("2026-11-23T07:59")), { date: "2026-11-23", time: "07:59", weekday: "monday" });
  assert.equal(weekdayOf("2026-11-27"), "friday");
});

test("sends the class reminder on class days between the reminder time and the start", () => {
  assert.equal(reminderDue(arabic(), at("2026-11-23T07:59")), null, "too early");
  assert.deepEqual(reminderDue(arabic(), at("2026-11-23T08:00")), { kind: "class-reminder", key: "2026-11-23", startTime: "17:30" });
  assert.ok(reminderDue(arabic(), at("2026-11-23T11:42")), "a late tick or restart still sends it");
  assert.equal(reminderDue(arabic(), at("2026-11-23T17:30")), null, "class already started");
  assert.equal(reminderDue(arabic(), at("2026-11-25T09:00")), null, "Wednesday is not a class day");
});

test("sends each reminder only once per day", () => {
  assert.equal(reminderDue(arabic({ lastReminderKey: "2026-11-23" }), at("2026-11-23T09:00")), null);
  assert.ok(reminderDue(arabic({ lastReminderKey: "2026-11-23" }), at("2026-11-24T09:00")));
});

test("skips cancelled days, drafts, paused, ended and out-of-range classes", () => {
  const monday = at("2026-11-23T09:00");
  assert.equal(reminderDue(arabic({ cancelledDates: [{ date: "2026-11-23" }] }), monday), null);
  assert.equal(reminderDue(arabic({ status: "draft" }), monday), null);
  assert.equal(reminderDue(arabic({ classStatus: "paused" }), monday), null);
  assert.equal(reminderDue(arabic({ classStatus: "paused", pausedUntil: "2026-12-01" }), monday), null);
  assert.equal(reminderDue(arabic({ classStatus: "ended" }), monday), null);
  assert.equal(reminderDue(arabic({ classSchedule: { ...arabic().classSchedule!, startDate: "2026-11-24" } }), monday), null);
  assert.equal(reminderDue(arabic({ classSchedule: { ...arabic().classSchedule!, endDate: "2026-11-22" } }), monday), null);
  assert.equal(reminderDue(arabic({ reminderTime: undefined }), monday), null);
});

test("a paused class comes back on its return date", () => {
  const paused = arabic({ classStatus: "paused", pausedUntil: "2026-11-23" });
  assert.equal(effectiveClassStatus(paused, "2026-11-22"), "paused");
  assert.equal(effectiveClassStatus(paused, "2026-11-23"), "active");
  assert.ok(reminderDue(paused, at("2026-11-23T09:00")));
  assert.equal(classMeetsOn(arabic({ classStatus: "paused", pausedUntil: "2026-11-30" }), "2026-11-24", "2026-11-20"), false);
  assert.equal(classMeetsOn(arabic({ classStatus: "paused", pausedUntil: "2026-11-30" }), "2026-11-30", "2026-11-20"), true);
});

test("finds the next real session", () => {
  assert.deepEqual(nextClassSession(arabic(), at("2026-11-23T09:00")), { date: "2026-11-23", startTime: "17:30", endTime: "19:00" });
  assert.equal(nextClassSession(arabic(), at("2026-11-23T18:00"))?.date, "2026-11-24", "today's class already started");
  assert.equal(nextClassSession(arabic({ cancelledDates: [{ date: "2026-11-23" }] }), at("2026-11-23T09:00"))?.date, "2026-11-24");
  assert.equal(nextClassSession(arabic({ classStatus: "paused", pausedUntil: "2026-12-05" }), at("2026-11-23T09:00"))?.date, "2026-12-07");
  assert.equal(nextClassSession(arabic({ classStatus: "paused" }), at("2026-11-23T09:00")), null, "on hold until further notice");
  assert.equal(nextClassSession(arabic({ classStatus: "ended" }), at("2026-11-23T09:00")), null);
  assert.equal(nextClassSession(arabic({ classSchedule: { ...arabic().classSchedule!, endDate: "2026-11-23" } }), at("2026-11-23T18:00")), null);
});

test("lists upcoming class days for the admin view", () => {
  assert.deepEqual(upcomingClassDays(arabic().classSchedule!, "2026-11-23", 4), ["2026-11-23", "2026-11-24", "2026-11-30", "2026-12-01"]);
});

test("reminds about a one-time announcement on the morning of its day", () => {
  const notice: ScheduledAnnouncement = { kind: "general", status: "published", reminderTime: "08:00", eventDate: at("2026-11-27T13:15") };
  assert.equal(reminderDue(notice, at("2026-11-26T09:00")), null, "the day before");
  assert.deepEqual(reminderDue(notice, at("2026-11-27T08:30")), { kind: "event-reminder", key: "2026-11-27", startTime: "13:15" });
  assert.equal(reminderDue(notice, at("2026-11-27T13:15")), null, "already started");
  assert.equal(reminderDue({ ...notice, reminderTime: undefined }, at("2026-11-27T08:30")), null);
});

test("writes push text in the device language", () => {
  const item = { descriptionHtml: { en: "<p>Learn&nbsp;Arabic</p>", ru: "", lt: "" } };
  assert.equal(announcementPushBody(item, "published", "ru"), "Learn Arabic", "falls back to English");
  assert.equal(announcementPushBody(item, "class-reminder", "en", { time: "17:30" }), "Class today at 17:30. See you there!");
  assert.match(announcementPushBody(item, "session-cancelled", "en", { date: "2026-11-23" }), /^No class on Mon,? 23 Nov/);
  assert.match(announcementPushBody(item, "session-cancelled", "lt", { date: "2026-11-23" }), /užsiėmimo nebus/);
  assert.equal(announcementPushBody(item, "class-paused", "en"), "Classes are on hold until further notice.");
  assert.match(announcementPushBody(item, "class-paused", "ru", { date: "2026-12-07" }), /Возобновятся/);
  assert.equal(announcementPushBody(item, "session-cancelled", "ru", { date: "2026-11-21" }), "Занятия в субботу, 21 ноября, не будет. Дальше курс продолжается как обычно.");
  assert.equal(announcementPushBody(item, "class-paused", "lt", { date: "2026-12-11" }), "Užsiėmimai sustabdyti. Jie vėl vyks nuo gruodžio 11 d.");
  assert.equal(announcementPushBody(item, "session-cancelled", "lt", { date: "2026-11-21" }), "Lapkričio 21 d. užsiėmimo nebus. Vėliau kursas tęsiasi kaip įprasta.");
  assert.equal(announcementPushBody(item, "session-cancelled", "en", { date: "2026-11-21" }), "No class on Sat 21 Nov. The course continues as usual after that.");
});
