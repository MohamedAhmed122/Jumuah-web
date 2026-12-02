# Mobile app & TV: API update guide

This document describes every backend change made for the Jumuah mobile app (Expo React Native) and the mosque Smart TV display (`tv-setup` branch). It is written so the app can be updated **without further questions**. Every request, response field, rule and edge case is listed here. The JSON examples are real responses from the updated backend, with only the image host shortened.

---

## 0. Ground rules (read first)

1. **Nothing was removed or renamed.** Every field and endpoint the app uses today still exists with the same name and type. The current app keeps working. The new features are **additive**.
2. **New fields are optional and omitted when empty.** Never assume a new field exists. Use `?.` and fallbacks everywhere. Example: `category` is only present when an admin filled it in.
3. **The server already filters and sorts.** Show lists **in the order received**. Don't re-sort announcements by date, and don't filter out past items yourself.
4. **Always send `lang`** (`en`, `ru` or `lt`) as before. Every localized field comes back as a **plain string** in that language, falling back to English.
5. **Times and dates:**
   - `HH:mm` and `YYYY-MM-DD` values are **mosque-local wall-clock values**. Use the mosque's `timezone`, which is always `"Europe/Vilnius"` today.
   - ISO date-times (`eventDate`, `endDate`, `visibleFrom`, `visibleUntil`, `date`) are UTC instants. Convert them to local time for display.
6. **No authentication** is needed for any endpoint here (public API). The base path is still `/api`.

### What changed, at a glance

| # | Area | Must the app change? | Section |
|---|---|---|---|
| A | Prayer times: Isha can be **missing** (no more `"--:--"`) | **Yes, required** (crash risk) | §2 |
| B | Announcement feed hides past events and has a new order | Yes, small (keep server order, handle an empty list) | §3.1 |
| C | Weekly classes inside the announcement feed (`kind: "class"`) | Yes, a new card variant | §3.4 |
| D | Announcement TV fields: `category`, `detailTags`, `excerpt` | Yes (TV) / optional (phone) | §3.3 |
| E | Push notification payload: `kind` and `reason` | Small (handle a 404 after `class-ended`) | §4 |
| F | Jumu'ah IQama times, mosque `timezone` | Yes (TV) / optional (phone) | §5 |
| G | Mosque details: description, contact, facilities, khutbah languages, donation, opening hours | New UI | §6 |
| H | Businesses: Food / Others tabs with categories (was "Halal places") | New UI | §7 |

---

## 1. Endpoint list

| Method | Path | Status |
|---|---|---|
| GET | `/api/locations/mosques?lang=&city=` | **New optional fields** (§6) |
| GET | `/api/locations/mosques/:id/prayer-times?from=YYYY-MM-DD&to=YYYY-MM-DD` | **`times.isha` may be missing** (§2) |
| GET | `/api/community/announcements?mosqueId=` or `?mosqueIds=id1,id2&lang=` | **Filtering, order and new fields changed** (§3) |
| GET | `/api/community/announcements/:id?mosqueId=&lang=` | Same as the feed, for one item (§3) |
| GET | `/api/locations/halal?lang=&section=&categoryId=&city=&category=&foodCategory=&country=` | **New params and fields** (§7) |
| GET | `/api/locations/business-categories?lang=&section=` | **New endpoint** (§7) |
| GET | `/api/locations/halal/categories` | Unchanged (restaurant cuisines) |
| GET/POST | `/api/community/events…`, `/api/community/notifications…`, `/api/quiz/daily`, `/api/push/register`, `/api/health` | Unchanged |

---

## 2. Prayer times: Isha can be missing (REQUIRED)

`GET /api/locations/mosques/:id/prayer-times?from=2026-06-20&to=2026-06-20`

On high-latitude summer days without a fixed Isha time, the `isha` key is **absent**. Before, it was the string `"--:--"`. The backend now never sends `"--:--"`. Old rows stored that way are cleaned when served.

```json
[
  {
    "id": "6a81c516a8d0f5a56d4807e8",
    "times": { "fajr": "01:21", "dhuhr": "13:26", "asr": "17:51", "maghrib": "22:04" },
    "date": "2026-06-20",
    "mosqueId": "6a81c51616cbb852eeabda9c",
    "createdAt": "2026-08-16T14:11:34.113Z",
    "updatedAt": "2026-08-16T14:11:34.113Z"
  }
]
```

