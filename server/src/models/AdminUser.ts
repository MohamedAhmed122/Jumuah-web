import mongoose, { Schema } from "mongoose";
import { mosquePermissions, staffRoles, type MosquePermission, type StaffRole } from "../utils/permissions.js";

export interface AdminUserDocument {
  email: string;
  passwordHash: string;
  role: StaffRole;
  /** Required for `manager` and `assistant`; the single mosque the account is scoped to. */
  mosqueId?: mongoose.Types.ObjectId;
  /** Feature grants for `assistant` accounts. Ignored for other roles. */
  permissions: MosquePermission[];
  isActive: boolean;
  createdBy?: mongoose.Types.ObjectId;
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const adminUserSchema = new Schema<AdminUserDocument>(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: staffRoles, default: "admin", required: true },
    mosqueId: {
      type: Schema.Types.ObjectId,
      ref: "Mosque",
      index: true,
      required: function (this: AdminUserDocument) {
        return this.role !== "admin";
      }
    },
    permissions: { type: [{ type: String, enum: mosquePermissions }], default: [] },
    isActive: { type: Boolean, default: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "AdminUser" },
    lastLoginAt: Date
  },
  { timestamps: true }
);

export const AdminUser = mongoose.model<AdminUserDocument>("AdminUser", adminUserSchema);
