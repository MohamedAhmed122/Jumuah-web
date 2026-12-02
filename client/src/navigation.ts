import type { Access, StaffRole } from "./auth";

export type AppPage = {
  path: string;
  label: (role: StaffRole) => string;
  access?: Access;
  /** "staff": hidden from main admins, who reach these from a mosque's page. "hidden": never in the sidebar. */
  nav: "all" | "staff" | "hidden";
};

const label = (text: string) => () => text;

/** Single source of truth for route guards (main.tsx) and the sidebar (AppLayout.tsx). */
export const appPages: AppPage[] = [
  { path: "/", label: label("Dashboard"), nav: "all" },
  { path: "/calendar", label: label("Calendar"), access: { permissions: ["announcements", "events"] }, nav: "all" },
  { path: "/users", label: (role) => (role === "manager" ? "Assistants" : "Users"), access: { roles: ["admin", "manager"] }, nav: "all" },
  // Every staff member can open their mosque's page; its tabs are filtered by permission.
  { path: "/mosques", label: (role) => (role === "admin" ? "Mosques" : "My Mosque"), nav: "all" },
  { path: "/mosques/new", label: label("New mosque"), access: { roles: ["admin"] }, nav: "hidden" },
  { path: "/prayer-times", label: label("Prayer Times"), access: { permissions: ["prayer-times"] }, nav: "all" },
  { path: "/iqama-times", label: label("IQama Times"), access: { permissions: ["iqama-times"] }, nav: "staff" },
  { path: "/jummah-times", label: label("Jummah Times"), access: { permissions: ["jummah-times"] }, nav: "staff" },
  { path: "/halal-places", label: label("Businesses"), access: { permissions: ["businesses"] }, nav: "all" },
  { path: "/business-categories", label: label("Business Categories"), access: { roles: ["admin"] }, nav: "all" },
  { path: "/announcements", label: label("Announcements"), access: { permissions: ["announcements"] }, nav: "staff" },
  { path: "/events", label: label("Events"), access: { permissions: ["events"] }, nav: "all" },
  { path: "/notifications", label: label("Notifications"), access: { permissions: ["notifications"] }, nav: "staff" },
  { path: "/quiz-questions", label: label("Quiz Questions"), access: { roles: ["admin"] }, nav: "all" },
  { path: "/push-registrations", label: label("Push Registrations"), access: { roles: ["admin"] }, nav: "all" },
  { path: "/import", label: label("Import"), access: { roles: ["admin"] }, nav: "all" }
];

export function pageAccess(path: string) {
  return appPages.find((page) => page.path === path)?.access;
}