```ts
type PrayerKey = "fajr" | "dhuhr" | "asr" | "maghrib" | "isha";
interface MosquePrayerTime {
  id: string;
  mosqueId: string;
  date: string; // "YYYY-MM-DD"
  times: {
    fajr: string;
    dhuhr: string;
    asr: string;
    maghrib: string;
    isha?: string; // ← may be missing. Always "HH:mm" when present.
  };
}
```

**What to do:**
- Treat a missing `isha` exactly as you treated `"--:--"`: no fixed time, so use the app's high-latitude fallback (Maghrib + 75 min) or show "—".
- Keep accepting `"--:--"` defensively, but it won't arrive any more.
- **Never** read `times.isha.split(...)` or similar without a check.
- Fajr, Dhuhr, Asr and Maghrib are always present.

### IQama computation (unchanged rules, now guaranteed by the backend)

Each prayer has **either** an offset in `mosque.iqamaOffsets[prayer]` (minutes after Athan) **or** an exact time in `mosque.iqamaTimes[prayer]` (`"HH:mm"`). Never both. Either may be missing for a prayer, meaning no IQama.

- **Offset:** IQama = Athan + minutes. This can pass midnight, e.g. Isha 23:30 + 60 = 00:30 the **next day**. Handle the day rollover.
- **Exact time:** the backend now guarantees it is **after** that prayer's Athan and **before** the next prayer's Athan on every timetable day. So an exact time never needs a day rollover.
- **No Isha Athan:** if Isha is missing that day, there is no Isha Athan to add an offset to. Either skip the Isha IQama or apply your fallback Isha time first.

---

## 3. Announcements

### 3.1 Feed behaviour changes

`GET /api/community/announcements?mosqueId=<id>&lang=lt` (or `?mosqueIds=id1,id2,…`, max 20, comma-separated, with the same rules as before)

The server now returns an announcement only when **all** of these hold:
- `status` is published. This is unchanged.
- **Visibility window:**
  - `visibleFrom` is missing or in the past
  - `visibleUntil` is missing or in the future
- **Past events are hidden.** If `visibleUntil` is not set and the item has an `eventDate`, it disappears once its `endDate` has passed, or its `eventDate` when there's no `endDate`.
- **Weekly classes** (`kind: "class"`) that were cancelled for good, or are past their last day, are not returned.
- The old `hideAfterEndDate` rule still applies.

**Order:** pinned first (`isPinned: true`), then `displayOrder` ascending (missing = last), then `date` newest first. **Render in the order received.**

The feed can legitimately be **empty**. Show a friendly empty state such as "No announcements right now".

`GET /api/community/announcements/:id?mosqueId=<id>&lang=en` applies the same visibility rules. A hidden or past item returns **404** `{ "message": "Announcement not found" }`.

### 3.2 Full type (as returned to the app)

```ts
type Lang = "en" | "ru" | "lt";
type Weekday = "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday" | "sunday";

interface Announcement {
  id: string;
  kind: "general" | "class"; // NEW. "general" = one-time announcement (all old items). "class" = weekly class.
  title: string; // localized
  descriptionHtml: string; // localized rich HTML (may be just "<p></p>" when `excerpt` is set)
  image: string; // URL
  mosqueIds: string[];
  date: string; // ISO, publish date
  eventDate?: string; // ISO, when it happens (one-time only)
  endDate?: string; // ISO, when it ends (one-time only). Together with eventDate = time range.
  locationType: "mosque" | "outside";
  locationMosqueId?: string;
  outsideLocation?: { address: string; lat: number; lng: number };
  isPinned: boolean;
  lang: Lang;

  // NEW: TV / display fields (all optional, localized plain strings)
  excerpt?: string; // ≤ 300 chars plain text. Prefer over stripping descriptionHtml.
  category?: string; // ≤ 24 chars, e.g. "Education". Shown uppercase in a pill.
  detailTags?: string[]; // ≤ 4 items, ≤ 30 chars each, e.g. ["Saturdays", "11:00 – 13:00", "Classroom 2"]
  displayOrder?: number; // already applied in the server order
  visibleFrom?: string; // ISO, already applied by the server
  visibleUntil?: string; // ISO, already applied by the server
  reminderTime?: string; // "HH:mm", the server sends a morning reminder push at this time. Informational.

  // NEW: only when kind === "class"
  classSchedule?: {
    days: Weekday[]; // in week order, e.g. ["monday", "tuesday"]
    startTime: string; // "HH:mm", mosque-local
    endTime?: string; // "HH:mm"
    startDate: string; // "YYYY-MM-DD", first day of the course
    endDate?: string; // "YYYY-MM-DD", last day (absent = runs until cancelled)
  };
  classStatus?: "active" | "paused"; // ended courses are never returned
  pausedUntil?: string; // "YYYY-MM-DD": the course restarts on this day. Absent while paused = "until further notice".
  cancelledDates?: string[]; // upcoming "YYYY-MM-DD" days that are cancelled (past days are not listed)
  nextSession?: { date: string; startTime: string; endTime?: string } | null; // next class that REALLY happens
}
```

