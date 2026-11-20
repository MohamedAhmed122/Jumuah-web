export const staffRoles = ["admin", "manager", "assistant"] as const;
export type StaffRole = (typeof staffRoles)[number];

/** Mosque-level features. A manager has all of them for their mosque; an assistant only the granted ones. */
export const mosquePermissions = [
  "mosque-profile",
  "prayer-times",
  "iqama-times",
  "jummah-times",
  "announcements",
  "events",
  "notifications",
  "businesses"
] as const;
export type MosquePermission = (typeof mosquePermissions)[number];

export function effectivePermissions(role: StaffRole, permissions: readonly string[] = []): MosquePermission[] {
  if (role === "admin" || role === "manager") return [...mosquePermissions];
  return mosquePermissions.filter((permission) => permissions.includes(permission));
}
