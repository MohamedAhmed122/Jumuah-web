// What a mosque looks like "today" in the app/TV, plus a setup checklist for admins.
import { addDays } from "./classSchedule.js";
import { athanTime, prayerKeys, prayerLabels, type PrayerKey } from "./iqamaRules.js";

export type CheckLevel = "ok" | "warning" | "error";
export type CheckItem = { key: string; level: CheckLevel; message: string };

export type OverviewInput = {
  today: string; // "YYYY-MM-DD" in the mosque's timezone
  isActive: boolean;
  hasImage: boolean;
  todayTimes?: Partial<Record<PrayerKey, string>>;
  lastTimetableDate?: string;
  iqamaOffsets?: Partial<Record<PrayerKey, number>>;
  iqamaTimes?: Partial<Record<PrayerKey, string>>;
  jummahSchedule?: { allFridays: boolean; startDate?: string; endDate?: string; times: string[]; iqamaTimes?: string[] };
  managerCount?: number; // undefined = not shown to this viewer
};

export type PrayerRow = { key: PrayerKey; label: string; athan?: string; iqama?: string; iqamaNextDay?: boolean; iqamaRule?: string };

/** "22:30" + 90 → { time: "00:00", nextDay: true } */
export function addMinutes(time: string, minutes: number) {
  const [hours, mins] = time.split(":").map(Number);
  const total = hours * 60 + mins + minutes;
  const wrapped = ((total % 1440) + 1440) % 1440;
  return {
    time: `${String(Math.floor(wrapped / 60)).padStart(2, "0")}:${String(wrapped % 60).padStart(2, "0")}`,
    nextDay: total >= 1440
  };
}

export function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
}

/** Today's Athan and IQama exactly as the app computes them (offset after Athan, or an exact time). */
export function todaysPrayers(input: Pick<OverviewInput, "todayTimes" | "iqamaOffsets" | "iqamaTimes">): PrayerRow[] {
  return prayerKeys.map((key) => {
    const athan = athanTime(input.todayTimes?.[key]);
    const exact = input.iqamaTimes?.[key];
    const offset = input.iqamaOffsets?.[key];
    const row: PrayerRow = { key, label: prayerLabels[key], athan };
    if (exact) return { ...row, iqama: exact, iqamaRule: "exact time" };
    if (offset != null) {
      const rule = `${offset} min after Athan`;
      if (!athan) return { ...row, iqamaRule: rule };
      const result = addMinutes(athan, offset);
      return { ...row, iqama: result.time, iqamaNextDay: result.nextDay || undefined, iqamaRule: rule };
    }
    return row;
  });
}

export function mosqueChecklist(input: OverviewInput): CheckItem[] {
  const items: CheckItem[] = [];
  if (!input.isActive) items.push({ key: "inactive", level: "error", message: "Deactivated: hidden from the app, and its staff can't sign in." });

  if (!input.lastTimetableDate) {
    items.push({ key: "timetable", level: "error", message: "No prayer timetable yet. Upload one in Prayer times." });
  } else if (input.lastTimetableDate < input.today) {
    items.push({ key: "timetable", level: "error", message: `The prayer timetable ended on ${input.lastTimetableDate}. Upload the next period.` });
  } else {
    const left = daysBetween(input.today, input.lastTimetableDate);
    items.push(left <= 30
      ? { key: "timetable", level: "warning", message: `The prayer timetable ends on ${input.lastTimetableDate} (in ${left} day${left === 1 ? "" : "s"}).` }
      : { key: "timetable", level: "ok", message: `Prayer timetable until ${input.lastTimetableDate}.` });
    if (!input.todayTimes) items.push({ key: "today", level: "warning", message: "Today is missing from the prayer timetable." });
  }

  const missing = prayerKeys.filter((key) => !input.iqamaTimes?.[key] && input.iqamaOffsets?.[key] == null);
  items.push(missing.length
    ? { key: "iqama", level: "warning", message: `No IQama set for ${missing.map((key) => prayerLabels[key]).join(", ")}.` }
    : { key: "iqama", level: "ok", message: "IQama set for all five prayers." });

  const jummah = input.jummahSchedule;
  if (!jummah?.times?.length) {
    items.push({ key: "jummah", level: "warning", message: "No Jummah times yet." });
  } else if (!jummah.allFridays && jummah.endDate && jummah.endDate < input.today) {
    items.push({ key: "jummah", level: "warning", message: `The Jummah schedule ended on ${jummah.endDate}.` });
  } else {
    const nextWeek = addDays(input.today, 7);
    const notStarted = !jummah.allFridays && jummah.startDate && jummah.startDate > nextWeek;
    items.push({
      key: "jummah",
      level: notStarted ? "warning" : "ok",
      message: notStarted ? `The Jummah schedule only starts on ${jummah.startDate}.` : `Jummah at ${jummah.times.join(", ")}${jummah.iqamaTimes?.length ? ` (IQama ${jummah.iqamaTimes.join(", ")})` : ""}.`
    });
  }

  if (input.managerCount !== undefined) {
    items.push(input.managerCount
      ? { key: "team", level: "ok", message: `${input.managerCount} mosque manager${input.managerCount === 1 ? "" : "s"}.` }
      : { key: "team", level: "warning", message: "No mosque manager yet. Add one in the Team tab." });
  }
  if (!input.hasImage) items.push({ key: "photo", level: "warning", message: "No photo yet. Add one in Profile." });
  return items;
}