The response also contains admin-side fields such as `status`, `sendPushOnPublish`, `hideAfterEndDate`, `deleteAfterEndDate`, `createdAt` and `updatedAt`. Ignore them.

### 3.3 TV announcement slide (and optional use on the phone)

| TV element | Use | Fallback when missing |
|---|---|---|
| Category pill | `category` (uppercase it) | `"Event"` if `eventDate` exists, else `"Announcement"`. For `kind === "class"` use `"Class"`. |
| Title | `title` | |
| Body (≈4 lines) | `excerpt` | Strip `descriptionHtml` to plain text |
| Detail chips | `detailTags` | One-time: the event date, the time range from `eventDate`–`endDate`, and the mosque name or `outsideLocation.address`. Class: the §3.4 schedule text, `nextSession` and the mosque name. |

Take the slide order straight from the feed order.

### 3.4 Weekly classes (`kind: "class"`)

Examples: "Arabic every Saturday and Sunday at 17:30", or a Quran circle. A class stays in the feed while it runs, **including while paused**, so users see it's on hold. It has no `eventDate` or `endDate`.

How to render a class card or detail:
1. **Schedule line:** "Every {days} · {startTime}–{endTime}". Localize the weekday names, and join them with commas plus "&" before the last, e.g. "Every Sat & Sun · 17:30–19:00". When all 7 days are listed, use "Every day". If `classSchedule.endDate` exists, add "until {endDate}".
2. **Status line:**
   - `classStatus === "paused"`: "On hold" and, if `pausedUntil` is set, "· back on {pausedUntil}". Use an amber or warning style.
   - Otherwise, if `nextSession` exists: "Next class: {weekday, date} at {startTime}".
   - If `nextSession` is `null`: "No upcoming class".
3. **Cancelled days:** if today's local date is in `cancelledDates`, show a red badge "Cancelled today". Otherwise list the upcoming cancelled days, e.g. "No class on Sat 21 Nov".
4. Never calculate the next session yourself. Use `nextSession`, which already skips cancelled days, paused periods and a session that already started today.

Real feed response (`lang=lt`): one one-time announcement with TV fields, one active class with a cancelled day, and one paused class.

```json
[
  {
    "id": "6b009457f12b67ab27ae8482",
    "kind": "general",
    "title": "Ypatinga Džuma šį penktadienį",
    "image": "https://<API_HOST>/uploads/1781880582383-images.png",
    "descriptionHtml": "<p>Svečio chutba ir pietūs po maldos.</p>",
    "mosqueIds": ["6a81c51616cbb852eeabda9c"],
    "eventDate": "2026-11-23T11:15:00.000Z",
    "endDate": "2026-11-23T13:00:00.000Z",
    "locationType": "mosque",
    "locationMosqueId": "6a81c51616cbb852eeabda9c",
    "status": "published",
    "sendPushOnPublish": false,
    "hideAfterEndDate": false,
    "deleteAfterEndDate": false,
    "isPinned": true,
    "displayOrder": 1,
    "reminderTime": "08:00",
    "date": "2026-11-20T18:41:27.430Z",
    "createdAt": "2026-11-20T18:41:27.431Z",
    "updatedAt": "2026-11-20T18:41:27.431Z",
    "excerpt": "Svečio chutba ir pietūs po maldos.",
    "category": "Bendruomenė",
    "detailTags": ["Penktadienis", "13:15 – 15:00", "Pagrindinė salė"],
    "lang": "lt"
  },
  {
    "id": "6b009457f12b67ab27ae848c",
    "kind": "class",
    "title": "Korano mokymasis atmintinai",
    "image": "https://<API_HOST>/uploads/1781880582383-images.png",
    "descriptionHtml": "<p>Hifzo būrelis vaikams.</p>",
    "mosqueIds": ["6a81c51616cbb852eeabda9c"],
    "locationType": "mosque",
    "locationMosqueId": "6a81c51616cbb852eeabda9c",
    "status": "published",
    "isPinned": false,
    "reminderTime": "08:00",
    "classSchedule": { "days": ["saturday", "sunday"], "startTime": "11:00", "endTime": "13:00", "startDate": "2026-11-20" },
    "classStatus": "paused",
    "pausedUntil": "2026-12-11",
    "cancelledDates": [],
    "nextSession": { "date": "2026-12-12", "startTime": "11:00", "endTime": "13:00" },
    "date": "2026-11-20T18:41:27.440Z",
    "lang": "lt"
  },
  {
    "id": "6b009457f12b67ab27ae8485",
    "kind": "class",
    "title": "Arabų kalba pradedantiesiems",
    "image": "https://<API_HOST>/uploads/1781880582383-images.png",
    "descriptionHtml": "<p>Mokomės skaityti ir rašyti arabiškai.</p>",
    "mosqueIds": ["6a81c51616cbb852eeabda9c"],
    "locationType": "mosque",
    "locationMosqueId": "6a81c51616cbb852eeabda9c",
    "status": "published",
    "isPinned": false,
    "reminderTime": "08:00",
    "classSchedule": { "days": ["saturday", "sunday"], "startTime": "17:30", "endTime": "19:00", "startDate": "2026-11-20" },
    "classStatus": "active",
    "cancelledDates": ["2026-11-21"],
    "nextSession": { "date": "2026-11-22", "startTime": "17:30", "endTime": "19:00" },
    "category": "Švietimas",
    "date": "2026-11-20T18:41:27.434Z",
    "lang": "lt"
  }
]
```

