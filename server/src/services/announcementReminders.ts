import { Announcement } from "../models/Announcement.js";
import { localParts, reminderDue } from "../utils/classSchedule.js";
import { sendAnnouncementPush } from "./push.js";

/** Paused classes whose "back on" date has arrived become active again. */
export async function resumePausedClasses(now = new Date()) {
  const today = localParts(now).date;
  return Announcement.updateMany(
    { kind: "class", classStatus: "paused", pausedUntil: { $lte: today, $ne: "" } },
    { $set: { classStatus: "active" }, $unset: { pausedUntil: "" } }
  );
}

/** Sends the morning reminders for class days and for one-time announcements on their day. */
export async function deliverAnnouncementReminders(now = new Date()) {
  await resumePausedClasses(now);
  const candidates = await Announcement.find({
    status: "published",
    reminderTime: { $exists: true, $nin: ["", null] },
    $or: [{ kind: "class", classStatus: "active" }, { kind: { $ne: "class" }, eventDate: { $gt: now } }]
  });

  for (const announcement of candidates) {
    const due = reminderDue(announcement, now);
    if (!due) continue;
    const claimed = await Announcement.findOneAndUpdate(
      { _id: announcement._id, lastReminderKey: { $ne: due.key } },
      { $set: { lastReminderKey: due.key } },
      { new: true }
    );
    if (!claimed) continue;
    await sendAnnouncementPush(claimed, due.kind, { time: due.startTime });
  }
}
