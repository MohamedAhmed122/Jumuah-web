// Pure scheduling helpers for announcements: weekly classes and day-of reminders.
// All calendar maths happens in the community timezone (Europe/Vilnius) using
// "YYYY-MM-DD" date strings and "HH:mm" times, matching the rest of the API.

export const SCHEDULE_TIMEZONE = "Europe/Vilnius";

export const weekdays = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
export type Weekday = (typeof weekdays)[number];

export type ClassSchedule = {
  days: Weekday[];
  startTime: string;
  endTime?: string;
  startDate: string;
  endDate?: string;
};

export type ClassStatus = "active" | "paused" | "ended";

export type ScheduledAnnouncement = {
  kind?: "general" | "class";
  status: "draft" | "published";
  reminderTime?: string;
  lastReminderKey?: string;
  eventDate?: Date;
  classSchedule?: ClassSchedule;
  classStatus?: ClassStatus;
  pausedUntil?: string;
  cancelledDates?: Array<{ date: string }>;
};

export type LocalParts = { date: string; time: string; weekday: Weekday };

export function localParts(date: Date, timezone = SCHEDULE_TIMEZONE): LocalParts {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    weekday: "long",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  return {
    date: `${value("year")}-${value("month")}-${value("day")}`,
    time: `${value("hour")}:${value("minute")}`,
    weekday: value("weekday").toLowerCase() as Weekday
  };
}

/** Weekday of a "YYYY-MM-DD" calendar date (independent of timezone). */
export function weekdayOf(date: string): Weekday {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return weekdays[(day + 6) % 7];
}

export function addDays(date: string, days: number) {
  const next = new Date(`${date}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

/** Paused classes come back automatically on `pausedUntil`. */
export function effectiveClassStatus(item: Pick<ScheduledAnnouncement, "classStatus" | "pausedUntil">, today: string): ClassStatus {
  if (item.classStatus === "paused" && item.pausedUntil && item.pausedUntil <= today) return "active";
  return item.classStatus ?? "active";
}

/** True when the class is scheduled to meet on `date` (ignores pause/end status). */
export function isClassDay(schedule: ClassSchedule, date: string) {
  if (date < schedule.startDate) return false;
  if (schedule.endDate && date > schedule.endDate) return false;
  return schedule.days.includes(weekdayOf(date));
}

/** True when a session really takes place on `date`: a class day, not cancelled, not paused, not ended. */
export function classMeetsOn(item: ScheduledAnnouncement, date: string, today = date) {
  if (!item.classSchedule || !isClassDay(item.classSchedule, date)) return false;
  if (item.cancelledDates?.some((cancelled) => cancelled.date === date)) return false;
  const status = effectiveClassStatus(item, today);
  if (status === "ended") return false;
  if (status === "paused" && (!item.pausedUntil || date < item.pausedUntil)) return false;
  return true;
}

/** True once the course has finished (manually ended, or past its end date). */
export function classIsOver(item: ScheduledAnnouncement, today: string) {
  if (item.classStatus === "ended") return true;
  return Boolean(item.classSchedule?.endDate && item.classSchedule.endDate < today);
}

/** The next session that will actually happen, at or after `now` (sessions already started are skipped). */
export function nextClassSession(item: ScheduledAnnouncement, now: Date, horizonDays = 400) {
  if (!item.classSchedule || classIsOver(item, localParts(now).date)) return null;
  const { date: today, time } = localParts(now);
  for (let offset = 0; offset <= horizonDays; offset += 1) {
    const date = addDays(today, offset);
    if (item.classSchedule.endDate && date > item.classSchedule.endDate) return null;
    if (offset === 0 && time >= item.classSchedule.startTime) continue;
    if (classMeetsOn(item, date, today)) {
      return { date, startTime: item.classSchedule.startTime, endTime: item.classSchedule.endTime || undefined };
    }
  }
  return null;
}

/** Upcoming class days (including cancelled ones) for the admin "manage class" view. */
export function upcomingClassDays(schedule: ClassSchedule, from: string, count: number) {
  const days: string[] = [];
  for (let offset = 0; days.length < count && offset <= 400; offset += 1) {
    const date = addDays(from, offset);
    if (schedule.endDate && date > schedule.endDate) break;
    if (isClassDay(schedule, date)) days.push(date);
  }
  return days;
}

export type ReminderKind = "class-reminder" | "event-reminder";

/**
 * Decides whether a morning reminder is due right now. A reminder fires once per
 * day (keyed by the local date), any time between its reminder time and the start,
 * so a restart or a slow scheduler tick does not lose it.
 */
export function reminderDue(item: ScheduledAnnouncement, now: Date): { kind: ReminderKind; key: string; startTime: string } | null {
  if (item.status !== "published" || !item.reminderTime) return null;
  const { date: today, time } = localParts(now);
  if (item.lastReminderKey === today || time < item.reminderTime) return null;

  if (item.kind === "class") {
    if (!item.classSchedule || !classMeetsOn(item, today)) return null;
    if (time >= item.classSchedule.startTime) return null;
    return { kind: "class-reminder", key: today, startTime: item.classSchedule.startTime };
  }

  if (!item.eventDate || item.eventDate <= now) return null;
  const event = localParts(item.eventDate);
  if (event.date !== today) return null;
  return { kind: "event-reminder", key: today, startTime: event.time };
}