In this example, the event at 13:15 Vilnius time is `11:15Z` because Vilnius is UTC+2 in winter. Always convert ISO times to local time.

---

## 4. Push notifications

Pushes are sent with Expo. The device language is the one registered through `POST /api/push/register`, which is unchanged. **Title and body are already localized** by the server, so just display them.

### 4.1 Announcement pushes (`data.type === "announcement"`)

```ts
interface AnnouncementPushData {
  type: "announcement"; // unchanged
  id: string; // announcement id (unchanged)
  mosqueIds: string[]; // unchanged
  kind: "general" | "class"; // NEW
  reason: // NEW
    | "published" // first publish. Body = excerpt, or the stripped description.
    | "event-reminder" // morning of a one-time announcement's day ("Reminder: today at 13:15.")
    | "class-reminder" // morning of a class day ("Class today at 17:30. See you there!")
    | "session-cancelled" // one class day cancelled ("No class on Sat 21 Nov. The course continues as usual after that.")
    | "session-restored" // a cancelled day is back on
    | "class-paused" // course on hold ("Classes are on hold. They resume on Fri 11 Dec.")
    | "class-resumed" // back on the usual schedule
    | "class-ended"; // whole course cancelled ("This course has been cancelled.")
}
```

Example bodies in each language, exactly as sent:

| reason | en | ru | lt |
|---|---|---|---|
| class-reminder | Class today at 17:30. See you there! | Занятие сегодня в 17:30. Ждём вас! | Užsiėmimas šiandien 17:30. Laukiame jūsų! |
| event-reminder | Reminder: today at 13:15. | Напоминание: сегодня в 13:15. | Priminimas: šiandien 13:15. |
| session-cancelled | No class on Sat 21 Nov. The course continues as usual after that. | Занятия в субботу, 21 ноября, не будет. Дальше курс продолжается как обычно. | Lapkričio 21 d. užsiėmimo nebus. Vėliau kursas tęsiasi kaip įprasta. |
| class-paused | Classes are on hold. They resume on Fri 11 Dec. | Занятия приостановлены. Возобновятся в пятницу, 11 декабря. | Užsiėmimai sustabdyti. Jie vėl vyks nuo gruodžio 11 d. |
| class-ended | This course has been cancelled. | Этот курс отменён. | Šis kursas atšauktas. |

The push title is always the announcement title in the device language.

**Tap behaviour:** keep today's behaviour and open the announcement detail with `GET /api/community/announcements/:id?mosqueId=<a mosque in data.mosqueIds>&lang=`.
- **After `class-ended`,** the course is no longer returned and the detail gives **404**. Don't show an error screen. Show the push text as a message (or a toast), then open the announcement list.
- **Optional:** after a `session-cancelled`, `session-restored`, `class-paused` or `class-resumed` push, refresh the announcement feed so the class card shows the new status.

