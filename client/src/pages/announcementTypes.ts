export type Lang = "en" | "ru" | "lt";
export type LocalizedText = Record<Lang, string>;
export type AnnouncementKind = "general" | "class";
export type Weekday = "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday" | "sunday";
export type ClassStatus = "active" | "paused" | "ended";

export type Announcement = {
  id: string;
  kind?: AnnouncementKind;
  title: LocalizedText;
  descriptionHtml: LocalizedText;
  image: string;
  mosqueIds: string[];
  status: "draft" | "published";
  date: string;
  eventDate?: string;
  endDate?: string;
  locationType: "mosque" | "outside";
  locationMosqueId?: string;
  outsideLocation?: { address: string; lat?: number; lng?: number };
  sendPushOnPublish: boolean;
  hideAfterEndDate: boolean;
  deleteAfterEndDate: boolean;
  isPinned: boolean;
  pushSentAt?: string;
  excerpt?: LocalizedText;
  category?: LocalizedText;
  detailTags?: LocalizedText[];
  displayOrder?: number;
  visibleFrom?: string;
  visibleUntil?: string;
  reminderTime?: string;
  classSchedule?: { days: Weekday[]; startTime: string; endTime?: string; startDate: string; endDate?: string };
  classStatus?: ClassStatus;
  pausedUntil?: string;
  nextSession?: { date: string; startTime: string; endTime?: string } | null;
  upcomingDays?: Array<{ date: string; cancelled: boolean; paused: boolean }>;
  createdAt?: string;
};

export const languages: Array<{ value: Lang; label: string }> = [
  { value: "en", label: "English" },
  { value: "ru", label: "Russian" },
  { value: "lt", label: "Lithuanian" }
];

export const weekdayOptions: Array<{ value: Weekday; short: string }> = [
  { value: "monday", short: "Mon" },
  { value: "tuesday", short: "Tue" },
  { value: "wednesday", short: "Wed" },
  { value: "thursday", short: "Thu" },
  { value: "friday", short: "Fri" },
  { value: "saturday", short: "Sat" },
  { value: "sunday", short: "Sun" }
];

/** Local "YYYY-MM-DD" for a Date. */
export function dateOnly(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

/** "Mon, 24 Nov" for a "YYYY-MM-DD" date. */
export function formatDay(date: string) {
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })
    .format(new Date(`${date}T12:00:00Z`));
}

/** "Mon & Tue", "Mon, Wed & Fri", "Every day". */
export function daysText(days: Weekday[]) {
  if (days.length === 7) return "Every day";
  const labels = weekdayOptions.filter((day) => days.includes(day.value)).map((day) => day.short);
  return labels.length > 1 ? `${labels.slice(0, -1).join(", ")} & ${labels[labels.length - 1]}` : labels[0] ?? "";
}

export function title(item: Pick<Announcement, "title">) {
  return item.title.en || item.title.ru || item.title.lt;
}
