// Which announcements the public feed (mobile app and TV) shows, and in what order.

/** Visible text of an HTML fragment, used to reject bodies that are only markup. */
export function htmlText(html: string | undefined) {
  return (html ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * MongoDB conditions for an announcement being visible at `now`. Each rule is its own
 * `$or` inside an `$and`, so callers can add more conditions without clobbering one.
 */
export function announcementVisibilityConditions(now: Date) {
  return [
    // Legacy "hide after end date".
    { $or: [{ hideAfterEndDate: { $ne: true } }, { endDate: { $gt: now } }, { endDate: null }] },
    // Explicit visibility window; a missing side is open.
    { $or: [{ visibleFrom: null }, { visibleFrom: { $lte: now } }] },
    { $or: [{ visibleUntil: null }, { visibleUntil: { $gte: now } }] },
    // Without an explicit window, an event disappears once it is over (endDate, else eventDate).
    {
      $or: [
        { visibleUntil: { $ne: null } },
        { eventDate: null },
        { endDate: { $gt: now } },
        { endDate: null, eventDate: { $gt: now } }
      ]
    }
  ];
}

type Sortable = { isPinned?: boolean; displayOrder?: number | null; date?: Date | string; createdAt?: Date | string };

const time = (value: Date | string | undefined) => (value ? new Date(value).getTime() : 0);

/** Pinned first, then displayOrder ascending (missing last), then newest `date`. */
export function compareAnnouncements(left: Sortable, right: Sortable) {
  const pinned = Number(Boolean(right.isPinned)) - Number(Boolean(left.isPinned));
  if (pinned) return pinned;
  const leftOrder = left.displayOrder ?? Number.POSITIVE_INFINITY;
  const rightOrder = right.displayOrder ?? Number.POSITIVE_INFINITY;
  if (leftOrder !== rightOrder) return leftOrder < rightOrder ? -1 : 1;
  return time(right.date ?? right.createdAt) - time(left.date ?? left.createdAt);
}