### 4.2 Notification pushes (`data.type === "notification"`)

Unchanged.

---

## 5. Jumu'ah IQama and mosque timezone (TV)

Both come from `GET /api/locations/mosques`.

```json
"jummahSchedule": {
  "allFridays": true,
  "times": ["13:40", "14:30"],
  "iqamaTimes": ["13:55", "14:45"]
},
"timezone": "Europe/Vilnius"
```

- `jummahSchedule.iqamaTimes` is **optional**. When present, it has the same length as `times`, and `iqamaTimes[i]` is the IQama for `times[i]`, always later than it. When present, run the Jumu'ah IQama countdown and alert exactly as for other prayers. When absent, behave as today (Athan alert only).
- `jummahSchedule.allFridays` is unchanged. When `false`, the schedule applies only to Fridays between `startDate` and `endDate`.
- `timezone` is always present, as an IANA name, `"Europe/Vilnius"` today. On the TV, compare it with the device timezone (`Intl.DateTimeFormat().resolvedOptions().timeZone`). If they differ, show a warning: "This TV's timezone (X) doesn't match the mosque's (Y). Prayer times may be wrong."
- The old `jumuahTimes: { first, second }` field may still appear on old records. Prefer `jummahSchedule`.

---

## 6. Mosque details

`GET /api/locations/mosques?lang=lt` returns, per mosque, all previous fields plus the **optional** fields below. All new fields are omitted when not set. Today most mosques have none of them, so the UI must hide each section when its data is missing.

```ts
type Facility = "parking" | "sisters-area" | "wudu" | "wheelchair" | "library" | "kids-area" | "classes" | "funeral-services";
type KhutbahLanguage = "ar" | "lt" | "en" | "ru" | "tr";

interface Mosque {
  // existing
  id: string; name: string; city: string; address: string; lat: number; lng: number;
  image?: string; phone?: string; isActive: boolean; sortOrder?: number;
  iqamaOffsets?: Partial<Record<PrayerKey, number>>;
  iqamaTimes?: Partial<Record<PrayerKey, string>>;
  jummahSchedule?: { allFridays: boolean; startDate?: string; endDate?: string; times: string[]; iqamaTimes?: string[] };
  timezone: string; // always present
  descriptionHtml?: string; // still a plain string. Now localized to `lang` when the mosque has 3 languages.
  hours?: string; // old one-line "HH:mm-HH:mm" (most common range of openingHours)

  // NEW
  email?: string;
  website?: string; // full https:// URL
  instagram?: string; // full https:// URL
  facebook?: string; // full https:// URL
  facilities?: Facility[];
  khutbahLanguages?: KhutbahLanguage[];
  donation?: {
    iban?: string; // normalized: no spaces, uppercase
    recipient?: string; // account holder; always present when iban is
    paymentUrl?: string; // https:// online donation link
    note?: string; // localized to `lang`
  };
  openingHours?: Partial<Record<Weekday, { open: string; close: string }>>; // building opening hours (NOT prayer times)
}
```

Real response (`lang=lt`, all new fields filled in):

```json
{
  "id": "6a81c51616cbb852eeabda9c",
  "name": "islamo centras",
  "address": "1A, Rugių g., Jeruzalė, Verkių seniūnija, Vilnius, Vilnius city municipality, Vilnius County, 08018, Lithuania",
  "city": "Vilnius",
  "hours": "05:00-23:00",
  "image": "https://<API_HOST>/uploads/1781880582383-images.png",
  "isActive": true,
  "lat": 54.741257,
  "lng": 25.2753623,
  "phone": "+370 600 00000",
  "sortOrder": 1,
  "iqamaOffsets": { "fajr": 44, "dhuhr": 10, "asr": 10, "maghrib": 5, "isha": 60 },
  "jummahSchedule": { "allFridays": true, "times": ["13:40", "14:30"], "iqamaTimes": ["13:55", "14:45"] },
  "email": "info@example.com",
  "website": "https://example.com",
  "instagram": "https://instagram.com/example",
  "facebook": "https://facebook.com/example",
  "facilities": ["parking", "sisters-area", "wudu", "wheelchair"],
  "khutbahLanguages": ["ar", "lt", "ru"],
  "openingHours": {
    "monday": { "open": "05:00", "close": "23:00" },
    "tuesday": { "open": "05:00", "close": "23:00" },
    "wednesday": { "open": "05:00", "close": "23:00" },
    "thursday": { "open": "05:00", "close": "23:00" },
    "friday": { "open": "05:00", "close": "23:30" },
    "saturday": { "open": "06:00", "close": "22:00" }
  },
  "timezone": "Europe/Vilnius",
  "descriptionHtml": "<p>Pagrindinė Vilniaus mečetė.</p>",
  "donation": {
    "iban": "LT121000011101001000",
    "recipient": "Islamo centras",
    "paymentUrl": "https://example.com/donate",
    "note": "Naujam stogui"
  },
  "createdAt": "2026-08-16T14:11:34.096Z",
  "updatedAt": "2026-11-20T18:41:27.384Z"
}
```

