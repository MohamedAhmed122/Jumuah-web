// Rules that keep a mosque's exact IQama times consistent with its prayer timetable.
// Exact IQama times are stored as "HH:mm" without a date, so on every timetable day
// the IQama must fall after its own Athan and before the next prayer's Athan.
// Minute offsets ("x minutes after Athan") always fit, so they are not checked here.

export const prayerKeys = ["fajr", "dhuhr", "asr", "maghrib", "isha"] as const;
export type PrayerKey = (typeof prayerKeys)[number];

export const prayerLabels: Record<PrayerKey, string> = {
  fajr: "Fajr",
  dhuhr: "Dhuhr",
  asr: "Asr",
  maghrib: "Maghrib",
  isha: "Isha"
};

const nextPrayer: Record<PrayerKey, PrayerKey | null> = {
  fajr: "dhuhr",
  dhuhr: "asr",
  asr: "maghrib",
  maghrib: "isha",
  isha: null
};

const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;

export type TimetableRow = { date: string; times: Partial<Record<PrayerKey, string>> };

export type IqamaConflict = {
  prayer: PrayerKey;
  date: string;
  iqama: string;
  athan: string;
  problem: "not-after-athan" | "not-before-next-athan";
  nextPrayer?: PrayerKey;
  nextAthan?: string;
};

/** A real Athan time, or undefined for a missing value (empty or the legacy "--:--"). */
export function athanTime(value: string | undefined) {
  return value && hhmm.test(value) ? value : undefined;
}

/** The first timetable day (by date) on which an exact IQama time does not fit. */
export function findIqamaConflict(iqamaTimes: Partial<Record<PrayerKey, string>>, rows: TimetableRow[]): IqamaConflict | null {
  const sorted = [...rows].sort((left, right) => left.date.localeCompare(right.date));
  for (const row of sorted) {
    for (const prayer of prayerKeys) {
      const iqama = iqamaTimes[prayer];
      const athan = athanTime(row.times[prayer]);
      if (!iqama || !athan) continue;
      if (iqama <= athan) return { prayer, date: row.date, iqama, athan, problem: "not-after-athan" };
      const next = nextPrayer[prayer];
      const nextAthan = next ? athanTime(row.times[next]) : undefined;
      if (next && nextAthan && iqama >= nextAthan) {
        return { prayer, date: row.date, iqama, athan, problem: "not-before-next-athan", nextPrayer: next, nextAthan };
      }
    }
  }
  return null;
}

export function describeIqamaConflict(conflict: IqamaConflict) {
  const label = prayerLabels[conflict.prayer];
  const reason = conflict.problem === "not-after-athan"
    ? `is not after the ${label} Athan (${conflict.athan})`
    : `is not before the ${prayerLabels[conflict.nextPrayer!]} Athan (${conflict.nextAthan})`;
  return `${label} IQama ${conflict.iqama} ${reason} on ${conflict.date}. An exact time can't work on every day of the timetable, so use "minutes after Athan" for ${label} instead.`;
}
