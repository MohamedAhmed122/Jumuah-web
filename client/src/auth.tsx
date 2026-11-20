import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Box, CircularProgress } from "@mui/material";
import { api } from "./api/client";

export type StaffRole = "admin" | "manager" | "assistant";

/** Mosque-level features. Must match `mosquePermissions` in server/src/utils/permissions.ts. */
export const mosquePermissions = [
  { key: "mosque-profile", label: "Mosque profile" },
  { key: "prayer-times", label: "Prayer times" },
  { key: "iqama-times", label: "IQama times" },
  { key: "jummah-times", label: "Jummah times" },
  { key: "announcements", label: "Announcements" },
  { key: "events", label: "Events" },
  { key: "notifications", label: "Notifications" },
  { key: "businesses", label: "Businesses (halal places & services)" }
] as const;
export type MosquePermission = (typeof mosquePermissions)[number]["key"];

export const roleLabels: Record<StaffRole, string> = {
  admin: "Main admin",
  manager: "Mosque manager",
  assistant: "Assistant"
};

export type CurrentUser = {
  id: string;
  email: string;
  role: StaffRole;
  mosqueId: string | null;
  mosqueName: string | null;
  permissions: MosquePermission[];
};

type AuthContextValue = {
  user: CurrentUser;
  isAdmin: boolean;
  /** True when the user holds at least one of the given permissions (admins and managers hold all). */
  can: (...permissions: MosquePermission[]) => boolean;
  reload: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<CurrentUser | null>(null);

  const reload = useCallback(async () => {
    const { data } = await api.get<CurrentUser>("/api/admin/me");
    setUser(data);
  }, []);

  useEffect(() => {
    // A failed /me (expired token, deactivated account or mosque) is handled by the api 401/403 interceptor.
    void reload().catch(() => undefined);
  }, [reload]);

  if (!user) {
    return (
      <Box sx={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
        <CircularProgress />
      </Box>
    );
  }

  const value: AuthContextValue = {
    user,
    isAdmin: user.role === "admin",
    can: (...permissions) => permissions.some((permission) => user.permissions.includes(permission)),
    reload
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}

export type Access = { roles?: StaffRole[]; permissions?: MosquePermission[] };

export function hasAccess(auth: Pick<AuthContextValue, "user" | "can">, access?: Access) {
  if (!access) return true;
  if (access.roles && !access.roles.includes(auth.user.role)) return false;
  if (access.permissions && !auth.can(...access.permissions)) return false;
  return true;
}