### 6.1 How to show it (mosque detail screen)

Add these sections, each hidden when its data is missing:

1. **About:** render `descriptionHtml` with the existing HTML renderer.
2. **Contact:** a row of buttons:
   - phone → `tel:`
   - email → `mailto:`
   - website, Instagram, Facebook → open the URL
3. **Facilities:** chips with icons, using the labels table below. For `khutbahLanguages`, show one line, "Khutbah: Arabic, Lithuanian, Russian".
4. **Opening hours:** 7 rows, Monday → Sunday.
   - A missing day means **"Closed"**.
   - If `close < open`, it closes after midnight, so show e.g. "18:00 – 02:00".
   - Highlight today's row, using the mosque timezone.
   - If `openingHours` is missing but `hours` is set, show `hours` as one line.
5. **Support this mosque** (only if `donation` exists):
   - `recipient`
   - `iban` grouped in 4s (e.g. "LT12 1000 0111 0100 1000"), with a **Copy** button
   - `note`
   - a **Donate online** button that opens `paymentUrl` (only if present)

**Labels** (the API returns codes; translate them in the app):

| Code | en | ru | lt |
|---|---|---|---|
| parking | Parking | Парковка | Automobilių stovėjimo aikštelė |
| sisters-area | Sisters' prayer area | Женский молельный зал | Moterų maldos vieta |
| wudu | Wudu area | Место для омовения | Apsiprausimo (vudu) vieta |
| wheelchair | Wheelchair access | Доступ для колясок | Pritaikyta vežimėliams |
| library | Library | Библиотека | Biblioteka |
| kids-area | Kids' area | Детская зона | Vaikų zona |
| classes | Classes | Занятия | Užsiėmimai |
| funeral-services | Funeral services | Ритуальные услуги | Laidojimo paslaugos |
| ar | Arabic | Арабский | Arabų |
| lt | Lithuanian | Литовский | Lietuvių |
| en | English | Английский | Anglų |
| ru | Russian | Русский | Rusų |
| tr | Turkish | Турецкий | Turkų |

Ignore any unknown code; more may be added later.

---

## 7. Businesses (was "Halal places")

"Halal places" became **businesses**: halal food places plus any Muslim-owned service, such as a mechanic, barber or accountant. The app should show **one screen with two tabs**:
- **Food:** a fixed set of 4 categories (Restaurant, Fast food, Grocery, Halal supermarket).
- **Others:** every category an admin creates (services).

Each tab has category filter chips. A business can belong to several categories, and to both tabs.

### 7.1 Categories (new endpoint)

`GET /api/locations/business-categories?lang=ru&section=other`

- `section` is optional: `food`, `other`, or omit it for both.
- Results are sorted in the admin's order. Show them in the order received.

```ts
interface BusinessCategory {
  id: string;
  name: string; // localized
  section: "food" | "other";
  businessCount: number; // active businesses in it (hide chips with 0 if you like)
}
```

```json
[
  { "id": "6b0088099b59ae80ce5063fb", "name": "Автомеханик", "section": "other", "businessCount": 1 },
  { "id": "6b0088099b59ae80ce5063fc", "name": "Автомойка", "section": "other", "businessCount": 1 },
  { "id": "6b0088099b59ae80ce5063fd", "name": "Барбер", "section": "other", "businessCount": 1 }
]
```

### 7.2 Businesses list

`GET /api/locations/halal?lang=en&section=other&categoryId=<id>&city=Kaunas`

| Param | Meaning |
|---|---|
| `section` | `food`, `other` or `all`. **Always send it in the new screen.** |
| `categoryId` | Only businesses in that category (the selected chip). |
| `city` | Matches the business's `city`, any of its `serviceCities`, or `serviceAllLithuania: true`. |
| `foodCategory` | Restaurant cuisine filter (values from `/api/locations/halal/categories`). Unchanged. |
| `category`, `country` | Old filters, still supported. |
| `lang` | Localizes `descriptionHtml` and category names. |

