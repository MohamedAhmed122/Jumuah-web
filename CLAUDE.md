# CLAUDE.md

Project rules live in AGENTS.md and apply in full:

@AGENTS.md

The notes below add details checked against the source, plus corrections where other docs have drifted from the code.

## Documentation map

- `AGENTS.md`: the rules for working in this repo (commands, conventions, change discipline).
- `README.md`: the original mobile API contract and admin feature spec. **Parts of it are out of date**: it lists only `en`/`ru` (the code also supports `lt` for everything except quiz), and it still describes announcement `excerpt`/`locationId` (the model now uses `descriptionHtml`, `mosqueIds`, `locationType`, `locationMosqueId`, `outsideLocation`; `services/announcementMaintenance.ts` strips the legacy fields at startup).
- `changes.md`: a log of API contract changes for the mobile team (IQama offsets and exact times, Lithuanian, multi-mosque feeds and mosque `city`, Events, admin Calendar). Add an entry here when a contract changes.
- `.serena/memories/`: local Serena notes (git-ignored). Some are stale. They say "no tests" and "only en/ru". Trust the code over them.

## Tests

AGENTS.md says there is no test suite. That is no longer quite true. The server has a small `node:test` suite:

```sh
npm run test --workspace server   # tsx --test src/**/*.test.ts
```

