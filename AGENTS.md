# AGENTS.md

## Project overview

This repository contains the backend and administrative web panel for the Muslim Community Lithuania mobile app.

- `client/`: React 18, TypeScript, Vite, Material UI
- `server/`: Express, TypeScript, MongoDB with Mongoose
- `photo/`: source images used by demo content
- `server/uploads/`: runtime uploads; ignored by Git

The public REST API is consumed by a separate Expo React Native application. Preserve existing endpoint paths and response shapes unless a requested change explicitly updates that contract.

## Setup and commands

Install dependencies from the repository root:

```sh
npm install
```

Common commands:

```sh
npm run dev
npm run typecheck
npm run build
npm run seed:admin
npm run seed:locations
npm run seed:demo
npm run seed:businesses
npm run seed:quiz
```

Run workspace-specific scripts with `--workspace client` or `--workspace server` when only one side needs checking.

Before handing off code changes, run at least:

```sh
npm run typecheck
npm run build
```

There is currently no automated test suite. Do not claim tests passed unless tests have been added and run.

## Environment and local development

Copy `.env.example` to `.env` and provide appropriate values. Never commit `.env` or expose its values in logs or responses.

Default local services:

- Admin client: `http://localhost:5173`
- API server: `http://localhost:4000`
- MongoDB: `mongodb://127.0.0.1:27017/jumuah`

Vite proxies `/api` and `/uploads` to the API server during development.

Do not rely on the fallback JWT secret or bootstrap admin credentials outside local development.

## Code organization

### Server

- `server/src/index.ts`: process startup and background services
- `server/src/app.ts`: Express middleware and router mounting
- `server/src/routes/public.ts`: public mobile API
- `server/src/routes/admin.ts`: authenticated admin API
- `server/src/models/`: Mongoose schemas
- `server/src/services/`: uploads, push delivery, and scheduled maintenance
- `server/src/utils/validation.ts`: shared Zod validation
- `server/src/utils/serialize.ts`: MongoDB-to-API serialization

All admin routes except `/api/admin/auth/login` must remain behind `requireAdmin`, which authenticates any active staff account (`admin`, `manager`, `assistant`). Routes for mosque staff are registered before `adminRouter.use(requireRole("admin"))` and must apply a permission guard (`requirePermission`) and mosque scoping (`scopedMosqueId`). Register anything global below that line so it stays main-admin-only by default.

Validate incoming request parameters, queries, and bodies with Zod. Return MongoDB identifiers as string `id` fields through the existing serialization helpers.

### Client

- `client/src/main.tsx`: routing and theme
- `client/src/components/AppLayout.tsx`: authenticated shell and navigation
- `client/src/api/client.ts`: Axios client and authentication header
- `client/src/pages/resourceConfig.ts`: generic CRUD resource definitions
- `client/src/pages/`: specialized admin screens

Use the shared Axios client for API calls. Keep authenticated pages inside `RequireAuth`. When adding a top-level page, add its route in `client/src/main.tsx` (wrapped in `guarded(...)`) and its entry with the required `access` in `client/src/navigation.ts`, which drives both the route guard and the sidebar.

## API and data conventions

- Supported public content languages are `en`, `ru`, and `lt`, except quiz content, which is currently bilingual (`en` and `ru`).
- Localized public responses should fall back to English when the requested translation is missing.
- Dates stored as date-only values use `YYYY-MM-DD`.
- Prayer and schedule times use 24-hour `HH:mm`.
- Public arrays are returned directly unless an established endpoint specifies another shape.
- Admin collection endpoints use `{ items, total, page, pageSize }`.
- Preserve soft-delete behavior for mosques, halal places, quiz questions, admin users, and event attendance.
- Preserve mosque scoping for announcements, events, notifications, and push registrations.

When changing a model, update the relevant Zod schemas, serializers, admin form configuration, seed data, and API documentation together.

## Files and generated output

Do not edit generated files in `client/dist/` or `server/dist/` directly. Build from source instead.

Do not commit:

- `.env` files containing secrets
- `node_modules/`
- `dist/`
- runtime files under `server/uploads/`
- editor, OS, or local tooling metadata

Preserve user-provided images and uploaded content. Do not delete or rewrite them as part of unrelated work.

## Change discipline

- Keep changes scoped to the requested task.
- Preserve unrelated working-tree modifications.
- Prefer existing patterns and dependencies over introducing new libraries.
- Maintain backward compatibility with the mobile API where practical.
- Update `README.md` or `changes.md` when an API contract or operational workflow changes.
- Report build warnings separately from build failures.