**Compatibility:** with **no** `section` and **no** `categoryId`, the endpoint returns exactly the old response: Food places with coordinates only, plus the new fields. The current app keeps working. The new screen must send `section`.

Results come sorted by the admin's sort order, then name. Show them in that order.

```ts
interface Business {
  id: string;
  name: string; // not localized (proper name)
  categoryIds: string[];
  categories: Array<{ id: string; name: string; section: "food" | "other" }>; // localized
  sections: Array<"food" | "other">; // tabs it appears in
  category?: "restaurant" | "grocery" | "fast_food" | "supermarket_halal"; // OLD field, Food places only
  foodCategories: string[]; // restaurant cuisines (empty for others)
  averageMealCost?: number; // € per person (restaurants)
  promoCode?: string;
  discountPercent?: number; // 0–100 (100 = free, e.g. "first lesson free")

  locationType: "shop" | "mobile"; // "shop" = has an address. "mobile" = comes to the customer.
  address?: string; lat?: number; lng?: number; // ALWAYS present for "shop"; usually ABSENT for "mobile"
  serviceCities?: string[]; // cities a business serves
  serviceAllLithuania?: true; // serves the whole country
  city: string; // main city
  country: string;

  phone?: string;
  whatsapp?: string; // phone number, e.g. "+370 600 14006"
  website?: string; instagram?: string; facebook?: string; // full https:// URLs
  openingHours?: Partial<Record<Weekday, { open: string; close: string }>>; // missing day = closed; close < open = after midnight
  hours?: string; // old one-line summary "HH:mm-HH:mm" (may be "" on old records)

  image: string; // cover photo
  gallery?: string[]; // up to 6 extra photo URLs
  descriptionHtml: string; // localized
  isActive: boolean; sortOrder: number;
}
```

A "comes to you" service (no address or coordinates):

```json
{
  "id": "6b0088099b59ae80ce506415",
  "name": "Demo • Baltic Halal Homes",
  "categoryIds": ["6b0088099b59ae80ce506402"],
  "categories": [{ "id": "6b0088099b59ae80ce506402", "name": "Real estate", "section": "other" }],
  "sections": ["other"],
  "locationType": "mobile",
  "serviceCities": ["Vilnius", "Kaunas", "Klaipėda"],
  "city": "Vilnius",
  "country": "Lithuania",
  "descriptionHtml": "<p>Renting and buying homes, with help finding riba-free (interest-free) options.</p>",
  "foodCategories": [],
  "hours": "09:00-18:00",
  "openingHours": {
    "monday": { "open": "09:00", "close": "18:00" },
    "tuesday": { "open": "09:00", "close": "18:00" },
    "wednesday": { "open": "09:00", "close": "18:00" },
    "thursday": { "open": "09:00", "close": "18:00" },
    "friday": { "open": "09:00", "close": "18:00" },
    "saturday": { "open": "10:00", "close": "14:00" }
  },
  "image": "https://<API_HOST>/uploads/demo-service-real-estate.jpg",
  "phone": "+370 600 14006",
  "whatsapp": "+370 600 14006",
  "isActive": true,
  "sortOrder": 306,
  "createdAt": "2026-11-20T17:48:57.334Z",
  "updatedAt": "2026-11-20T17:48:57.334Z"
}
```

A Food place, as the old endpoint returns it (old fields kept, new ones added):

```json
{
  "id": "6a81c516a8d0f5a56d4809bd",
  "name": "Halal market",
  "category": "grocery",
  "categoryIds": ["6b0086679b59ae80ce5063c7"],
  "categories": [{ "id": "6b0086679b59ae80ce5063c7", "name": "Grocery", "section": "food" }],
  "sections": ["food"],
  "locationType": "shop",
  "address": "Grand Duke Gediminas, Cathedral Square, Old Town, …, 01122, Lithuania",
  "lat": 54.6853316,
  "lng": 25.2885883,
  "city": "Vilnius",
  "country": "Lithuania",
  "descriptionHtml": "<p></p>",
  "foodCategories": [],
  "hours": "",
  "image": "https://<API_HOST>/uploads/1781881930563-images--1-.jpeg",
  "phone": "+37169243371",
  "isActive": true,
  "sortOrder": 0
}
```

### 7.3 Screen spec

