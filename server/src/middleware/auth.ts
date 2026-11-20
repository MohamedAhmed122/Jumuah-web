import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { AdminUser } from "../models/AdminUser.js";
import { Mosque } from "../models/Mosque.js";
import { env } from "../config/env.js";
import { HttpError } from "../utils/http.js";
import { effectivePermissions, type MosquePermission, type StaffRole } from "../utils/permissions.js";

export interface StaffUser {
  id: string;
  role: StaffRole;
  email: string;
  /** Set for managers and assistants; undefined for main admins. */
  mosqueId?: string;
  permissions: MosquePermission[];
}

export interface AdminRequest extends Request {
  admin?: StaffUser;
}

export function signAdminToken(user: { id: string; role: StaffRole }) {
  return jwt.sign({ sub: user.id, role: user.role }, env.jwtSecret, { expiresIn: "7d" });
}

/**
 * Authenticates any active staff account (admin, manager, assistant).
 * Role, mosque and permissions are always read from the database, never trusted from the token,
 * so permission changes and deactivation take effect immediately.
 */
export async function requireAdmin(req: AdminRequest, _res: Response, next: NextFunction) {
  try {
    const header = req.header("authorization") ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : undefined;
    if (!token) throw new HttpError(401, "Missing token");

    const payload = jwt.verify(token, env.jwtSecret) as { sub?: string };
    if (!payload.sub) throw new HttpError(401, "Invalid token");

    const user = await AdminUser.findById(payload.sub);
    if (!user || !user.isActive) throw new HttpError(403, "Account is not active");

    const mosqueId = user.role === "admin" ? undefined : user.mosqueId ? String(user.mosqueId) : undefined;
    if (user.role !== "admin") {
      if (!mosqueId) throw new HttpError(403, "Account is not assigned to a mosque");
      const mosqueActive = await Mosque.exists({ _id: mosqueId, isActive: true });
      if (!mosqueActive) throw new HttpError(403, "Mosque is not active");
    }

    req.admin = {
      id: String(user._id),
      role: user.role,
      email: user.email,
      mosqueId,
      permissions: effectivePermissions(user.role, user.permissions)
    };
    next();
  } catch (error) {
    next(error instanceof HttpError ? error : new HttpError(401, "Invalid token"));
  }
}

export function requireRole(...roles: StaffRole[]) {
  return (req: AdminRequest, _res: Response, next: NextFunction) => {
    if (!req.admin || !roles.includes(req.admin.role)) return next(new HttpError(403, "Not allowed"));
    next();
  };
}

/** Passes when the user holds at least one of the given mosque permissions (admins hold all). */
export function requirePermission(...permissions: MosquePermission[]) {
  return (req: AdminRequest, _res: Response, next: NextFunction) => {
    if (!req.admin || !permissions.some((permission) => req.admin!.permissions.includes(permission))) {
      return next(new HttpError(403, "Not allowed"));
    }
    next();
  };
}

/** The mosque a non-admin is scoped to, or undefined for main admins (no scoping). */
export function scopedMosqueId(req: Request) {
  const admin = (req as AdminRequest).admin;
  return admin?.role === "admin" ? undefined : admin?.mosqueId;
}
