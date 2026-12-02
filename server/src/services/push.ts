import { Expo } from "expo-server-sdk";
import type { AnnouncementDocument } from "../models/Announcement.js";
import type { NotificationDocument } from "../models/Notification.js";
import { PushRegistration } from "../models/PushRegistration.js";

const expo = new Expo();
type Lang = "en" | "ru" | "lt";

function localizedText(value: string | Partial<Record<Lang, string>>, lang: Lang) {
  if (typeof value === "string") return value;
  return value[lang] || value.en || "";
}

function notificationBody(html: string) {
  return html.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
}

export type AnnouncementPushReason =
  | "published"
  | "class-reminder"
  | "event-reminder"
  | "session-cancelled"
  | "session-restored"
  | "class-paused"
  | "class-resumed"
  | "class-ended";

export type AnnouncementPushContext = { date?: string; time?: string };

const weekdayNames: Record<Lang, string[]> = {
  // Sunday first (Date#getUTCDay order)
  en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  ru: ["в воскресенье", "в понедельник", "во вторник", "в среду", "в четверг", "в пятницу", "в субботу"],
  lt: ["sekmadienį", "pirmadienį", "antradienį", "trečiadienį", "ketvirtadienį", "penktadienį", "šeštadienį"]
};
const monthNames: Record<Lang, string[]> = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  // genitive: "21 ноября", "lapkričio 21 d."
  ru: ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"],
  lt: ["sausio", "vasario", "kovo", "balandžio", "gegužės", "birželio", "liepos", "rugpjūčio", "rugsėjo", "spalio", "lapkričio", "gruodžio"]
};

/**
 * A "YYYY-MM-DD" date as it reads inside a push sentence:
 * en "Sat 21 Nov", ru "в субботу, 21 ноября", lt "lapkričio 21 d.".
 */
export function formatPushDate(date: string, lang: Lang) {
  const value = new Date(`${date}T12:00:00Z`);
  const day = value.getUTCDate();
  const month = monthNames[lang][value.getUTCMonth()];
  const weekday = weekdayNames[lang][value.getUTCDay()];
  if (lang === "ru") return `${weekday}, ${day} ${month}`;
  if (lang === "lt") return `${month} ${day} d.`;
  return `${weekday} ${day} ${month}`;
}

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);

const pushTemplates: Record<Exclude<AnnouncementPushReason, "published">, Record<Lang, (date: string, time: string) => string>> = {
  "class-reminder": {
    en: (_date, time) => `Class today at ${time}. See you there!`,
    ru: (_date, time) => `Занятие сегодня в ${time}. Ждём вас!`,
    lt: (_date, time) => `Užsiėmimas šiandien ${time}. Laukiame jūsų!`
  },
  "event-reminder": {
    en: (_date, time) => `Reminder: today at ${time}.`,
    ru: (_date, time) => `Напоминание: сегодня в ${time}.`,
    lt: (_date, time) => `Priminimas: šiandien ${time}.`
  },
  "session-cancelled": {
    en: (date) => `No class on ${date}. The course continues as usual after that.`,
    ru: (date) => `Занятия ${date}, не будет. Дальше курс продолжается как обычно.`,
    lt: (date) => `${capitalize(date)} užsiėmimo nebus. Vėliau kursas tęsiasi kaip įprasta.`
  },
  "session-restored": {
    en: (date) => `Good news: the class on ${date} will take place as usual.`,
    ru: (date) => `Хорошая новость: занятие ${date}, состоится как обычно.`,
    lt: (date) => `Gera žinia: ${date} užsiėmimas vyks kaip įprasta.`
  },
  "class-paused": {
    en: (date) => date ? `Classes are on hold. They resume on ${date}.` : "Classes are on hold until further notice.",
    ru: (date) => date ? `Занятия приостановлены. Возобновятся ${date}.` : "Занятия приостановлены до дальнейшего уведомления.",
    // The Lithuanian date already ends with "d.", which also ends the sentence.
    lt: (date) => date ? `Užsiėmimai sustabdyti. Jie vėl vyks nuo ${date}` : "Užsiėmimai sustabdyti iki atskiro pranešimo."
  },
  "class-resumed": {
    en: () => "Classes are back on the usual schedule.",
    ru: () => "Занятия снова проходят по обычному расписанию.",
    lt: () => "Užsiėmimai vėl vyksta įprastu laiku."
  },
  "class-ended": {
    en: () => "This course has been cancelled.",
    ru: () => "Этот курс отменён.",
    lt: () => "Šis kursas atšauktas."
  }
};

export function announcementPushBody(
  announcement: Pick<AnnouncementDocument, "descriptionHtml"> & { excerpt?: AnnouncementDocument["excerpt"] },
  reason: AnnouncementPushReason,
  lang: Lang,
  context: AnnouncementPushContext = {}
) {
  if (reason === "published") {
    const excerpt = announcement.excerpt ? localizedText(announcement.excerpt, lang).trim() : "";
    return excerpt ? excerpt.slice(0, 180) : notificationBody(localizedText(announcement.descriptionHtml, lang));
  }
  const date = context.date ? formatPushDate(context.date, lang) : "";
  return pushTemplates[reason][lang](date, context.time ?? "");
}

export async function sendAnnouncementPush(
  announcement: AnnouncementDocument & { _id: unknown },
  reason: AnnouncementPushReason = "published",
  context: AnnouncementPushContext = {}
) {
  const registrations = await PushRegistration.find({
    isActive: true,
    mosqueIds: { $in: announcement.mosqueIds }
  });
  const messages = registrations
    .filter((registration) => Expo.isExpoPushToken(registration.token))
    .map((registration) => ({
      to: registration.token,
      sound: "default" as const,
      title: localizedText(announcement.title, registration.lang),
      body: announcementPushBody(announcement, reason, registration.lang, context),
      data: {
        type: "announcement",
        id: String(announcement._id),
        mosqueIds: announcement.mosqueIds.map(String),
        kind: announcement.kind ?? "general",
        reason
      }
    }))
    .filter((message) => message.title && message.body);

  for (const chunk of expo.chunkPushNotifications(messages)) {
    await expo.sendPushNotificationsAsync(chunk);
  }
  return messages.length;
}

export async function sendNotificationPush(notification: NotificationDocument & { _id: unknown }) {
  const registrations = await PushRegistration.find({
    isActive: true,
    mosqueIds: { $in: notification.mosqueIds }
  });
  const messages = registrations
    .filter((registration) => Expo.isExpoPushToken(registration.token))
    .map((registration) => ({
      to: registration.token,
      sound: "default" as const,
      title: localizedText(notification.title, registration.lang),
      body: localizedText(notification.description, registration.lang),
      data: {
        type: "notification",
        id: String(notification._id),
        screen: notification.screen,
        mosqueIds: notification.mosqueIds.map(String)
      }
    }))
    .filter((message) => message.title && message.body);

  for (const chunk of expo.chunkPushNotifications(messages)) {
    await expo.sendPushNotificationsAsync(chunk);
  }
  return messages.length;
}