1. **One screen, two tabs: Food | Others.** When a tab opens:
   - `GET /api/locations/business-categories?lang=&section=<tab>` for the chips ("All" first, then each category).
   - `GET /api/locations/halal?lang=&section=<tab>` for the list.
2. **Category chip:** add `&categoryId=<id>`. Tapping "All" removes it.
3. **City filter:** keep the existing city picker, if the app has one, and send `&city=`.
4. **Food tab:** the restaurant cuisine filter keeps working with `foodCategory` and the existing `/api/locations/halal/categories`.
5. **List card:**
   - cover `image`, `name`, and category names joined with " · "
   - a location line:
     - `shop`: `city` + a short address
     - `mobile`: "Comes to you · " + `serviceCities.join(", ")`, or "Comes to you · all of Lithuania" when `serviceAllLithuania`
   - a promo badge when `discountPercent` or `promoCode` is set, e.g. "10% off · code UMMAH10"
6. **Map:** only businesses with `lat` and `lng`. **Mobile services usually have none, so never put them on the map and never crash on missing coordinates.**
7. **Detail screen:**
   - a gallery of `[image, ...gallery]`
   - the description (HTML)
   - categories
   - the location, or the service area for mobile services
   - opening hours, using the same rules as the mosque in §6.1 ("Closed", after midnight, highlight today)
   - contact buttons:
     - Call → `tel:`
     - WhatsApp → `https://wa.me/<digits only, without "+">`
     - Website, Instagram, Facebook → open the URL
   - the promo code with Copy
   - for restaurants, cuisines and average meal cost
8. **Butcher list:** the existing "butcher" list still works. It's based on the old `category` being `grocery` or `supermarket_halal`, which is unchanged.

---

## 8. Implementation checklist (do in this order)

1. **Prayer times:** make `times.isha` optional in types and all code paths (§2). Add a test for a day without `isha`.
2. **Announcements:**
   - Update the `Announcement` type (§3.2).
   - Keep the server order.
   - Add an empty state.
   - Handle a 404 from the detail endpoint gracefully.
3. **Class cards:** add the `kind === "class"` card and detail variant (§3.4), with the schedule line, status line, cancelled badge and `nextSession`.
4. **TV slide:** use `category`, `excerpt` and `detailTags` with the fallbacks in §3.3. Optionally also use `excerpt` and `category` on the phone feed cards.
5. **Push:** extend the push data type with `kind` and `reason` (§4). Handle `class-ended` with no error screen, and optionally refresh the feed on class status pushes.
6. **TV Jumu'ah and timezone:** add the Jumu'ah IQama countdown and alert when `jummahSchedule.iqamaTimes` exists, and the timezone mismatch warning (§5).
7. **Mosque detail:** add the About, Contact, Facilities, Opening hours and Support sections, each hidden when empty (§6.1), using the label table.
8. **Businesses screen:** replace the Halal screen with the two-tab Businesses screen (§7.3). Rename user-facing text from "Halal places" to "Businesses", or "Halal & Services".
9. **Localization:** add strings for every new label in en, ru and lt ("Every", "Next class", "On hold", "back on", "Cancelled today", "No upcoming class", "Closed", "Comes to you", "all of Lithuania", "Support this mosque", "Donate online", "Copy", "Food", "Others", "All", the facility labels, and so on).
10. **Tests:** see §9.

## 9. Acceptance checks

- **Prayer times:** a summer date with no `isha` renders and computes without crashing.
- **Announcements:**
  - An empty feed shows an empty state.
  - The feed order equals the response order. Nothing is re-sorted on the device.
- **Classes:**
  - A paused class shows "On hold · back on …" and the `nextSession` after the pause.
  - A class with today in `cancelledDates` shows "Cancelled today".
- **Push:** tapping a `class-ended` push that 404s shows the push text and the list, with no error screen.
- **TV:** an item without `category` shows "Event" or "Announcement" (or "Class" for weekly classes), and an item without `detailTags` uses the derived chips.
- **Mosque detail:** a mosque without any new fields looks exactly like before, with no empty sections.
- **Businesses:**
  - The Others tab shows services. Selecting a chip filters the list.
  - The city filter includes services that travel to that city.
  - A mobile service (no `lat`/`lng`) opens its detail page and never appears on the map.
  - WhatsApp opens `wa.me` with digits only, and an opening-hours day missing from the object shows "Closed".
- **Old app version:** pointed at the new backend, it still works. The default halal list is unchanged, as are the mosques list and the event and notification endpoints.
