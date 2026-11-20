import assert from "node:assert/strict";
import test from "node:test";
import { describeIqamaConflict, findIqamaConflict } from "./iqamaRules.js";
import { compareAnnouncements, htmlText } from "./announcementFeed.js";
import { prayerTimesSchema } from "./validation.js";

const november = { date: "2026-11-20", times: { fajr: "06:01", dhuhr: "12:10", asr: "13:40", maghrib: "16:05", isha: "17:52" } };
const june = { date: "2026-06-20", times: { fajr: "01:21", dhuhr: "13:26", asr: "17:51", maghrib: "22:04" } };

test("accepts exact IQama times that fit every day", () => {
  assert.equal(findIqamaConflict({ fajr: "06:30", dhuhr: "12:30", isha: "18:30" }, [november]), null);
  assert.equal(findIqamaConflict({}, [november]), null);
});

test("rejects a Maghrib IQama after the next Athan, naming the first failing date", () => {
  const later = { ...november, date: "2026-11-21" };
  const conflict = findIqamaConflict({ maghrib: "20:10" }, [later, november]);
  assert.deepEqual(conflict, {
    prayer: "maghrib", date: "2026-11-20", iqama: "20:10", athan: "16:05",
    problem: "not-before-next-athan", nextPrayer: "isha", nextAthan: "17:52"
  });
  assert.match(describeIqamaConflict(conflict!), /Maghrib IQama 20:10 is not before the Isha Athan \(17:52\) on 2026-11-20\. .*minutes after Athan/);
});

test("rejects an IQama at or before its own Athan, including after-midnight Isha", () => {
  assert.equal(findIqamaConflict({ isha: "00:15" }, [november])?.problem, "not-after-athan");
  assert.equal(findIqamaConflict({ fajr: "06:01" }, [november])?.problem, "not-after-athan");
});

test("skips checks where an Athan is missing (summer Isha)", () => {
  assert.equal(findIqamaConflict({ maghrib: "22:30", isha: "23:30" }, [june]), null);
  assert.equal(findIqamaConflict({ maghrib: "22:30" }, [{ ...june, times: { ...june.times, isha: "--:--" } }]), null);
});

test("Isha may be left out of the timetable, but not as a placeholder", () => {
  assert.equal(prayerTimesSchema.parse({ ...june.times, isha: "" }).isha, undefined);
  assert.equal(prayerTimesSchema.parse(june.times).isha, undefined);
  assert.equal(prayerTimesSchema.safeParse({ ...june.times, isha: "--:--" }).success, false);
  assert.equal(prayerTimesSchema.safeParse({ ...june.times, maghrib: "", isha: "23:30" }).success, false);
});

test("orders the feed: pinned, then display order (missing last), then newest", () => {
  const items = [
    { id: "old", date: "2026-01-01" },
    { id: "new", date: "2026-03-01" },
    { id: "second", displayOrder: 2, date: "2026-01-01" },
    { id: "first", displayOrder: 1, date: "2025-01-01" },
    { id: "pinned", isPinned: true, date: "2020-01-01" }
  ];
  assert.deepEqual([...items].sort(compareAnnouncements).map((item) => item.id), ["pinned", "first", "second", "new", "old"]);
});

test("detects HTML bodies without visible text", () => {
  assert.equal(htmlText("<p></p>"), "");
  assert.equal(htmlText("<p>&nbsp;</p><br/>"), "");
  assert.equal(htmlText("<p>Tajweed <b>classes</b></p>"), "Tajweed classes");
});