It covers `server/src/utils/community.test.ts` (the community feed query schema, the multi-mosque filter, city matching, localization fallback, event serialization), `server/src/utils/classSchedule.test.ts` (weekly class reminders, cancelled days, pause and resume, next session, push text), `server/src/utils/tvRules.test.ts` (IQama conflicts, optional Isha, feed order, visible text), `server/src/utils/business.test.ts` (old place type, tabs, hours summary) and `server/src/utils/mosqueOverview.test.ts` (today's IQama, checklist) and `server/src/utils/consent.test.ts` (consent visibility, signing tokens, signature format, consent text). There is no root `test` script, no client tests, and no linter. Run the server tests when you touch `utils/community.ts`, `utils/classSchedule.ts`, `utils/iqamaRules.ts`, `utils/announcementFeed.ts`, `utils/business.ts`, `utils/mosqueOverview.ts`, `utils/consent.ts`, `services/push.ts` or the public serializers. Still run `npm run typecheck` and `npm run build` before handing off.

## Server architecture

- ESM with `NodeNext`: relative imports in `server/src` **must use `.js` extensions** (`import { x } from "./foo.js"`).
- `index.ts` uses top-level await: it connects to MongoDB, runs announcement maintenance, starts the notification scheduler, then listens.
- `app.ts`: CORS (`CLIENT_ORIGIN` plus localhost:3000/5173), a 2 MB JSON limit, the `/uploads` static route, a global rate limit of 300 requests per minute, then `/api/admin` and finally `/api` (the public router).
- Error handling: wrap async handlers in `asyncHandler` and throw `HttpError(status, message, code?)` for expected failures. `errorHandler` turns a `ZodError` into a 400 response, `{ message: "Validation error", code: "VALIDATION_ERROR", issues }`.
- Auth and roles: three staff roles (`admin` = main admin, `manager` = mosque manager, `assistant`). Managers and assistants belong to exactly one mosque (`AdminUser.mosqueId`); assistants also hold `permissions` (keys in `server/src/utils/permissions.ts`, mirrored in `client/src/auth.tsx`). `admin.ts` has three blocks, in order:
  1. `POST /auth/login` (public).
  2. `adminRouter.use(requireAdmin)`: any active staff. Every route here needs `requirePermission(...)` or `requireRole(...)` **and** mosque scoping. Lists use `audienceScope(req)` / `prayerTimeScope(req)`, by-id writes use `findOne*({ _id, ...scope })` (out of scope = 404), bodies go through `scopeAudience(req, ...)`, and `:id` mosque routes call `assertOwnMosque`.
  3. `adminRouter.use(requireRole("admin"))`: main-admin-only (mosque create/delete, business category writes, quiz, import, push registrations). New global routes go here, so they are denied to staff by default.
  Role, mosque and permissions are read from the DB on every request (not from the JWT), and staff of an inactive mosque are blocked. Shared multi-mosque announcements, events and notifications are admin-only; staff only see items whose `mosqueIds` is exactly `[theirMosque]`.
- `routes/admin.ts` has a generic `crudRoutes(path, model, schema, searchFields, sort)` helper, used only for the admin-only `/quiz-questions`. Its DELETE always soft-deletes (`isActive: false`). Mosques (`DELETE` soft-deletes), businesses (`/halal-places`, soft delete), prayer times (hard delete), users (soft delete), announcements, events, notifications, IQama and Jummah settings, imports and push registrations have explicit routes.
- `POST /api/admin/import` takes `{ type, rows }`, parsed from a `.csv` upload in `client/src/pages/ImportPage.tsx`. The root `jumuah-local-database-full-import*.csv` files are sample or bulk import data in that format. Don't rewrite them unless asked.
- Push notifications go through `expo-server-sdk` (`services/push.ts`). Each device receives text in its registration language. Announcements send a push when they first become published with `sendPushOnPublish` set, and record `pushSentAt` so the push is not sent twice.
- `services/notificationScheduler.ts` delivers repeating weekly notifications using timezone-aware local time.
- Announcements have a `kind`: `general` (one-time) or `class` (weekly class). The scheduling rules are pure functions in `utils/classSchedule.ts`, all in Europe/Vilnius with `YYYY-MM-DD` and `HH:mm` strings. Every 30-second scheduler tick also runs `services/announcementReminders.ts`, which sends the morning reminders. Each reminder is claimed once per local date through `lastReminderKey` (never public), and it fires late rather than being missed after a restart. Class changes (cancel or restore a day, pause, resume, end) are explicit `POST /announcements/:id/...` actions that always push. A plain PUT never re-pushes, and keeps `classStatus` and `cancelledDates` untouched. Push bodies for these reasons are templated in en/ru/lt in `services/push.ts`.
- Public announcement visibility lives in `utils/announcementFeed.ts`:
  - `announcementVisibilityConditions(now)` returns `$and` clauses for the legacy hide flag, the `visibleFrom`/`visibleUntil` window, and hiding past events (`endDate` else `eventDate`) unless `visibleUntil` is set.
  - `compareAnnouncements` sorts in JS (pinned, `displayOrder` with missing last, then `date`), because MongoDB sorts a missing `displayOrder` first.
  - TV fields (`category`, `detailTags`, `excerpt`) are localized in `serializeAnnouncement` and omitted when empty.
- Exact IQama times are checked by `assertIqamaFits` in `admin.ts`, using `findIqamaConflict` from `utils/iqamaRules.ts`. It checks every row from today on, and every write path calls it: IQama PUT, timetable row create/update/import and CSV import. Minute offsets are never checked.
- Timetable `isha` is optional. `--:--` is rejected on input, and when old rows are served it's left out of the public response, not migrated.
- Don't fix data with scripts or migrations. The user corrects data (IQama values, timetables) in the admin panel; code changes only the format of what's served.
- Businesses (halal places and services) are stored in the `HalalPlace` model, with categories in `BusinessCategory`.
  - **Tabs:** `section` is `food` (the 4 fixed categories with a `legacyKey`, which can only be renamed) or `other` (admin-created).
  - **Rules:** `businessData()` in `admin.ts` derives the old `category` and `hours` (`utils/business.ts`) and allows tags (`foodCategories`) only for restaurants and fast food, and the average meal price only for restaurants.
  - **Startup:** `upgradeBusinessCategories()` (`services/businessMaintenance.ts`) runs at startup and in the seeds. It is idempotent and only links places that have no `categoryIds`.
  - **Old app:** `GET /locations/halal` without `section`/`categoryId` must keep returning the old Food-only response.
  - **Access:** staff with the `businesses` permission only see businesses whose `ownerMosqueId` is their mosque. Category writes are admin-only.
  - **Consent:** businesses created in the admin panel start with `consentStatus: "pending"` and stay out of every public business query until the owner signs (`BusinessConsent` model, `services/businessConsent.ts`, rules and wording in `utils/consent.ts`). A missing status means an older business and counts as visible, so never give `consentStatus` a schema default (imports and seeds would disappear). Use `consentVisibleCondition()` in any new public business query, and keep `consentStatus` out of `businessSchema` so a PUT can't mark a business signed. Signatures live in the database, never under `/uploads`. The public signing page is `/sign/:token` in the client, outside `RequireAuth`.
, so a field set to `undefined` is not cleared. Unset cleared fields explicitly, as `announcementUpdate()` in `admin.ts` does.
- Validation primitives are in `utils/validation.ts`: `langSchema`, `hhmmSchema` (allows `--:--` for prayer times), `dateOnlySchema`, `hoursSchema` (`HH:mm-HH:mm`), `objectIdSchema` and `normalizeLang` (falls back to `en`). Multi-mosque feed parsing (`mosqueId` or `mosqueIds`, at most 20) is in `utils/community.ts`.
- Uploads: multer, images only, 6 MB maximum. Files are written to `path.resolve("uploads")`, which resolves relative to the current working directory. Under the workspace scripts that is `server/uploads/`. Public URLs are built from `API_PUBLIC_URL`.
- `.env` is loaded from the current directory, falling back to `../.env` when `MONGO_URI` is missing. That is why the root `.env` works when you run from `server/`.

## Client architecture

- Routes are in `client/src/main.tsx`, nested under `<RequireAuth><AppLayout/></RequireAuth>`. `RequireAuth` mounts `AuthProvider` (`client/src/auth.tsx`), which loads `GET /api/admin/me`; use `useAuth()` for `user`, `isAdmin` and `can(...permissions)`. A 401 (or a 403 from `/me`) signs the user out via the axios interceptor.
- `client/src/navigation.ts` (`appPages`) is the single source for both route guards (`guarded(path, ...)` in `main.tsx`) and the sidebar. When adding a page, add it there with its `access`. `nav: "staff"` pages are hidden from main admins' sidebar (they reach them through a mosque's page); `nav: "hidden"` pages never appear in it.
- Businesses use `pages/BusinessesPage.tsx` with `components/BusinessEditor.tsx`, and categories use `pages/BusinessCategoriesPage.tsx` (not `resourceConfig`). Editors call `onChange` with a function updater, because async uploads must merge into the latest draft. Staff accounts are managed by `pages/UsersPage.tsx` (Users for admins, Assistants for managers), not by `resourceConfig`.
- **Mosques:** `pages/MosquesPage.tsx` (the card list, plus `MosqueCreatePage`) and `pages/MosqueHubPage.tsx` (`/mosques/:id`, with tabs kept in `?tab=`). Staff are redirected to their own mosque.
  - **Profile:** `components/MosqueProfileForm.tsx` edits on the page with a sticky save bar. An untouched single-language description is sent back unchanged.
  - **Prayer, IQama and Jummah tabs:** `PrayerTimesPage`, `IqamaTimesPage` and `JummahTimesPage` take `{ mosqueId, embedded, onSaved }`. When embedded they hide their header and picker and never call `setSearchParams` (which would wipe `?tab=`).
  - **Server:** the overview and checklist are pure functions in `server/src/utils/mosqueOverview.ts`.
- `components/OpeningHoursEditor.tsx` is the shared weekly-hours grid for businesses and mosques. The server derives the old one-line `hours` from it.
- Generic CRUD screens (only quiz questions now) are `ResourcePage` driven by `pages/resourceConfig.ts`. The field types include `localizedText`, `localizedRichtext`, `localizedOptions`, `placeAutocomplete`, `reference` and `image`. Prefer adding a field type or config over writing a new page.
- Specialized pages: prayer times (bulk date-range entry), IQama, Jummah, announcements, events, notifications, calendar, import, push registrations and the dashboard.
- `PlaceAutocomplete` calls the public OpenStreetMap Nominatim API from the browser (Lithuania only). It fills the hidden `lat`/`lng` fields and `city`.
- Rich text uses `react-rte`. The root `package.json` pins `immutable@3.8.3` through `overrides` for draft-js. Don't remove that pin.
- `api` from `client/src/api/client.ts` adds the Bearer token automatically. Use `uploadImage(file)` for image fields.
- Mosque-scoped pages read `?mosqueId=` from the URL and select the first mosque when it is absent.
- For `datetime-local` inputs, shift the date by the timezone offset before calling `toISOString().slice(0, 16)`.
