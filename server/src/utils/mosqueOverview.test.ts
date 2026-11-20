import assert from "node:assert/strict";
import test from "node:test";
import { addMinutes, mosqueChecklist, todaysPrayers, type OverviewInput } from "./mosqueOverview.js";

const times = { fajr: "06:01", dhuhr: "12:10", asr: "13:40", maghrib: "16:05", isha: "17:52" };

test("adds minutes and wraps past midnight", () => {
  assert.deepEqual(addMinutes("12:10", 10), { time: "12:20", nextDay: false });
  assert.deepEqual(addMinutes("23:19", 60), { time: "00:19", nextDay: true });
});

test("computes today's IQama from offsets and exact times", () => {
  const rows = todaysPrayers({ todayTimes: times, iqamaOffsets: { fajr: 44, dhuhr: 10, isha: 60 }, iqamaTimes: { maghrib: "16:20" } });
  assert.deepEqual(rows.map((row) => [row.key, row.athan, row.iqama ?? null]), [
    ["fajr", "06:01", "06:45"], ["dhuhr", "12:10", "12:20"], ["asr", "13:40", null], ["maghrib", "16:05", "16:20"], ["isha", "17:52", "18:52"]
  ]);
  assert.equal(rows[0].iqamaRule, "44 min after Athan");
  assert.equal(rows[3].iqamaRule, "exact time");
});

test("handles summer days without Isha and Isha IQama after midnight", () => {
  const rows = todaysPrayers({ todayTimes: { ...times, maghrib: "22:04", isha: "--:--" }, iqamaOffsets: { isha: 60 } });
  assert.equal(rows[4].athan, undefined);
  assert.equal(rows[4].iqama, undefined);
  assert.equal(rows[4].iqamaRule, "60 min after Athan");
  const late = todaysPrayers({ todayTimes: { ...times, isha: "23:30" }, iqamaOffsets: { isha: 60 } });
  assert.deepEqual([late[4].iqama, late[4].iqamaNextDay], ["00:30", true]);
});

const base: OverviewInput = {
  today: "2026-11-20", isActive: true, hasImage: true, todayTimes: times, lastTimetableDate: "2026-12-31",
  iqamaOffsets: { fajr: 20, dhuhr: 10, asr: 10, maghrib: 5, isha: 15 }, jummahSchedule: { allFridays: true, times: ["13:40"] }, managerCount: 1
};
const level = (input: OverviewInput, key: string) => mosqueChecklist(input).find((item) => item.key === key)?.level;

test("an all-good mosque only has ok items", () => {
  assert.ok(mosqueChecklist({ ...base, lastTimetableDate: "2027-06-30" }).every((item) => item.level === "ok"));
});

test("warns about the timetable before it runs out", () => {
  assert.equal(level({ ...base, lastTimetableDate: undefined, todayTimes: undefined }, "timetable"), "error");
  assert.equal(level({ ...base, lastTimetableDate: "2026-11-01", todayTimes: undefined }, "timetable"), "error");
  assert.equal(level({ ...base, lastTimetableDate: "2026-12-10" }, "timetable"), "warning", "ends within 30 days");
  assert.equal(level(base, "timetable"), "ok", "41 days left");
});

test("flags missing IQama, Jummah, manager, photo and deactivation", () => {
  assert.equal(level({ ...base, iqamaOffsets: { fajr: 20 } }, "iqama"), "warning");
  assert.match(mosqueChecklist({ ...base, iqamaOffsets: { fajr: 20, dhuhr: 10, asr: 10, maghrib: 5 } }).find((item) => item.key === "iqama")!.message, /Isha/);
  assert.equal(level({ ...base, jummahSchedule: undefined }, "jummah"), "warning");
  assert.equal(level({ ...base, jummahSchedule: { allFridays: false, startDate: "2026-06-01", endDate: "2026-11-01", times: ["13:40"] } }, "jummah"), "warning");
  assert.equal(level({ ...base, managerCount: 0 }, "team"), "warning");
  assert.equal(level({ ...base, managerCount: undefined }, "team"), undefined, "hidden from viewers who can't manage the team");
  assert.equal(level({ ...base, hasImage: false }, "photo"), "warning");
  assert.equal(level({ ...base, isActive: false }, "inactive"), "error");
});
