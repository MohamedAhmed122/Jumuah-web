# 1. Change IQama times

## Summary

The admin backend now supports two different ways to define IQama time for each prayer:

- A minutes offset after Athan, for example `15` minutes after Dhuhr.
- An exact fixed IQama time, for example `20:10`.

For each prayer, only one of these values should be used. A prayer cannot have both a minutes offset and an exact time at the same time.

## Backend data model changes

The `Mosque` model still keeps the existing `iqamaOffsets` field, but each prayer value is now optional instead of required.

Existing shape:

```ts
iqamaOffsets?: {
  fajr?: number;
  dhuhr?: number;
  asr?: number;
  maghrib?: number;
  isha?: number;
};
```

A new optional `iqamaTimes` field was added to `Mosque` for exact fixed IQama times:

```ts
iqamaTimes?: {
  fajr?: string;
  dhuhr?: string;
  asr?: string;
  maghrib?: string;
  isha?: string;
};
```

Exact times must use `HH:mm` 24-hour format, for example:

```json
{
  "maghrib": "20:10"
}
```

## Admin API changes

The existing endpoint path was kept for compatibility:

```http
GET /api/admin/mosques/:id/iqama-offsets
PUT /api/admin/mosques/:id/iqama-offsets
```

The response now includes both `iqamaOffsets` and `iqamaTimes`:

```json
{
  "mosqueId": "64f000000000000000000001",
  "iqamaOffsets": {
    "fajr": 20,
    "dhuhr": 15,
    "asr": 15,
    "isha": 15
  },
  "iqamaTimes": {
    "maghrib": "20:10"
  }
}
```

The `PUT` endpoint now accepts this shape:

```json
{
  "iqamaOffsets": {
    "fajr": 20,
    "dhuhr": 15,
    "asr": 15,
    "isha": 15
  },
  "iqamaTimes": {
    "maghrib": "20:10"
  }
}
```

Validation rules:

- Each prayer must have either `iqamaOffsets[prayer]` or `iqamaTimes[prayer]`.
- Each prayer must not have both values.
- Offsets must be whole numbers from `0` to `180`.
- Exact IQama times must match `HH:mm`, like `00:00`, `18:18`, or `23:59`.

## Mobile app change needed

When showing IQama times for a mosque, the mobile app should read both fields from the mosque object if they are available:

- If `iqamaTimes[prayer]` exists, show that exact time directly.
- Else if `iqamaOffsets[prayer]` exists, calculate IQama as Athan time plus that offset.
- Else there is no admin-provided IQama value for that prayer.

Suggested logic:

```ts
function getIqamaTime(
  prayer: "fajr" | "dhuhr" | "asr" | "maghrib" | "isha",
  athanTime: string,
  mosque: {
    iqamaOffsets?: Partial<Record<string, number>>;
    iqamaTimes?: Partial<Record<string, string>>;
  }
) {
  const exactTime = mosque.iqamaTimes?.[prayer];
  if (exactTime) return exactTime;

  const offset = mosque.iqamaOffsets?.[prayer];
  if (offset != null) return addMinutesToTime(athanTime, offset);

  return null;
}
```

The important behavior is that exact IQama times should be treated as fixed times and should not be recalculated from Athan.

# 2. Change Lithuanian language support

## Summary

The backend now accepts Lithuanian (`lt`) in addition to English (`en`) and Russian (`ru`) for localized public/admin content.

Supported language values are now:

```ts
type Lang = "en" | "ru" | "lt";
```

## Announcement changes

Announcement admin records now require Lithuanian translations alongside English and Russian:

```ts
title: {
  en: string;
  ru: string;
  lt: string;
};

descriptionHtml: {
  en: string;
  ru: string;
  lt: string;
};
```

Public announcement endpoints now accept `?lang=lt`:

```http
GET /api/community/announcements?mosqueId=:mosqueId&lang=lt
GET /api/community/announcements/:id?mosqueId=:mosqueId&lang=lt
```

The public response still returns `title` and `descriptionHtml` as strings, localized to the requested language.

## Notification changes

Notification admin records now require Lithuanian translations alongside English and Russian:

```ts
title: {
  en: string;
  ru: string;
  lt: string;
};

description: {
  en: string;
  ru: string;
  lt: string;
};
```

Public notification endpoints now accept `?lang=lt`:

```http
GET /api/community/notifications?mosqueId=:mosqueId&screen=main&lang=lt
GET /api/community/notifications/:id?mosqueId=:mosqueId&lang=lt
```

Push registration now also accepts Lithuanian:

```json
{
  "token": "ExponentPushToken[...]",
  "deviceId": "device-123",
  "lang": "lt",
  "mosqueIds": ["64f000000000000000000001"]
}
```

When a Lithuanian device receives announcement or notification pushes, the backend uses the Lithuanian title/body.

## Halal Place changes

Halal Place `descriptionHtml` is now localized. Admin records should store:

```ts
descriptionHtml: {
  en: string;
  ru: string;
  lt: string;
};
```

The public halal endpoint now accepts `?lang=lt`, `?lang=ru`, or `?lang=en`:

```http
GET /api/locations/halal?lang=lt
```

The public response shape is intentionally preserved. `descriptionHtml` is still returned as a string:

```json
{
  "id": "64f000000000000000000001",
  "name": "Halal Restaurant",
  "descriptionHtml": "<p>Lithuanian description here.</p>"
}
```

Mobile app logic should request the current app language with halal places too. If the app language is Lithuanian, call:

```http
GET /api/locations/halal?lang=lt
```

Localized fields fall back to English if the requested language value is missing.

# Community multi-mosque feeds and mosque cities

Mosque records now require a stable `city` string. Public mosque lists include it and may be filtered with an exact, case-insensitive city query:

```http
GET /api/locations/mosques?city=Vilnius
```

Announcement and event feeds accept either the legacy singular query or a comma-separated multi-mosque query:

```http
GET /api/community/announcements?mosqueIds=id1,id2,id3&lang=lt
GET /api/community/events?mosqueIds=id1,id2,id3&lang=lt&deviceId=device-123
GET /api/community/announcements?mosqueId=id1&lang=lt
GET /api/community/events?mosqueId=id1&lang=lt&deviceId=device-123
```

`mosqueIds` contains 1-20 valid 24-character MongoDB ObjectIds. Whitespace around comma-separated IDs is ignored and repeated IDs are collapsed. Sending both `mosqueId` and `mosqueIds`, sending an empty component, omitting both parameters, using an invalid ID, or exceeding 20 supplied IDs returns HTTP 400 with the standard `VALIDATION_ERROR` body. Feed items match any selected mosque and each MongoDB document is returned once, including when it belongs to several selected mosques. Existing ordering, published/expiry filtering, response arrays, Lithuanian localization with English fallback, and event attendance fields are unchanged.

Event detail remains singular and verifies that the event belongs to the supplied `mosqueId`. When `mosqueId` is supplied to `POST /api/community/events/:id/join`, it must be one of the event's associated mosques. Join remains idempotent and returns `joined: true` with the updated `attendeeCount`.

Existing mosque records must be assigned a city before deployment. `npm run seed:locations` backfills the starter Vilnius mosque; the demo seed assigns cities to all demo mosques.

# 3. Change Events support

## Summary

The backend now has a separate Events feature. Events are similar to announcements, but they represent things users can attend. The mobile app should show a Join button for events when registration is enabled.

Events are mosque-scoped and localized in English, Russian and Lithuanian.

## Backend data model changes

A new `Event` model was added:

```ts
type Event = {
  id: string;
  title: {
    en: string;
    ru: string;
    lt: string;
  };
  image: string;
  descriptionHtml: {
    en: string;
    ru: string;
    lt: string;
  };
  mosqueIds: string[];
  eventDate: string;
  endDate?: string;
  locationType: "mosque" | "outside";
  locationMosqueId?: string;
  outsideLocation?: {
    address: string;
    lat: number;
    lng: number;
  };
  status: "draft" | "published" | "cancelled";
  registrationEnabled: boolean;
  capacity?: number;
  isPinned: boolean;
  attendeeCount: number;
  joined?: boolean;
  isFull: boolean;
};
```

A new `EventAttendance` model was added:

```ts
type EventAttendance = {
  eventId: string;
  deviceId: string;
  lang: "en" | "ru" | "lt";
  isActive: boolean;
  joinedAt: string;
  cancelledAt?: string;
};
```

Each device can only have one attendance record per event. Leaving an event deactivates the attendance instead of deleting it.

## Public mobile API changes

List published events:

```http
GET /api/community/events?mosqueId=:mosqueId&lang=lt&deviceId=:deviceId
```

Get one event:

```http
GET /api/community/events/:id?mosqueId=:mosqueId&lang=lt&deviceId=:deviceId
```

Join an event:

```http
POST /api/community/events/:id/join
```

Body:

```json
{
  "deviceId": "device-123",
  "lang": "lt",
  "mosqueId": "64f000000000000000000001"
}
```

Leave an event:

```http
POST /api/community/events/:id/leave
```

Body:

```json
{
  "deviceId": "device-123"
}
```

The event list/detail response returns localized `title` and `descriptionHtml` as strings:

```json
{
  "id": "64f000000000000000000001",
  "title": "Community dinner",
  "descriptionHtml": "<p>Join us after Maghrib.</p>",
  "eventDate": "2026-08-01T17:00:00.000Z",
  "registrationEnabled": true,
  "capacity": 100,
  "attendeeCount": 24,
  "joined": false,
  "isFull": false,
  "lang": "en"
}
```

## Mobile app behavior needed

The mobile app should show the Join button when:

- `registrationEnabled` is `true`
- `status` is `published`
- `isFull` is `false`
- the event has not ended
- the user has not already joined

If `joined` is `true`, show a Joined state. If the app supports cancelling attendance, call the leave endpoint.

When the user taps Join, call:

```http
POST /api/community/events/:id/join
```

After a successful join, update local UI using the returned `joined` and `attendeeCount`.

## Admin API changes

Admin event routes:

```http
GET /api/admin/events
POST /api/admin/events
GET /api/admin/events/:id
PUT /api/admin/events/:id
DELETE /api/admin/events/:id
GET /api/admin/events/:id/attendees
```

The admin panel now has an Events page under mosque settings and the sidebar. Admins can create/edit events and see attendee counts.

# 4. Change Calendar support

## Summary

The admin panel now has a Calendar page for mosque-scoped scheduling. It shows Events and Announcements together in one weekly calendar view.

Events and announcements use different colors:

- Events use green/teal.
- Announcements use purple.
- Events do not use red.

## Admin panel changes

A new Calendar route was added:

```http
/calendar
```

The Calendar page is available from:

- The main admin sidebar.
- The Mosque Settings shortcut menu.

The Calendar page lets an admin:

- Select a mosque.
- Move between weeks.
- Return to the current week with Today.
- See Events and Announcements in the same week grid.
- Create a new Event from the Calendar.
- Create a new Announcement from the Calendar.

Creating from Calendar opens the existing Event or Announcement admin form with the selected mosque and date prefilled.

## Data shown in Calendar

Events use:

```ts
eventDate
endDate
title
status
attendeeCount
capacity
```

Announcements use:

```ts
eventDate || date
endDate
title
status
```

The Calendar uses the existing admin APIs:

```http
GET /api/admin/events?mosqueId=:mosqueId
GET /api/admin/announcements?mosqueId=:mosqueId
```

No mobile app change is required for the admin Calendar itself.

# 5. Change admin roles: mosque managers and assistants

## Summary

The admin panel now has three staff roles:

- **Main admin** (`admin`): unchanged. Full access to every mosque and global feature. Creates mosques and mosque manager accounts.
- **Mosque manager** (`manager`): belongs to one mosque. Manages every mosque feature for that mosque only, and creates assistant accounts for it.
- **Assistant** (`assistant`): belongs to one mosque. Manages only the features the manager (or an admin) checked for them.

**No mobile app change is required.** Public `/api/*` endpoints are unchanged.

## Data model changes

`AdminUser` gains:

```ts
role: "admin" | "manager" | "assistant";
mosqueId?: string; // required for manager and assistant
permissions: Array<"mosque-profile" | "prayer-times" | "iqama-times" | "jummah-times" | "announcements" | "events" | "notifications">; // assistant only
```

Existing accounts keep `role: "admin"` and need no migration.

## Admin API changes

- New `GET /api/admin/me` returns `{ id, email, role, mosqueId, mosqueName, permissions }`, with `permissions` as the effective list.
- The `POST /api/admin/auth/login` response `user` now includes `permissions`, plus `mosqueId` for staff.
- `/api/admin/users` accepts `role`, `mosqueId` and `permissions`, and supports `role` and `mosqueId` list filters. Managers only see and manage assistants of their own mosque. A duplicate email returns 409 instead of 500.
- Managers and assistants are scoped to their mosque on every admin route. Out-of-scope records return 404; missing features and admin-only routes return 403.
- Announcements, events and notifications shared with several mosques stay admin-only. Staff create and see only items whose audience is exactly their mosque.
- `GET /api/admin/dashboard` returns mosque-scoped counts for staff: `{ announcements, events, notifications, prayerTimes, assistants }`.

See README "Staff roles" for the full rules.

# 6. Change announcements: weekly classes and an easier admin flow

## Summary

Announcements now come in two kinds:

- `general`: a one-time announcement (news, a special Jummah, an Eid program). This is every existing announcement; nothing changes for them.
- `class`: a weekly class, such as Arabic every Monday and Tuesday at 17:30. The backend sends a reminder push on the morning of each class day. Staff can cancel a single day, put the course on hold (for example during the instructor's vacation), resume it, or cancel the whole course. Each of these changes sends a push straight away.

A one-time announcement with a date can also send a reminder push on the morning of that day.

All changes are additive. Existing feeds, detail endpoints and push payloads keep their shape.

## Public mobile API changes

`GET /api/community/announcements` and `GET /api/community/announcements/:id` now return a `kind` on every item. Class items carry extra fields:

```ts
interface Announcement {
  // ...existing fields
  kind: "general" | "class";
  reminderTime?: string; // "HH:mm", local Vilnius time

  // only when kind === "class"
  classSchedule?: {
    days: Array<"monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday" | "sunday">;
    startTime: string; // "HH:mm"
    endTime?: string; // "HH:mm"
    startDate: string; // "YYYY-MM-DD", first day of the course
    endDate?: string; // "YYYY-MM-DD", last day of the course
  };
  classStatus?: "active" | "paused"; // ended courses are not returned
  pausedUntil?: string; // "YYYY-MM-DD"; when paused, the course restarts on this day (absent = until further notice)
  cancelledDates?: string[]; // upcoming "YYYY-MM-DD" days that are cancelled
  nextSession?: { date: string; startTime: string; endTime?: string } | null; // next class that really takes place
}
```

Feed rules:

- Classes that were cancelled, or whose `classSchedule.endDate` has passed, are not returned. Their detail endpoint returns 404.
- Paused classes stay in the feed, so users can see that the class is on hold and when it's back (`pausedUntil`, `nextSession`).
- `nextSession` already skips cancelled days, paused periods and a session that has already started today.

Suggested display for a class: "Every Mon & Tue · 17:30–19:00", then "Next class: Mon 24 Nov", or "On hold until 7 Dec" when paused, or a "Cancelled" badge when today's date is in `cancelledDates`.

## Push notifications

Announcement pushes keep `data.type: "announcement"` and `data.id`, so tapping a push still opens the announcement detail. Two fields are added:

```ts
data: {
  type: "announcement";
  id: string;
  mosqueIds: string[];
  kind: "general" | "class";
  reason:
    | "published" // first publish (title + description, as before)
    | "class-reminder" // morning of a class day
    | "event-reminder" // morning of a one-time announcement's day
    | "session-cancelled" // one class day cancelled
    | "session-restored" // a cancelled day is back on
    | "class-paused"
    | "class-resumed"
    | "class-ended"; // whole course cancelled
}
```

The push title is the announcement title. For anything other than `published`, the body is generated in the device language (en/ru/lt), for example "No class on Mon 24 Nov. The course continues as usual after that." (see `mobile-app-api-update.md` for every language)

## Admin API changes

- `POST` and `PUT /api/admin/announcements` accept:
  - `kind`: defaults to `general`, and can't be changed after creation.
  - `reminderTime`: `HH:mm`, or empty for no reminder.
  - `classSchedule`: required when `kind` is `class`.
  - `date`: now optional, and defaults to the creation time.
  The response adds `recipients`, the number of devices notified.
- `GET /api/admin/announcements` accepts `kind=class|general`. Class items include `classStatus` (`ended` once finished), `nextSession`, and `upcomingDays: Array<{ date, cancelled, paused }>` (the next 10 class days).
- New class actions. They need the `announcements` permission and are mosque-scoped. Each pushes to users when the class is published, and each returns `{ announcement, recipients }`:
  - `POST /api/admin/announcements/:id/cancel-date` `{ date }`: cancel one upcoming class day.
  - `POST /api/admin/announcements/:id/restore-date` `{ date }`: undo a cancelled day.
  - `POST /api/admin/announcements/:id/pause` `{ until? }`: put on hold, optionally until a return date.
  - `POST /api/admin/announcements/:id/resume`
  - `POST /api/admin/announcements/:id/end`: cancel the whole course. It's hidden from the app afterwards.
- Clearing an optional field on edit (event date, end date, reminder) now actually removes it. Before this change, an emptied value was silently kept.

## Admin panel changes

- **New**: asks what you want to post, a weekly class or a one-time announcement. Each opens a short, numbered form:
  - What it's about (with a tick per completed language)
  - When it is
  - Notifications
  - Where
  - Who should see it (main admins only, with an "All mosques" shortcut)
- **Buttons**: "Save as draft" and "Publish and notify" replace the status dropdown and the push checkbox.
- **Visibility**: the three date fields and the hide/delete checkboxes are now one "Show in the app" choice.
- **Weekly classes tab**: shows each class's schedule, status, next class, reminder time and cancelled days, with one-click "Cancel a day", "Put on hold" / "Resume" and "Cancel course".
- **Calendar**: shows a weekly class on each of its class days, leaving out cancelled and paused days.

# 7. Change for the mosque Smart TV display

## Summary

Backend and admin-panel support for the TV display (`tv-setup` branch). Every new field is optional and additive, but **two behaviour changes affect the mobile app too**:

- **Past events now disappear from the feed.** An announcement with an `eventDate` and no `visibleUntil` is hidden once its `endDate` has passed, or its `eventDate` when there's no `endDate`. Existing announcements whose events are over (for example the June and August 2026 test items) are no longer returned by `GET /api/community/announcements`, and their detail endpoint returns 404.
- **The feed order changed.** It's now: pinned first, then `displayOrder` ascending (missing last), then `date` newest first. It used to be pinned, then `createdAt`.

## 1. Announcements: TV fields

The admin model stores localized `{ en, ru, lt }` values. Public endpoints return them localized to `lang`, falling back to English. Empty values are **omitted**, so the TV keeps its own fallbacks.

```ts
// public response
category?: string; // ≤ 24 chars, e.g. "Education"
detailTags?: string[]; // ≤ 4 items, ≤ 30 chars each, e.g. ["Saturdays", "11:00 – 13:00", "Classroom 2"]
excerpt?: string; // ≤ 300 chars, plain text
```

Like titles, a category or detail tag must be written in all three languages, or left empty in all three.

## 2. Announcements: display order and visibility window

```ts
displayOrder?: number; // integer ≥ 0, lower first
visibleFrom?: string; // ISO date-time; missing = open
visibleUntil?: string; // ISO date-time; missing = open
```

The feed returns an announcement only while now is within `[visibleFrom, visibleUntil]`. An explicit `visibleUntil` overrides the "hide past events" rule. Weekly classes keep their own rules from section 6. `endDate` now means the event's end time, which the TV shows as a time range. It is no longer a visibility setting in the admin form.

## 3. Announcements: body text and excerpt

- Saving fails unless each language has visible text in `descriptionHtml` (markup alone like `<p></p>` doesn't count) or a non-empty `excerpt`.
- When an `excerpt` exists, the publish push uses it as the body.
- Existing announcements without text (for example "Learn Quran", which has no English or Lithuanian text) keep showing. They can't be saved again until text is added.

## 4. Prayer timetable and IQama rules

- **Exact IQama times** (`iqamaTimes.<prayer>`) must be after that prayer's Athan and before the next prayer's Athan on every timetable day from today on. The order is Fajr → Dhuhr → Asr → Maghrib → Isha, and Isha only needs to be after its own Athan. The check covers:
  - `PUT /api/admin/mosques/:id/iqama-offsets`
  - the timetable import `POST /api/admin/mosques/:id/prayer-times/import`
  - single timetable row create and update
  - CSV `/api/admin/import` for `iqama-times` and `prayer-times`, checked per mosque before anything is written

  A violation returns `400 { code: "IQAMA_OUT_OF_RANGE", message }`. The message names the prayer, the first failing date, both Athan times, and suggests using minutes after Athan. Minute offsets are not checked, and an Isha IQama after midnight should use an offset. This also covers item 4.3.
- **Isha is optional** in the timetable. On days without a fixed Isha time, leave it empty and the field is omitted. The admin API and imports now reject `--:--`. The admin spreadsheet upload turns `--:--` cells into empty Isha values, so the mosque's existing files still import.
- **Old data is not migrated.** Rows stored earlier with `"isha": "--:--"` stay in the database, but `GET /api/locations/mosques/:id/prayer-times` now **omits** any `--:--` value. The TV/app treats a missing `times.isha` as "no fixed Isha time".
- **islamo centras** already uses minute offsets for every prayer (Maghrib +5), so its settings pass these rules unchanged.

## 5. Jumu'ah IQama

```ts
jummahSchedule?: {
  allFridays: boolean;
  startDate?: string;
  endDate?: string;
  times: string[];
  iqamaTimes?: string[]; // iqamaTimes[i] is the IQama for times[i]
};
```

`iqamaTimes` is all-or-none, the same length as `times`, and each entry must be later than its Jumu'ah time. It's returned by `GET /api/locations/mosques`. The admin Jummah Times page has an optional IQama input next to each time, and the CSV import reads an `iqamaTimes` column (`|`-separated).

## 6. Mosque timezone

`GET /api/locations/mosques` returns `timezone` (IANA), with `"Europe/Vilnius"` for older records. Admins set it in the mosque form, and unknown zones are rejected. Note that weekly class reminders (section 6) still run on Europe/Vilnius time.

## 7. TV settings endpoint

Not built yet, as the request marks it for later.

## CSV import columns (announcements)

- `excerpt_en`, `excerpt_ru`, `excerpt_lt`
- `category_en`, `category_ru`, `category_lt`
- `detailTags_en`, `detailTags_ru`, `detailTags_lt` (`|`-separated, in the same order in each language)
- `displayOrder`, `visibleFrom`, `visibleUntil`

Mosques accept a `timezone` column.

## Admin panel

The announcement form has:
- A "Short summary" field (per language, with a character counter).
- An "On the mosque TV" box with a category and up to 4 detail tags.
- "Starts" and "Ends" for the event.
- A "Showing it in the app and on the TV" step with "Visible from", "Visible until", "Display order" and "Pin".

The one-time list shows each item's real visibility, for example "Hidden (over)" or "Until 21 Nov".

# 8. Change halal places into businesses (halal food and Muslim-owned services)

## Summary

Halal places are now **businesses**. Any Muslim-owned business can be listed: halal food places as before, and services such as a mechanic, barber or accountant. The app shows one screen with two tabs:

- **Food:** a fixed set of 4 categories, Restaurant, Fast food, Grocery and Halal supermarket, made from the old place types. Admins can rename them but not delete them.
- **Others:** every category an admin creates, for services.

Both tabs can be filtered by category. A business can have several categories, and if they come from both tabs it shows in both.

**The existing app keeps working unchanged.** `GET /api/locations/halal` without the new parameters returns exactly what it did before: the same Food places, order and fields, including the old `category`. New fields are only added to it, never removed. On upgrade the 4 Food categories were created, and every existing place was linked to the category matching its old type.

## Public mobile API

### Categories (new)

```http
GET /api/locations/business-categories?lang=lt&section=other
```

```ts
Array<{ id: string; name: string; section: "food" | "other"; businessCount: number }>
```

Only active categories are returned, sorted by the admin's sort order. `name` is localized, falling back to English. Leave out `section` to get both tabs.

### Businesses

```http
GET /api/locations/halal?lang=lt&section=food|other|all&categoryId=:id&city=Kaunas
```

- **No `section` and no `categoryId`:** the old response, with Food places that have coordinates only.
- **`section=food` or `section=other`:** that tab. Use `section=all` for both.
- **`categoryId`:** one category, for the filter chips.
- **`city`:** matches the business city, the cities it serves, and businesses that serve all of Lithuania.
- **Still supported:** `category`, `foodCategory` and `country`.

The response adds these fields:

```ts
{
  categoryIds: string[];
  categories: Array<{ id: string; name: string; section: "food" | "other" }>; // localized
  sections: Array<"food" | "other">; // tabs this business appears in
  category?: "restaurant" | "grocery" | "fast_food" | "supermarket_halal"; // old field; only on Food places
  locationType: "shop" | "mobile"; // "mobile" = comes to the customer, may have no address/lat/lng
  address?: string; lat?: number; lng?: number; // always present for "shop"
  serviceCities?: string[]; // cities a business serves
  serviceAllLithuania?: true;
  website?: string; instagram?: string; facebook?: string; // full https:// links
  whatsapp?: string; // phone number, e.g. "+370 600 00000"
  openingHours?: Partial<Record<"monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday" | "sunday", { open: string; close: string }>>;
  // a missing day = closed; close < open means it closes after midnight (e.g. 18:00–02:00)
  hours?: string; // old one-line "HH:mm-HH:mm", now derived from openingHours (most common range)
  gallery?: string[]; // up to 6 extra photo URLs; `image` stays the cover
}
```

- **No-map businesses:** a business with `locationType: "mobile"` may have no coordinates, so show it in lists but not on a map.
- **Cuisines:** `GET /api/locations/halal/categories` still returns restaurant cuisines, unchanged.

## Admin

- **Who manages businesses:** main admins manage all of them. Mosque managers, and assistants given the new **Businesses** permission, can add businesses and see, edit and hide only the ones their mosque added. A manager's business goes live immediately. Existing places have no owning mosque, so only main admins can edit them, unless an admin sets "Managed by" to a mosque.
- **Categories (main admin only):** `GET/POST/PUT/DELETE /api/admin/business-categories`.
  - New categories always go to the Others tab.
  - Food categories can only be renamed.
  - Deleting a category still used by active businesses returns `409 CATEGORY_IN_USE`.
  - Category names must be unique among active categories, in any language and ignoring case; a duplicate returns `409 DUPLICATE_CATEGORY`. A new category is added at the end of the Others list unless a `sortOrder` is given.
  - Staff with the Businesses permission can list categories.
- **Business API:** `/api/admin/halal-places` takes and returns the fields above, plus `ownerMosqueId` (admin-only, never public). Filters: `section`, `categoryId`, `city` (including served cities), `ownerMosqueId`, `active`. Deleting still hides the business (soft delete).
- **Validation:**
  - at least one category
  - a shop needs an address picked from the suggestions
  - a mobile service needs cities, or "all of Lithuania"
  - links must be `https://` addresses
  - at most 6 gallery photos
  - tags (`foodCategories`) apply to Restaurant and Fast food; average meal cost only to Restaurant
- **CSV import (`halal-places`):** a `categories` column (`|`-separated names in any language). The old `category` column still works. New columns: `locationType`, `serviceCities`, `serviceAllLithuania`, `website`, `instagram`, `facebook`, `whatsapp`, `gallery`, `ownerMosqueName`.
- **Admin panel:**
  - **Businesses page:** Food and Others tabs, category chips, a city filter, "Show hidden", and cards.
  - **Inline categories:** main admins can also create a category from inside the business editor ("+ New category"), and it's selected straight away.
  - **New editor**, in steps: what it is, photos, description, where, contact, opening hours (day by day, "next day" closing, "Copy Monday to every day"), offer, and visibility.
  - **Business Categories page:** for main admins.

# 9. Change mosques: richer profile, today's overview and a new admin flow

## Summary

The admin Mosques flow was rebuilt, and mosques gained optional profile details the app can show:
- contact links
- a three-language description
- facilities and khutbah languages
- donation details
- weekly opening hours

**The existing app keeps working.** `GET /api/locations/mosques` returns the same fields with the same values as before. I checked this against a saved copy of the responses. New fields appear only when a mosque has them.

## Public mobile API

`GET /api/locations/mosques?lang=en|ru|lt` may now also return:

```ts
{
  descriptionHtml?: string; // still a plain string: localized to `lang` (English fallback) when stored in 3 languages
  email?: string;
  website?: string; instagram?: string; facebook?: string; // full https:// links
  facilities?: Array<"parking" | "sisters-area" | "wudu" | "wheelchair" | "library" | "kids-area" | "classes" | "funeral-services">;
  khutbahLanguages?: Array<"ar" | "lt" | "en" | "ru" | "tr">;
  donation?: {
    iban?: string; // normalized, no spaces, e.g. "LT121000011101001000"
    recipient?: string; // account holder
    paymentUrl?: string; // online donation link
    note?: string; // localized to `lang`
  };
  openingHours?: Partial<Record<"monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday" | "sunday", { open: string; close: string }>>;
  // a missing day = closed; close < open = after midnight
  hours?: string; // old one-line "HH:mm-HH:mm", now derived from openingHours
}
```

- **Description:** older mosques keep a single-language description, returned as-is. Once an admin saves it in three languages, it's returned in the requested language.
- **Old Jumu'ah field:** `jumuahTimes { first, second }` can no longer be edited, but it is still returned for old app versions. Use `jummahSchedule`.

## Admin API

- **`GET /api/admin/mosques`:**
  - accepts `active=true|false`
  - search also matches the city
  - `health=true` adds `health: { lastTimetableDate, managerCount, checklist }` to each mosque
- **`GET /api/admin/mosques/:id/overview` (new):** open to any staff of the mosque. Returns:
  - today's date in the mosque's timezone
  - today's prayers, `[{ key, label, athan?, iqama?, iqamaNextDay?, iqamaRule? }]`, with the IQama computed exactly as the app computes it
  - the Jumu'ah schedule
  - a setup checklist, `[{ key, level: "ok" | "warning" | "error", message }]`, covering: timetable missing, ended or ending within 30 days, today missing, prayers without IQama, no Jumu'ah, no manager (main admins only), no photo, deactivated
  - team counts (admins and managers only)
  - counts of published announcements, upcoming events and active notifications
- **`PUT /api/admin/mosques/:id` and `POST /api/admin/mosques`:** accept the fields above.
  - A cleared field is removed.
  - A description must be in all three languages or none. The old single string is still accepted.
  - An IBAN needs an account holder, and the donation note must be in all three languages or none.
  - Staff still can't change `isActive` or `sortOrder`.
- **`POST /api/admin/mosques/:id/reactivate` (new, main admins):** the counterpart to `DELETE`, which deactivates a mosque. Deactivating hides the mosque from the app and signs out its managers and assistants. Reactivating restores both.
- **CSV import (`mosques`):** new columns `descriptionHtml_en`, `descriptionHtml_ru`, `descriptionHtml_lt` (the old `descriptionHtml` column still works), `email`, `website`, `instagram`, `facebook`, `facilities` and `khutbahLanguages` (both `|`-separated), `donationIban`, `donationRecipient`, `donationUrl`.

## Admin panel

- **Mosques list:** cards with the photo, a Live or Deactivated badge, and the most important setup issue ("All set up", "The prayer timetable ends on …"). It has search, a city filter and "Show deactivated".
- **Each mosque has its own page** (`/mosques/:id`) with tabs:
  - **Overview:** today's Athan and IQama as the app and TV show them, the setup checklist with "Fix" buttons, shortcuts to Announcements, Events, Notifications and Calendar, and facilities.
  - **Profile:** edited on the page, with a save bar that stays at the bottom of the screen, "Undo changes", and a "Check on the map" link.
  - **Prayer times, IQama and Jummah:** the existing editors, now inside the page.
  - **Team** (for managers: **Assistants**).
- **Who sees what:**
  - Tabs follow permissions.
  - Main admins get Deactivate and Reactivate, with a clear warning.
  - Managers and assistants go straight to their own mosque from **My Mosque**. Every staff member now has My Mosque, though an assistant without the Mosque profile permission only sees Overview.
- **New mosque:** the same form on its own page (`/mosques/new`). It opens the new mosque's page afterwards.
- **Removed:** the old Settings dialog and the generic mosque table/form.
- **Phones:** every mosque screen was checked at 390px wide, with no sideways scrolling.

# 10. Tags for Fast food businesses

- **Tags** are the existing `foodCategories` array (e.g. `["Pizza", "Kebab"]`); the admin panel now calls them "Tags" instead of "Cuisines".
- They can now be set on **Fast food** businesses as well as Restaurants. Average meal cost is still Restaurant-only.
- **Public API:** no shape changes. `foodCategories` is returned on Fast food places too, `GET /api/locations/halal?foodCategory=Pizza` matches them, and `GET /api/locations/halal/categories` now lists tags from Restaurant and Fast food places.

# 11. Owner consent for business listings

Businesses added from now on stay out of the app until their owner signs a listing consent.

- **Who is affected:** only businesses created in the admin panel after this change (`consentStatus: "pending"`). Businesses that already existed, CSV imports and seeds have no status and stay visible as before. This replaces "A manager's business goes live immediately" from section 8.
- **Signing:** in person (the owner signs on the admin's phone or tablet) or through a private link the admin sends by WhatsApp or email. The owner reads the text in English, Russian or Lithuanian, enters their first name and surname (and, optionally, a phone number), ticks "I agree" and signs with a finger or mouse.
- **What is stored:** a `BusinessConsent` record with the signer's name, optional phone number, the signature (PNG, kept in the database, never in `/uploads`), the exact text shown and its version, the language, the business details covered (including any discount and promo code), the date, the method, IP and browser. Withdrawn consents are kept as records.
- **Public app API:** no new fields. `GET /api/locations/halal`, `GET /api/locations/business-categories` (counts) and `GET /api/locations/halal/categories` (tags) leave out businesses whose consent is pending or withdrawn. `consentStatus` is never returned.
- **New public endpoints (signing page, not for the app):** `GET /api/consent/:token?lang=` returns the business name, address, photo and consent text; `POST /api/consent/:token` with `{ firstName, lastName, phone?, signature, lang, agree: true, shown }` signs. `shown` is the text the signer read (`{ version, paragraphs, agree }`); if the business changed meanwhile it returns `409 CONSENT_TEXT_CHANGED` and the page reloads the text. Links are single-use, expire after 30 days, are stored only as a hash, and a new link cancels the previous one.
- **Admin endpoints** (Businesses permission, own mosque only): `GET /api/admin/halal-places/:id/consent`, `POST .../consent/link`, `POST .../consent/sign`, `POST .../consent/withdraw`. Withdrawing hides the business again.
- **Admin panel:** after "Add business" the consent dialog opens ("Sign here" / "Send a link"). Cards show "Awaiting consent", "Consent signed" or "Consent withdrawn", and every card has a Consent button, including older businesses. The signing page is `/sign/:token` and needs no login.
- **Wording:** the consent text is in `server/src/utils/consent.ts` (bump `CONSENT_VERSION` when it changes). It is a template and should be checked by a lawyer.
